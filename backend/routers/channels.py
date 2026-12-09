"""Channel management, Studio cookie import, and YouTube Data API channel linking."""

from __future__ import annotations

import asyncio
import logging
import re
import time

from fastapi import APIRouter, Depends, HTTPException, Query

from backend.config import AppConfig
from backend.database import Database, utc_now_iso
from backend.models import (
    ChannelCreateApiRequest,
    ChannelOut,
    ChannelToggleRequest,
    CookieImportRequest,
    LiveChannelMetricsResponse,
    LiveVideoMetrics,
    PlatformFilter,
    SessionRefreshResponse,
)
from backend.providers.base import RateLimitError
from backend.providers.studio_session import (
    StudioSessionProvider,
    inspect_session_expiry,
    refresh_studio_session,
    resolve_session_path,
    save_session_storage_state,
    session_lock,
)
from backend.providers.youtube_api import YouTubeApiError, YouTubeApiProvider
from backend.routers.deps import get_config, get_db, get_scheduler
from backend.scheduler import SyncScheduler

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/channels", tags=["channels"])

LIVE_CACHE_TTL_SEC = 4.0
_LIVE_CACHE: dict[tuple[int, str], tuple[float, LiveChannelMetricsResponse]] = {}
_LIVE_LOCKS: dict[tuple[int, str], asyncio.Lock] = {}


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", value.strip().lower()).strip("-")
    return slug[:48] or "channel"


def _enrich_channel(ch: dict, config: AppConfig) -> ChannelOut:
    expiry = inspect_session_expiry(
        ch.get("studio_session_path"),
        platform=str(ch.get("platform") or "youtube"),
        data_dir=config.data_dir,
    )
    return ChannelOut(**ch, **expiry)


@router.get("", response_model=list[ChannelOut])
def list_channels(
    platform: PlatformFilter = Query(default="all"),
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> list[ChannelOut]:
    return [_enrich_channel(c, config) for c in db.list_channels(platform=platform)]


@router.post("/import-cookies", response_model=ChannelOut)
async def import_studio_cookies(
    payload: CookieImportRequest,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> ChannelOut:
    """Validate and store YouTube/TikTok/Instagram session cookies (Playwright storage_state or cookie array)."""
    plat = payload.platform or "youtube"
    slug_prefix = "studio" if plat == "youtube" else plat

    raw_channel_id = (payload.channel_id or "").strip()
    if payload.channel_id is not None and (not raw_channel_id or raw_channel_id.lower() == "all"):
        raise HTTPException(
            status_code=400,
            detail="channel_id must be a non-empty identifier and cannot be 'all'.",
        )

    channel_id = (
        raw_channel_id
        or (payload.youtube_channel_id or "").strip()
        or f"{slug_prefix}-{_slugify(payload.account_name)}"
    )
    if channel_id.lower() == "all":
        raise HTTPException(status_code=400, detail="channel_id cannot be 'all'.")

    # Derive unique storage filename from channel_id so two accounts with similar display names never clobber each other
    file_slug = channel_id if channel_id.startswith(f"{slug_prefix}-") else f"{slug_prefix}-{channel_id}"
    target_session_path = config.sessions_dir / f"{_slugify(file_slug)}.json"
    try:
        async with session_lock(target_session_path):
            saved_path, cookie_count = save_session_storage_state(
                config.sessions_dir,
                file_slug,
                payload.cookies_json,
                platform=plat,
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    source_type = (
        "tiktok_session"
        if plat == "tiktok"
        else ("instagram_session" if plat == "instagram" else "studio_session")
    )
    ch = db.upsert_channel(
        channel_id,
        payload.account_name.strip(),
        platform=plat,
        add_source_type=source_type,
        studio_session_path=f"sessions/{saved_path.name}",
        session_status="active",
        session_message=f"Saved {cookie_count} cookies ({plat}). Click Sync Now to fetch metrics.",
        youtube_channel_id=payload.youtube_channel_id if plat == "youtube" else None,
    )
    return _enrich_channel(ch, config)


@router.post("/connect-api", response_model=ChannelOut)
async def connect_youtube_api_channel(
    payload: ChannelCreateApiRequest,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
    scheduler: SyncScheduler = Depends(get_scheduler),
) -> ChannelOut:
    """Connect a channel using YouTube Data API v3 (strictly read-only)."""
    supplied_key = (payload.api_key or "").strip()
    api_key = supplied_key or db.get_setting("youtube_api_key", "").strip()

    ident = payload.youtube_channel_id.strip()
    if api_key:
        provider = YouTubeApiProvider(api_key)
        try:
            resolved = await provider.resolve_channel(ident)
        except Exception as exc:
            safe_detail = re.sub(r"([?&]key=)[^&\s\"']+", r"\1[REDACTED]", str(exc))
            raise HTTPException(
                status_code=400,
                detail=f"Could not verify channel with YouTube Data API v3: {safe_detail}",
            ) from exc

        # Persist API key only after verification succeeds
        if supplied_key:
            db.update_settings({"youtube_api_key": supplied_key})
            scheduler.reconfigure()

        ch = db.upsert_channel(
            resolved.channel_id,
            payload.name or resolved.name,
            handle=payload.handle or resolved.handle,
            avatar_url=resolved.avatar_url,
            add_source_type="youtube_api",
            youtube_channel_id=resolved.youtube_channel_id,
            uploads_playlist_id=resolved.uploads_playlist_id,
            api_enabled=True,
            subscriber_count=resolved.subscriber_count,
            total_views=resolved.total_views,
        )
        return _enrich_channel(ch, config)

    # Allow registering channel ID before API key is added if user provided a name
    channel_id = ident if ident.startswith("UC") else f"yt-{_slugify(ident)}"
    ch = db.upsert_channel(
        channel_id,
        payload.name or ident,
        handle=payload.handle or (ident if ident.startswith("@") else None),
        add_source_type="youtube_api",
        youtube_channel_id=ident if ident.startswith("UC") else None,
        api_enabled=True,
    )
    return _enrich_channel(ch, config)


@router.patch("/{channel_id}/enabled", response_model=ChannelOut)
def toggle_channel_enabled(
    channel_id: str,
    payload: ChannelToggleRequest,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> ChannelOut:
    updated = db.set_channel_enabled(channel_id, payload.enabled)
    if updated is None:
        raise HTTPException(status_code=404, detail="Channel not found")
    return _enrich_channel(updated, config)


@router.post("/{channel_id}/refresh-session", response_model=SessionRefreshResponse)
async def refresh_channel_session(
    channel_id: str,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> SessionRefreshResponse:
    """Verify a channel's stored Studio session in headless Chromium and rotate cookies."""
    ch = db.get_channel(channel_id)
    if ch is None:
        raise HTTPException(status_code=404, detail="Channel not found")
    raw_session = ch.get("studio_session_path")
    if not raw_session:
        raise HTTPException(
            status_code=400,
            detail="This channel does not have a Studio session file attached.",
        )

    try:
        session_path = resolve_session_path(raw_session, config.data_dir)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if str(ch.get("platform") or "youtube") == "instagram":
        raise HTTPException(
            status_code=400,
            detail="Instagram session refresh is not yet supported.",
        )

    ok, message = await refresh_studio_session(
        session_path,
        platform=str(ch.get("platform") or "youtube"),
        youtube_channel_id=ch.get("youtube_channel_id"),
    )
    new_status = "active" if ok else (
        "expired" if "expired" in message.lower() or "sign-in" in message.lower() else ch.get("session_status", "active")
    )
    updated = db.upsert_channel(
        channel_id,
        ch["name"],
        platform=str(ch.get("platform") or "youtube"),
        session_status=new_status,
        session_message=message,
    )
    return SessionRefreshResponse(
        ok=ok,
        refreshed=ok,
        message=message,
        channel=_enrich_channel(updated, config),
    )


@router.delete("/{channel_id}")
def delete_channel(
    channel_id: str,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> dict:
    ch = db.get_channel(channel_id)
    if ch is None:
        raise HTTPException(status_code=404, detail="Channel not found")

    raw_session = ch.get("studio_session_path")
    deleted = db.delete_channel(channel_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Channel not found")

    if raw_session:
        try:
            target = resolve_session_path(str(raw_session), config.data_dir)
            still_referenced = False
            for other in db.list_channels():
                other_raw = other.get("studio_session_path")
                if not other_raw:
                    continue
                try:
                    if resolve_session_path(str(other_raw), config.data_dir) == target:
                        still_referenced = True
                        break
                except ValueError:
                    continue
            if not still_referenced:
                target.unlink(missing_ok=True)
                lock_file = target.parent / f"{target.name}.lock"
                lock_file.unlink(missing_ok=True)
        except (ValueError, OSError):
            pass

    return {"deleted": True, "channel_id": channel_id}


def _get_live_lock(cache_key: tuple[int, str]) -> asyncio.Lock:
    lock = _LIVE_LOCKS.get(cache_key)
    if lock is None:
        lock = asyncio.Lock()
        _LIVE_LOCKS[cache_key] = lock
    return lock


@router.get("/{channel_id}/live", response_model=LiveChannelMetricsResponse)
async def get_channel_live_metrics(
    channel_id: str,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> LiveChannelMetricsResponse:
    """Return near-real-time channel & recent video metrics (4s TTL cache, zero SQLite writes)."""
    ch = db.get_channel(channel_id)
    if ch is None:
        raise HTTPException(status_code=404, detail="Channel not found")

    cache_key = (id(db), channel_id)
    now_mono = time.monotonic()
    cached = _LIVE_CACHE.get(cache_key)
    if cached is not None and (now_mono - cached[0]) < LIVE_CACHE_TTL_SEC:
        return cached[1]

    async with _get_live_lock(cache_key):
        now_mono = time.monotonic()
        cached = _LIVE_CACHE.get(cache_key)
        if cached is not None and (now_mono - cached[0]) < LIVE_CACHE_TTL_SEC:
            return cached[1]

        recent_rows = db.list_recent_video_metrics(channel_id, limit=15)
        video_ids = [str(r["video_id"]) for r in recent_rows if r.get("video_id")]
        platform = str(ch.get("platform") or "youtube")

        payload: dict | None = None
        source: str = "db_fallback"
        recommended_interval_sec = 30

        if platform == "youtube":
            if ch.get("studio_session_path"):
                studio_provider = StudioSessionProvider(data_dir=config.data_dir)
                try:
                    payload = await studio_provider.fetch_live_pulse_http(ch, video_ids)
                except RateLimitError as exc:
                    raise HTTPException(
                        status_code=429,
                        detail=str(exc),
                        headers={"Retry-After": "30"},
                    ) from exc
                if payload is not None:
                    source = "studio_http"
                    recommended_interval_sec = 5

            if payload is None:
                api_key = db.get_setting("youtube_api_key", "").strip()
                if api_key and ch.get("youtube_channel_id"):
                    yt_provider = YouTubeApiProvider(api_key)
                    try:
                        payload = await yt_provider.fetch_live_pulse(ch, video_ids)
                    except RateLimitError as exc:
                        raise HTTPException(
                            status_code=429,
                            detail=str(exc),
                            headers={"Retry-After": "30"},
                        ) from exc
                    except YouTubeApiError as exc:
                        logger.warning("Live pulse YouTube API fallback failed for %s: %s", channel_id, exc)
                        payload = None
                    if payload is not None:
                        source = "youtube_api"
                        recommended_interval_sec = 30

        if payload is not None:
            sub_count = payload.get("subscriber_count")
            if sub_count is None:
                sub_count = ch.get("subscriber_count")
            total_views = payload.get("total_views")
            if total_views is None:
                total_views = ch.get("total_views")
            sub_exact = bool(payload.get("subscriber_count_exact"))
            live_videos = [
                LiveVideoMetrics(**v) for v in (payload.get("videos") or [])
            ]
        else:
            source = "db_fallback"
            recommended_interval_sec = 30
            sub_count = ch.get("subscriber_count")
            total_views = ch.get("total_views")
            sub_exact = sub_count is not None and int(sub_count) < 1000
            live_videos = [
                LiveVideoMetrics(
                    video_id=str(r["video_id"]),
                    views=r.get("views"),
                    likes=r.get("likes"),
                    comments=r.get("comments"),
                )
                for r in recent_rows
                if r.get("video_id")
            ]

        response = LiveChannelMetricsResponse(
            channel_id=channel_id,
            source=source,  # type: ignore[arg-type]
            fetched_at=utc_now_iso(),
            recommended_interval_sec=recommended_interval_sec,
            subscriber_count=sub_count,
            subscriber_count_exact=sub_exact,
            total_views=total_views,
            videos=live_videos,
        )
        _LIVE_CACHE[cache_key] = (time.monotonic(), response)
        return response
