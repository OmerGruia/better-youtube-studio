"""Comments listing, YouTube Studio comment sync, and Creator Heart toggle endpoints."""

from __future__ import annotations

import re
from fastapi import APIRouter, Depends, HTTPException, Query

from backend.database import Database
from backend.models import (
    CommentHeartRequest,
    CommentOut,
    CommentSyncRequest,
    ContentFilter,
    DateRangeFilter,
    PlatformFilter,
)
from backend.providers.base import SessionExpiredError
from backend.routers.deps import get_db, get_sync_service
from backend.services.sync_service import SyncService

router = APIRouter(prefix="/api/comments", tags=["comments"])


def _comment_age_days(published_text: str | None) -> float | None:
    if not published_text:
        return None
    s = published_text.strip().lower()
    m = re.search(r"(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago", s)
    if not m:
        return None
    val = int(m.group(1))
    unit = m.group(2)
    if unit in ("second", "minute", "hour"):
        return 0.0
    if unit == "day":
        return float(val)
    if unit == "week":
        return float(val * 7)
    if unit == "month":
        return float(val * 30)
    if unit == "year":
        return float(val * 365)
    return None


def _within_date_range(published_text: str | None, date_range: DateRangeFilter) -> bool:
    if date_range == "all":
        return True
    days = _comment_age_days(published_text)
    if days is None:
        return True
    max_days = {"7d": 7.0, "28d": 28.0, "90d": 90.0}[date_range]
    return days <= max_days


@router.get("", response_model=list[CommentOut])
def list_comments(
    channel_id: str | None = Query(default=None),
    platform: PlatformFilter = Query(default="all"),
    video_id: str | None = Query(default=None),
    hearted: bool | None = Query(default=None),
    content_type: ContentFilter = Query(default="all"),
    date_range: DateRangeFilter = Query(default="all"),
    limit: int = Query(default=100, ge=1, le=500),
    db: Database = Depends(get_db),
) -> list[CommentOut]:
    rows = db.list_comments(
        channel_id=channel_id,
        platform=platform,
        video_id=video_id,
        hearted=hearted,
        content_type=content_type,
        limit=limit if date_range == "all" else 500,
    )
    if date_range != "all":
        rows = [r for r in rows if _within_date_range(r.get("published_text"), date_range)][:limit]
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
        channels_with_session = [
            c for c in channels if c.get("studio_session_path")
        ]
    else:
        channels = db.list_channels()
        channels_with_session = [
            c
            for c in channels
            if c.get("studio_session_path") and c.get("enabled", True)
        ]

    if not channels_with_session:
        raise HTTPException(
            status_code=400,
            detail="No enabled channel with an active session found to fetch comments.",
        )

    succeeded = 0
    last_expired: SessionExpiredError | None = None
    last_error: Exception | None = None
    for ch in channels_with_session:
        plat = ch.get("platform") or "youtube"
        try:
            if plat == "tiktok":
                fetched = await sync_service.tiktok_provider.fetch_comments(
                    ch, video_id=req.video_id
                )
            elif plat == "instagram":
                recent_ig_ids: list[str] | None = None
                if not req.video_id:
                    with db.connection() as conn:
                        id_rows = conn.execute(
                            """
                            SELECT video_id FROM videos
                            WHERE channel_id = ?
                            ORDER BY published_at DESC NULLS LAST, last_synced_at DESC
                            LIMIT 6
                            """,
                            (ch["id"],),
                        ).fetchall()
                    recent_ig_ids = [r["video_id"] for r in id_rows]
                fetched = await sync_service.instagram_provider.fetch_comments(
                    ch,
                    video_id=req.video_id,
                    target_video_ids=recent_ig_ids,
                )
            else:
                fetched = await sync_service.studio_provider.fetch_comments(
                    ch, video_id=req.video_id
                )
            db.upsert_comments(fetched)
            succeeded += 1
        except SessionExpiredError as exc:
            db.update_channel_sync_meta(
                ch["id"], session_status="expired", session_message=str(exc)
            )
            last_expired = exc
            if len(channels_with_session) == 1:
                raise HTTPException(status_code=401, detail=str(exc)) from exc
        except Exception as exc:
            last_error = exc
            if len(channels_with_session) == 1:
                raise HTTPException(
                    status_code=502,
                    detail=f"Failed to sync comments from {plat}: {exc}",
                ) from exc

    if succeeded == 0:
        if last_expired is not None:
            raise HTTPException(status_code=401, detail=str(last_expired)) from last_expired
        if last_error is not None:
            raise HTTPException(
                status_code=502,
                detail=f"Failed to sync comments: {last_error}",
            ) from last_error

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
    if channel is None:
        raise HTTPException(status_code=404, detail="Channel not found for comment.")
    if (channel.get("platform") or "youtube") != "youtube":
        raise HTTPException(
            status_code=400,
            detail="Creator Heart is only supported for YouTube comments.",
        )
    if not channel.get("studio_session_path"):
        raise HTTPException(
            status_code=400,
            detail="Channel does not have an active YouTube Studio session.",
        )

    try:
        new_state = await sync_service.studio_provider.toggle_heart_comment(
            channel,
            comment_id=comment_id,
            comment_text=comment["text"],
            author_name=comment.get("author_name"),
            video_id=comment.get("video_id"),
            heart=payload.heart,
        )
    except SessionExpiredError as exc:
        db.update_channel_sync_meta(
            channel["id"], session_status="expired", session_message=str(exc)
        )
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not update Creator Heart in YouTube Studio: {exc}",
        ) from exc

    db.set_comment_hearted(comment_id, new_state)
    return {"comment_id": comment_id, "is_hearted": new_state}
