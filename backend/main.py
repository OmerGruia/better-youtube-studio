"""FastAPI application entrypoint for Better YouTube Studio."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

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
        if cfg.scheduler_enabled:
            scheduler.start()
        try:
            yield
        finally:
            scheduler.shutdown()

    app = FastAPI(
        title="Better YouTube Studio",
        version="1.0.0",
        description="Self-hosted, read-only YouTube creator analytics dashboard for Shorts and Long-form.",
        lifespan=lifespan,
    )

    app.state.config = cfg
    app.state.db = db
    app.state.sync_service = sync_service
    app.state.scheduler = scheduler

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
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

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
                and static_dir in candidate.parents
            ):
                return FileResponse(str(candidate))
            return FileResponse(str(index_html))

    return app


app = create_app()
