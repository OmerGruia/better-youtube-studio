"""Optional read-only External Queue Feed loader (local JSON or HTTP URL)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from backend.analytics import get_enriched_videos, parse_iso_dt
from backend.database import Database, utc_now_iso
from backend.models import QueueFeedResponse, QueueItemOut


def _extract_items_from_payload(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        return [x for x in payload if isinstance(x, dict)]
    if isinstance(payload, dict):
        for key in ("items", "queue", "scheduled", "uploads", "videos", "entries"):
            candidate = payload.get(key)
            if isinstance(candidate, list):
                return [x for x in candidate if isinstance(x, dict)]
    return []


def _normalize_queue_item(raw: dict[str, Any], index: int) -> QueueItemOut:
    item_id = str(
        raw.get("id")
        or raw.get("job_id")
        or raw.get("slug")
        or raw.get("video_id")
        or f"queue-{index + 1}"
    )
    title = str(
        raw.get("title")
        or raw.get("name")
        or raw.get("topic")
        or raw.get("filename")
        or item_id
    )
    tags_raw = raw.get("tags") or raw.get("metadata") or {}
    tags = (
        {str(k): str(v) for k, v in tags_raw.items() if v is not None}
        if isinstance(tags_raw, dict)
        else {}
    )
    return QueueItemOut(
        id=item_id,
        title=title,
        channel_name=raw.get("channel_name") or raw.get("channel"),
        channel_id=raw.get("channel_id"),
        content_type=str(raw.get("content_type") or raw.get("format") or "short"),
        status=str(raw.get("status") or raw.get("state") or "scheduled").lower(),
        scheduled_for=raw.get("scheduled_for")
        or raw.get("publish_at")
        or raw.get("scheduled_at"),
        video_id=raw.get("video_id") or raw.get("youtube_video_id"),
        tags=tags,
        notes=raw.get("notes") or raw.get("error"),
    )


async def load_external_queue_feed(
    db: Database, data_dir: Path
) -> QueueFeedResponse:
    """Load read-only queue feed from configured local JSON path or HTTP(S) URL."""
    source = db.get_setting("queue_feed_source", "").strip()
    if not source:
        return QueueFeedResponse(
            configured=False,
            source="",
            status="unconfigured",
            summary={
                "total": 0,
                "ready": 0,
                "scheduled": 0,
                "published": 0,
                "failed": 0,
                "runway_days": 0,
                "next_scheduled_at": None,
            },
            items=[],
        )

    fetched_at = utc_now_iso()
    try:
        if source.startswith(("http://", "https://")):
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.get(source)
                resp.raise_for_status()
                payload = resp.json()
        else:
            candidate = Path(source)
            if not candidate.is_absolute():
                candidate = (data_dir / source).resolve()
            if not candidate.exists():
                return QueueFeedResponse(
                    configured=True,
                    source=source,
                    status="error",
                    error=f"Queue feed file not found: {candidate}",
                    fetched_at=fetched_at,
                )
            payload = json.loads(candidate.read_text(encoding="utf-8"))
    except Exception as exc:
        return QueueFeedResponse(
            configured=True,
            source=source,
            status="error",
            error=f"Failed to load queue feed: {exc}",
            fetched_at=fetched_at,
        )

    raw_items = _extract_items_from_payload(payload)
    items = [_normalize_queue_item(r, idx) for idx, r in enumerate(raw_items)]

    # Cross-reference with live YouTube performance if video_id is present
    video_ids_present = {item.video_id for item in items if item.video_id}
    if video_ids_present:
        live_videos = {
            v.video_id: v
            for v in get_enriched_videos(db, content_type="all", date_range="all")
        }
        for item in items:
            if item.video_id and item.video_id in live_videos:
                lv = live_videos[item.video_id]
                item.live_views = lv.views
                item.live_outlier_score = lv.outlier_score

    # Compute queue health metrics
    now = datetime.now(timezone.utc)
    ready_count = sum(1 for i in items if i.status in ("ready", "queued", "pending"))
    scheduled_count = sum(1 for i in items if i.status in ("scheduled", "upcoming"))
    published_count = sum(1 for i in items if i.status in ("published", "uploaded", "live"))
    failed_count = sum(1 for i in items if i.status in ("failed", "error"))

    future_dates: list[datetime] = []
    for item in items:
        if item.status in ("published", "uploaded", "live", "failed", "error"):
            continue
        dt = parse_iso_dt(item.scheduled_for)
        if dt is not None and dt >= now:
            future_dates.append(dt)

    future_dates.sort()
    next_scheduled = future_dates[0].isoformat() if future_dates else None
    runway_days = (
        round((future_dates[-1] - now).total_seconds() / 86400.0, 1)
        if future_dates
        else 0.0
    )

    return QueueFeedResponse(
        configured=True,
        source=source,
        status="ok",
        fetched_at=fetched_at,
        summary={
            "total": len(items),
            "ready": ready_count,
            "scheduled": scheduled_count,
            "published": published_count,
            "failed": failed_count,
            "runway_days": runway_days,
            "next_scheduled_at": next_scheduled,
        },
        items=items,
    )
