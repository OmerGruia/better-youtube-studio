"""Read-only external queue feed endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from backend.config import AppConfig
from backend.database import Database
from backend.models import QueueFeedResponse
from backend.routers.deps import get_config, get_db
from backend.services.queue_feed import load_external_queue_feed

router = APIRouter(prefix="/api/queue", tags=["queue"])


@router.get("", response_model=QueueFeedResponse)
async def read_queue_feed(
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> QueueFeedResponse:
    return await load_external_queue_feed(db, config.data_dir)
