"""Unified Queue Feed loader: YouTube Studio scheduled uploads + optional external JSON/HTTP feed."""

from __future__ import annotations

import ipaddress
import json
import socket
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from backend.analytics import get_enriched_videos, parse_iso_dt
from backend.database import Database, utc_now_iso
from backend.models import QueueFeedResponse, QueueItemOut

MAX_QUEUE_FEED_BYTES = 5 * 1024 * 1024  # 5 MB hard cap for local and HTTP feeds


def _is_blocked_ip(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def validate_queue_feed_source(
    source: str,
    queue_dir: Path,
    allowed_hosts: tuple[str, ...] = (),
) -> tuple[str, str | Path | None]:
    """Validate an external queue feed source (local queue JSON or SSRF-safe HTTP(S) URL).

    Returns ("http", url) or ("local", resolved_path). Raises ValueError if disallowed.
    """
    cleaned = source.strip()
    if not cleaned:
        raise ValueError("Queue feed source is empty.")

    if cleaned.startswith(("http://", "https://")):
        parsed = urllib.parse.urlparse(cleaned)
        host = (parsed.hostname or "").strip().lower()
        if not host:
            raise ValueError("Queue feed URL must include a valid hostname.")
        if parsed.username or parsed.password:
            raise ValueError("Queue feed URL must not include embedded credentials.")

        if host in allowed_hosts:
            return "http", cleaned

        # Reject bare IP literals that are non-global
        try:
            ipaddress.ip_address(host)
            if _is_blocked_ip(host):
                raise ValueError(
                    "Queue feed URL cannot target private, loopback, or link-local IP addresses "
                    "unless explicitly allowlisted via QUEUE_FEED_ALLOWED_HOSTS."
                )
            return "http", cleaned
        except ValueError as ip_exc:
            if "QUEUE_FEED_ALLOWED_HOSTS" in str(ip_exc):
                raise

        # Resolve DNS and verify every resolved address is publicly routable
        try:
            infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80), type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ValueError(f"Unable to resolve queue feed host '{host}'.") from exc

        resolved_ips = {info[4][0] for info in infos if info and info[4]}
        if not resolved_ips or any(_is_blocked_ip(ip) for ip in resolved_ips):
            raise ValueError(
                f"Queue feed host '{host}' resolves to a private, loopback, or link-local address. "
                "Add it to QUEUE_FEED_ALLOWED_HOSTS if intentional."
            )
        return "http", cleaned

    if "://" in cleaned:
        raise ValueError("Unsupported URL scheme for queue feed source (only http/https or local JSON files allowed).")

    queue_root = queue_dir.resolve()
    raw_path = Path(cleaned)

    if raw_path.is_absolute():
        candidate = raw_path.resolve()
    else:
        # Support both "feed.json" and legacy "queue/feed.json" relative to ./data/
        parts = raw_path.parts
        rel = Path(*parts[1:]) if parts and parts[0] == "queue" else raw_path
        # Reject any nested subdirectory other than the legacy queue/ prefix
        if len(rel.parts) != 1 or ".." in rel.parts:
            raise ValueError("Queue feed file must be a single .json file inside ./data/queue/.")
        candidate = (queue_root / rel).resolve()

    if queue_root != candidate and queue_root not in candidate.parents:
        raise ValueError("Queue feed file must be located inside the queue directory (./data/queue/).")
    if candidate.suffix.lower() != ".json":
        raise ValueError("Queue feed file must be a .json file inside ./data/queue/.")

    return "local", candidate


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
    plat_raw = str(raw.get("platform") or "youtube").strip().lower()
    plat = plat_raw if plat_raw in ("youtube", "tiktok", "instagram") else "youtube"
    vid = raw.get("video_id") or raw.get("youtube_video_id")
    return QueueItemOut(
        id=item_id,
        title=title,
        platform=plat,  # type: ignore[arg-type]
        channel_name=raw.get("channel_name") or raw.get("channel"),
        channel_id=raw.get("channel_id"),
        thumbnail_url=raw.get("thumbnail_url")
        or (f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if vid and plat == "youtube" else None),
        content_type=str(raw.get("content_type") or raw.get("format") or "short"),
        status=str(raw.get("status") or raw.get("state") or "scheduled").lower(),
        scheduled_for=raw.get("scheduled_for")
        or raw.get("publish_at")
        or raw.get("scheduled_at"),
        video_id=vid,
        tags=tags,
        notes=raw.get("notes") or raw.get("error"),
    )


async def _fetch_http_json_bounded(url: str) -> Any:
    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False) as client:
        async with client.stream("GET", url) as resp:
            if 300 <= resp.status_code < 400:
                raise ValueError("Queue feed HTTP redirects are disabled for security.")
            resp.raise_for_status()
            chunks: list[bytes] = []
            total = 0
            async for chunk in resp.aiter_bytes():
                total += len(chunk)
                if total > MAX_QUEUE_FEED_BYTES:
                    raise ValueError("External queue feed response exceeds 5 MB limit.")
                chunks.append(chunk)
            return json.loads(b"".join(chunks).decode("utf-8"))


async def load_external_queue_feed(
    db: Database,
    data_dir: Path,
    *,
    channel_id: str | None = None,
    platform: str = "all",
    allowed_hosts: tuple[str, ...] = (),
) -> QueueFeedResponse:
    """Combine Studio/TikTok/IG scheduled uploads with optional external JSON/HTTP queue feed."""
    fetched_at = utc_now_iso()
    studio_rows = db.list_scheduled_videos(channel_id=channel_id, platform=platform)
    items: list[QueueItemOut] = []
    seen_video_ids: set[str] = set()

    for r in studio_rows:
        vid = r["video_id"]
        plat = str(r.get("platform") or "youtube")
        seen_video_ids.add(vid)
        items.append(
            QueueItemOut(
                id=vid,
                video_id=vid,
                platform=plat,  # type: ignore[arg-type]
                title=r["title"],
                channel_id=r["channel_id"],
                channel_name=r.get("channel_name"),
                thumbnail_url=r.get("thumbnail_url")
                or (f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if plat == "youtube" else None),
                content_type=r.get("content_type") or "short",
                status="scheduled",
                scheduled_for=r["scheduled_for"],
            )
        )

    source = db.get_setting("queue_feed_source", "").strip()
    external_error: str | None = None
    queue_dir = (data_dir / "queue").resolve()

    if source:
        try:
            kind, candidate = validate_queue_feed_source(source, queue_dir, allowed_hosts)
            payload: Any = None
            if kind == "http":
                payload = await _fetch_http_json_bounded(source)
            elif candidate is not None:
                if not candidate.exists() or not candidate.is_file():
                    external_error = f"Queue feed file not found in ./data/queue/: {candidate.name}"
                elif candidate.stat().st_size > MAX_QUEUE_FEED_BYTES:
                    external_error = "Queue feed file exceeds 5 MB limit."
                else:
                    payload = json.loads(candidate.read_text(encoding="utf-8"))

            if payload is not None:
                raw_items = _extract_items_from_payload(payload)
                for idx, raw in enumerate(raw_items):
                    ext_item = _normalize_queue_item(raw, idx)
                    if platform and platform != "all" and ext_item.platform != platform:
                        continue
                    if (
                        channel_id
                        and channel_id != "all"
                        and ext_item.channel_id
                        and ext_item.channel_id != channel_id
                    ):
                        continue
                    if ext_item.video_id and ext_item.video_id in seen_video_ids:
                        continue
                    items.append(ext_item)
        except ValueError as exc:
            external_error = str(exc)
        except httpx.HTTPStatusError as exc:
            external_error = f"External queue feed returned HTTP {exc.response.status_code}."
        except Exception:
            external_error = "Failed to load external queue feed."

    if not source and not items:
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

    if external_error and not items:
        return QueueFeedResponse(
            configured=True,
            source=source,
            status="error",
            error=external_error,
            fetched_at=fetched_at,
        )

    # Sort soonest scheduled first (timezone-aware), unscheduled items after
    max_dt = datetime.max.replace(tzinfo=timezone.utc)

    def _sort_key(item: QueueItemOut) -> tuple[bool, datetime]:
        dt = parse_iso_dt(item.scheduled_for)
        return (dt is None, dt or max_dt)

    items.sort(key=_sort_key)

    # Cross-reference with live performance only if any queued video_id exists in videos table
    video_ids_present = sorted({item.video_id for item in items if item.video_id})
    if video_ids_present:
        matched_ids: set[str] = set()
        chunk_size = 500
        with db.connection() as conn:
            for start in range(0, len(video_ids_present), chunk_size):
                chunk = video_ids_present[start : start + chunk_size]
                placeholders = ",".join("?" for _ in chunk)
                matched_rows = conn.execute(
                    f"SELECT video_id FROM videos WHERE video_id IN ({placeholders})",
                    chunk,
                ).fetchall()
                matched_ids.update(r["video_id"] for r in matched_rows)
        if matched_ids:
            live_videos = {
                v.video_id: v
                for v in get_enriched_videos(db, content_type="all", date_range="all")
                if v.video_id in matched_ids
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

    plat_set = {item.platform for item in items if item.platform}
    has_non_yt = any(p != "youtube" for p in plat_set)
    base_label = (
        "Studio Scheduled Uploads"
        if has_non_yt
        else "YouTube Studio Scheduled Uploads"
    )
    source_label = (
        f"{'Scheduled Uploads' if has_non_yt else 'YouTube Studio'} + {source}"
        if source and studio_rows
        else (source or base_label)
    )

    return QueueFeedResponse(
        configured=True,
        source=source_label,
        status="ok",
        error=external_error,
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
