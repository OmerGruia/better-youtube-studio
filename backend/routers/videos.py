"""Videos list, slide-over detail, local notes, and custom key-value tags."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from backend.analytics import get_enriched_videos, get_video_detail
from backend.database import Database
from backend.models import (
    ContentFilter,
    DateRangeFilter,
    PlatformFilter,
    VideoDetailOut,
    VideoNotesUpdate,
    VideoRowOut,
    VideoTagsUpdate,
)
from backend.providers.base import SessionExpiredError
from backend.routers.deps import get_db, get_sync_service
from backend.services.sync_service import SyncService

router = APIRouter(prefix="/api/videos", tags=["videos"])


@router.get("", response_model=list[VideoRowOut])
def list_videos(
    channel_id: str | None = Query(default=None),
    platform: PlatformFilter = Query(default="all"),
    content_type: ContentFilter = Query(default="all"),
    date_range: DateRangeFilter = Query(default="28d"),
    search: str | None = Query(default=None),
    tag_key: str | None = Query(default=None),
    tag_value: str | None = Query(default=None),
    db: Database = Depends(get_db),
) -> list[VideoRowOut]:
    return get_enriched_videos(
        db,
        channel_id=channel_id,
        platform=platform,
        content_type=content_type,
        date_range=date_range,
        search=search,
        tag_key=tag_key,
        tag_value=tag_value,
    )


@router.get("/{video_id}", response_model=VideoDetailOut)
def read_video_detail(
    video_id: str, db: Database = Depends(get_db)
) -> VideoDetailOut:
    detail = get_video_detail(db, video_id)
    if detail is None:
        raise HTTPException(status_code=404, detail="Video not found")
    return detail


@router.patch("/{video_id}/notes")
def update_video_notes(
    video_id: str,
    payload: VideoNotesUpdate,
    db: Database = Depends(get_db),
) -> dict:
    ok = db.set_video_notes(video_id, payload.notes)
    if not ok:
        raise HTTPException(status_code=404, detail="Video not found")
    return {"video_id": video_id, "notes": payload.notes}


@router.put("/{video_id}/tags")
def update_video_tags(
    video_id: str,
    payload: VideoTagsUpdate,
    db: Database = Depends(get_db),
) -> dict:
    with db.connection() as conn:
        exists = conn.execute(
            "SELECT 1 FROM videos WHERE video_id = ?", (video_id,)
        ).fetchone()
    if not exists:
        raise HTTPException(status_code=404, detail="Video not found")

    tags = db.set_video_tags(video_id, payload.tags, replace=payload.replace)
    return {"video_id": video_id, "tags": tags}


@router.delete("/{video_id}/tags/{tag_key}")
def delete_video_tag(
    video_id: str,
    tag_key: str,
    db: Database = Depends(get_db),
) -> dict:
    deleted = db.delete_video_tag(video_id, tag_key)
    if not deleted:
        raise HTTPException(status_code=404, detail="Tag not found")
    return {"video_id": video_id, "deleted_key": tag_key}


@router.post("/{video_id}/refresh-studio")
async def refresh_video_studio_metrics(
    video_id: str,
    sync_service: SyncService = Depends(get_sync_service),
) -> dict:
    """On-demand deep Studio fetch for a single video (VVSA, watch time, historical velocity curve)."""
    try:
        return await sync_service.refresh_video_deep(video_id)
    except ValueError as exc:
        status_code = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status_code, detail=str(exc)) from exc
    except SessionExpiredError as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
