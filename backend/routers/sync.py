"""Manual Sync Now trigger, sync status, and history."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from backend.database import Database
from backend.models import SyncRequest, SyncRunOut, SyncStatusOut
from backend.routers.deps import get_db, get_scheduler, get_sync_service
from backend.scheduler import SyncScheduler
from backend.services.sync_service import SyncService

router = APIRouter(prefix="/api/sync", tags=["sync"])


@router.post("")
async def trigger_sync(
    payload: SyncRequest | None = None,
    sync_service: SyncService = Depends(get_sync_service),
) -> dict:
    req = payload or SyncRequest()
    results = await sync_service.sync_all(channel_id=req.channel_id, tier=req.tier)
    return {
        "ok": True,
        "tier": req.tier,
        "channel_id": req.channel_id,
        "results": results,
    }


@router.get("/status", response_model=SyncStatusOut)
def get_sync_status(
    db: Database = Depends(get_db),
    sync_service: SyncService = Depends(get_sync_service),
    scheduler: SyncScheduler = Depends(get_scheduler),
) -> SyncStatusOut:
    channels = db.list_channels()
    expired = [c["name"] for c in channels if c.get("session_status") == "expired"]
    sync_times = [c["last_synced_at"] for c in channels if c.get("last_synced_at")]
    last_synced = max(sync_times) if sync_times else None
    runs = [SyncRunOut(**r) for r in db.list_sync_runs(limit=15)]

    return SyncStatusOut(
        is_syncing=sync_service.is_syncing,
        last_synced_at=last_synced,
        has_expired_sessions=bool(expired),
        expired_channels=expired,
        active_tier_intervals=scheduler.get_active_intervals(),
        recent_runs=runs,
    )


@router.get("/history", response_model=list[SyncRunOut])
def get_sync_history(
    limit: int = 30, db: Database = Depends(get_db)
) -> list[SyncRunOut]:
    return [SyncRunOut(**r) for r in db.list_sync_runs(limit=min(limit, 100))]
