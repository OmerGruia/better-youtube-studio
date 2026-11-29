"""Unified Queue Feed endpoint (YouTube Studio scheduled uploads + optional external feed)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from backend.config import AppConfig
from backend.database import Database
from backend.models import PlatformFilter, QueueFeedResponse
from backend.routers.deps import get_config, get_db
from backend.services.queue_feed import load_external_queue_feed

router = APIRouter(prefix="/api/queue", tags=["queue"])


@router.get("", response_model=QueueFeedResponse)
async def read_queue_feed(
    channel_id: str | None = Query(default=None),
    platform: PlatformFilter = Query(default="all"),
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> QueueFeedResponse:
    return await load_external_queue_feed(
        db,
        config.data_dir,
        channel_id=channel_id,
        platform=platform,
        allowed_hosts=config.queue_feed_allowed_hosts,
    )
