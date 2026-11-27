"""Health check endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from backend.database import Database, utc_now_iso
from backend.routers.deps import get_db

router = APIRouter(tags=["health"])


@router.get("/api/health")
def health_check(db: Database = Depends(get_db)) -> dict:
    channels = db.list_channels()
    return {
        "status": "ok",
        "service": "better-youtube-studio",
        "version": "1.0.0",
        "timestamp": utc_now_iso(),
        "channels_connected": len(channels),
    }
