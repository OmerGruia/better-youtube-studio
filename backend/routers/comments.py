"""Comments listing, YouTube Studio comment sync, and Creator Heart toggle endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query

from backend.database import Database
from backend.models import CommentHeartRequest, CommentOut, CommentSyncRequest
from backend.providers.base import SessionExpiredError
from backend.routers.deps import get_db, get_sync_service
from backend.services.sync_service import SyncService

router = APIRouter(prefix="/api/comments", tags=["comments"])


@router.get("", response_model=list[CommentOut])
def list_comments(
    channel_id: str | None = Query(default=None),
    video_id: str | None = Query(default=None),
    hearted: bool | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Database = Depends(get_db),
) -> list[CommentOut]:
    rows = db.list_comments(
        channel_id=channel_id,
        video_id=video_id,
        hearted=hearted,
        limit=limit,
    )
    return [CommentOut(**r) for r in rows]


@router.post("/sync", response_model=list[CommentOut])
async def sync_comments(
    payload: CommentSyncRequest | None = None,
    db: Database = Depends(get_db),
    sync_service: SyncService = Depends(get_sync_service),
) -> list[CommentOut]:
    req = payload or CommentSyncRequest()
    target_channel_id = req.channel_id
    if not target_channel_id and req.video_id:
        with db.connection() as conn:
            row = conn.execute(
                "SELECT channel_id FROM videos WHERE video_id = ?", (req.video_id,)
            ).fetchone()
        if row:
            target_channel_id = row["channel_id"]

    if target_channel_id and target_channel_id != "all":
        ch = db.get_channel(target_channel_id)
        channels = [ch] if ch else []
    else:
        channels = db.list_channels()

    channels_with_studio = [c for c in channels if c.get("studio_session_path")]
    if not channels_with_studio:
        raise HTTPException(
            status_code=400,
            detail="No channel with an active YouTube Studio session found to fetch comments.",
        )

    for ch in channels_with_studio:
        try:
            fetched = await sync_service.studio_provider.fetch_comments(
                ch, video_id=req.video_id
            )
            db.upsert_comments(fetched)
        except SessionExpiredError as exc:
            db.update_channel_sync_meta(
                ch["id"], session_status="expired", session_message=str(exc)
            )
            raise HTTPException(status_code=401, detail=str(exc)) from exc

    rows = db.list_comments(
        channel_id=target_channel_id,
        video_id=req.video_id,
        limit=100,
    )
    return [CommentOut(**r) for r in rows]


@router.post("/{comment_id}/heart")
async def heart_comment(
    comment_id: str,
    payload: CommentHeartRequest,
    db: Database = Depends(get_db),
    sync_service: SyncService = Depends(get_sync_service),
) -> dict:
    comment = db.get_comment(comment_id)
    if comment is None:
        raise HTTPException(status_code=404, detail="Comment not found")

    channel = db.get_channel(comment["channel_id"])
    if channel is None or not channel.get("studio_session_path"):
        raise HTTPException(
            status_code=400,
            detail="Channel does not have an active YouTube Studio session.",
        )

    try:
        new_state = await sync_service.studio_provider.toggle_heart_comment(
            channel,
            comment_id=comment_id,
            comment_text=comment["text"],
            video_id=comment.get("video_id"),
            heart=payload.heart,
        )
    except SessionExpiredError as exc:
        db.update_channel_sync_meta(
            channel["id"], session_status="expired", session_message=str(exc)
        )
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    db.set_comment_hearted(comment_id, new_state)
    return {"comment_id": comment_id, "is_hearted": new_state}
