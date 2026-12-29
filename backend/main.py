"""FastAPI application entrypoint for Better YouTube Studio."""

from __future__ import annotations

import asyncio
import logging
import mimetypes
import os
import sqlite3
import stat
import threading
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers
from starlette.staticfiles import NotModifiedResponse
from starlette.types import Scope

try:
    import orjson  # noqa: F401
    from fastapi.responses import ORJSONResponse as DefaultJSONResponse
except ImportError:  # pragma: no cover - fallback when orjson is absent
    from fastapi.responses import JSONResponse as DefaultJSONResponse

from backend.config import AppConfig, load_config
from backend.database import Database
from backend.routers import (
    analytics,
    channels,
    comments,
    health,
    imports,
    queue,
    settings,
    sync,
    videos,
)
from backend.scheduler import SyncScheduler
from backend.services.sync_service import SyncService


logger = logging.getLogger(__name__)


def _preferred_encodings(headers: Headers) -> list[str]:
    """Return accepted encodings ('br', 'gzip') ordered by descending q-value."""
    weights: dict[str, float] = {}
    for raw_val in headers.getlist("accept-encoding"):
        for token in raw_val.split(","):
            parts = [p.strip() for p in token.split(";") if p.strip()]
            if not parts:
                continue
            enc = parts[0].lower()
            q = 1.0
            for param in parts[1:]:
                if param.lower().startswith("q="):
                    try:
                        q = float(param[2:])
                    except ValueError:
                        q = 0.0
            weights[enc] = q
    candidates = [
        (enc, weights[enc])
        for enc in ("br", "gzip")
        if weights.get(enc, 0.0) > 0.0
    ]
    # Sort by q descending, preferring 'br' over 'gzip' on equal q
    candidates.sort(key=lambda item: (-item[1], 0 if item[0] == "br" else 1))
    return [enc for enc, _ in candidates]


class ImmutableStaticFiles(StaticFiles):
    """StaticFiles mount serving pre-compressed .br/.gz sidecars with immutable caching."""

    def file_response(
        self,
        full_path: os.PathLike[str] | str,
        stat_result: os.stat_result,
        scope: Scope,
        status_code: int = 200,
    ) -> Response:
        request_headers = Headers(scope=scope)
        raw_path = os.fspath(full_path)
        chosen_path: str = raw_path
        chosen_stat = stat_result
        chosen_encoding: str | None = None
        media_type: str | None = None

        if status_code == 200 and not raw_path.endswith((".br", ".gz")):
            preferred = _preferred_encodings(request_headers)
            if preferred:
                base_dir = Path(self.directory).resolve() if self.directory else None
                for enc in preferred:
                    ext = ".br" if enc == "br" else ".gz"
                    candidate = Path(f"{raw_path}{ext}")
                    try:
                        resolved = candidate.resolve(strict=True)
                        if base_dir is not None and base_dir not in resolved.parents:
                            continue
                        cand_stat = os.stat(resolved)
                        if not stat.S_ISREG(cand_stat.st_mode):
                            continue
                    except OSError:
                        continue
                    chosen_path = str(resolved)
                    chosen_stat = cand_stat
                    chosen_encoding = enc
                    guessed, _ = mimetypes.guess_type(raw_path)
                    media_type = guessed or "application/octet-stream"
                    break

        response = FileResponse(
            chosen_path,
            status_code=status_code,
            stat_result=chosen_stat,
            media_type=media_type,
        )
        if chosen_encoding is not None:
            response.headers["Content-Encoding"] = chosen_encoding
        if status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            response.headers["Vary"] = "Accept-Encoding"
        if self.is_not_modified(response.headers, request_headers):
            return NotModifiedResponse(response.headers)
        return response


def _is_public_static_asset(filename: str) -> bool:
    return filename in {
        "favicon.svg",
        "apple-touch-icon.png",
        "manifest.webmanifest",
    } or (filename.startswith("icon-") and filename.endswith(".png"))


def _run_startup_maintenance(
    db: Database, stop_event: threading.Event, *, should_compact: bool
) -> None:
    try:
        if should_compact:
            summary = db.compact_snapshots()
            logger.info("Startup snapshot compaction complete: %s", summary)
            if stop_event.is_set():
                return
            with db._write_lock:
                if stop_event.is_set():
                    return
                vacuum_conn: sqlite3.Connection | None = None
                try:
                    vacuum_conn = sqlite3.connect(
                        str(db.db_path),
                        timeout=5.0,
                        isolation_level=None,
                        check_same_thread=False,
                    )
                    vacuum_conn.execute("PRAGMA busy_timeout = 5000;")
                    vacuum_conn.execute("VACUUM;")
                except sqlite3.OperationalError as exc:
                    logger.warning("Startup VACUUM skipped due to lock/busy state: %s", exc)
                finally:
                    if vacuum_conn is not None:
                        try:
                            vacuum_conn.close()
                        except Exception:
                            pass
            if not stop_event.is_set():
                db.update_settings({"snapshots_compacted_v2": "1"})
        if not stop_event.is_set():
            from backend.analytics import prewarm_overview_cache

            prewarm_overview_cache(db)
            logger.info("Startup overview cache prewarm complete.")
    except Exception as exc:
        logger.warning("Startup maintenance failed: %s", exc)


def create_app(config: AppConfig | None = None) -> FastAPI:
    cfg = config or load_config()
    logging.basicConfig(
        level=getattr(logging, cfg.log_level, logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    # Prevent httpx/httpcore from logging request URLs or headers at INFO level
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

    from backend.providers.instagram_session import InstagramSessionProvider
    from backend.providers.studio_session import StudioSessionProvider
    from backend.providers.tiktok_session import TikTokStudioProvider

    db = Database(
        cfg.db_path,
        default_youtube_api_key=cfg.default_youtube_api_key,
        default_queue_feed_source=cfg.default_queue_feed_source,
    )
    sync_service = SyncService(
        db,
        studio_provider=StudioSessionProvider(data_dir=cfg.data_dir),
        tiktok_provider=TikTokStudioProvider(data_dir=cfg.data_dir),
        instagram_provider=InstagramSessionProvider(data_dir=cfg.data_dir),
    )
    scheduler = SyncScheduler(db, sync_service)

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI) -> AsyncIterator[None]:
        stop_event = threading.Event()
        compaction_thread: threading.Thread | None = None
        if cfg.scheduler_enabled:
            scheduler.start()
            should_compact = False
            if db.get_setting("snapshots_compacted_v2", "") != "1":
                cutoff_48h = (
                    datetime.now(timezone.utc) - timedelta(hours=48)
                ).replace(microsecond=0).isoformat()
                with db.connection() as conn:
                    snap_count = int(
                        conn.execute("SELECT COUNT(*) FROM video_snapshots").fetchone()[0]
                    )
                    recent_count = int(
                        conn.execute(
                            "SELECT COUNT(*) FROM video_snapshots WHERE captured_at >= ?",
                            (cutoff_48h,),
                        ).fetchone()[0]
                    )
                should_compact = snap_count > 50_000 or recent_count > 10_000
            compaction_thread = threading.Thread(
                target=_run_startup_maintenance,
                args=(db, stop_event),
                kwargs={"should_compact": should_compact},
                name="startup-maintenance",
                daemon=True,
            )
            compaction_thread.start()
        try:
            yield
        finally:
            scheduler.shutdown()
            stop_event.set()
            if compaction_thread is not None:
                await asyncio.to_thread(compaction_thread.join, 10.0)
            db.close()

    app = FastAPI(
        title="Better YouTube Studio",
        version="1.0.0",
        description="Self-hosted, read-only YouTube creator analytics dashboard for Shorts and Long-form.",
        lifespan=lifespan,
        default_response_class=DefaultJSONResponse,
    )

    app.state.config = cfg
    app.state.db = db
    app.state.sync_service = sync_service
    app.state.scheduler = scheduler

    app.add_middleware(GZipMiddleware, minimum_size=500, compresslevel=6)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    # API routers
    app.include_router(health.router)
    app.include_router(channels.router)
    app.include_router(videos.router)
    app.include_router(comments.router)
    app.include_router(analytics.router)
    app.include_router(imports.router)
    app.include_router(sync.router)
    app.include_router(queue.router)
    app.include_router(settings.router)

    # Serve compiled React SPA in production
    static_dir: Path = cfg.static_dir
    index_html = static_dir / "index.html"
    assets_dir = static_dir / "assets"

    if assets_dir.exists():
        app.mount("/assets", ImmutableStaticFiles(directory=str(assets_dir)), name="assets")

    if index_html.exists():

        @app.api_route(
            "/{full_path:path}",
            methods=["GET", "HEAD"],
            include_in_schema=False,
        )
        def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API route not found")
            if full_path in (
                "apple-touch-icon-precomposed.png",
                "apple-touch-icon-180x180.png",
                "apple-touch-icon-180x180-precomposed.png",
            ):
                full_path = "apple-touch-icon.png"
            candidate = (static_dir / full_path).resolve()
            if (
                full_path
                and candidate.is_file()
                and static_dir.resolve() in candidate.parents
            ):
                if candidate == index_html.resolve() or candidate.name == "sw.js":
                    return FileResponse(
                        str(candidate), headers={"Cache-Control": "no-cache"}
                    )
                if _is_public_static_asset(candidate.name):
                    return FileResponse(
                        str(candidate),
                        headers={"Cache-Control": "public, max-age=86400"},
                    )
                return FileResponse(str(candidate))
            return FileResponse(
                str(index_html), headers={"Cache-Control": "no-cache"}
            )

    return app


app = create_app()
