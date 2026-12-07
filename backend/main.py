"""FastAPI application entrypoint for Better YouTube Studio."""

from __future__ import annotations

import asyncio
import logging
import sqlite3
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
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


class ImmutableStaticFiles(StaticFiles):
    """StaticFiles mount that attaches long-lived immutable caching on 200 responses."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        resp = await super().get_response(path, scope)
        if resp.status_code == 200:
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return resp


def _is_public_static_asset(filename: str) -> bool:
    return filename in {
        "favicon.svg",
        "apple-touch-icon.png",
        "manifest.webmanifest",
    } or (filename.startswith("icon-") and filename.endswith(".png"))


def _run_startup_compaction(db: Database, stop_event: threading.Event) -> None:
    try:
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
            db.update_settings({"snapshots_compacted_v1": "1"})
    except Exception as exc:
        logger.warning("Startup snapshot compaction failed: %s", exc)


def create_app(config: AppConfig | None = None) -> FastAPI:
    cfg = config or load_config()
    logging.basicConfig(
        level=getattr(logging, cfg.log_level, logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    # Prevent httpx/httpcore from logging request URLs or headers at INFO level
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)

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
    )
    scheduler = SyncScheduler(db, sync_service)

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI) -> AsyncIterator[None]:
        stop_event = threading.Event()
        compaction_thread: threading.Thread | None = None
        if cfg.scheduler_enabled:
            scheduler.start()
            if db.get_setting("snapshots_compacted_v1", "") != "1":
                with db.connection() as conn:
                    snap_count = int(
                        conn.execute("SELECT COUNT(*) FROM video_snapshots").fetchone()[0]
                    )
                if snap_count > 50_000:
                    compaction_thread = threading.Thread(
                        target=_run_startup_compaction,
                        args=(db, stop_event),
                        name="startup-snapshot-compaction",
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
                if candidate == index_html.resolve():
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
