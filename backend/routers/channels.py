"""Channel management, Studio cookie import, and YouTube Data API channel linking."""

from __future__ import annotations

import re

from fastapi import APIRouter, Depends, HTTPException, Query

from backend.config import AppConfig
from backend.database import Database
from backend.models import (
    ChannelCreateApiRequest,
    ChannelOut,
    ChannelToggleRequest,
    CookieImportRequest,
    PlatformFilter,
    SessionRefreshResponse,
)
from backend.providers.studio_session import (
    inspect_session_expiry,
    refresh_studio_session,
    resolve_session_path,
    save_session_storage_state,
)
from backend.providers.youtube_api import YouTubeApiProvider
from backend.routers.deps import get_config, get_db, get_scheduler
from backend.scheduler import SyncScheduler

router = APIRouter(prefix="/api/channels", tags=["channels"])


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
def import_studio_cookies(
    payload: CookieImportRequest,
    db: Database = Depends(get_db),
    config: AppConfig = Depends(get_config),
) -> ChannelOut:
    """Validate and store YouTube/TikTok/Instagram session cookies (Playwright storage_state or cookie array)."""
    plat = payload.platform or "youtube"
    slug_prefix = "studio" if plat == "youtube" else plat
    try:
        saved_path, cookie_count = save_session_storage_state(
            config.sessions_dir,
            f"{slug_prefix}-{payload.account_name}" if plat != "youtube" else payload.account_name,
            payload.cookies_json,
            platform=plat,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    channel_id = (
        payload.channel_id
        or payload.youtube_channel_id
        or f"{slug_prefix}-{_slugify(payload.account_name)}"
    )
    source_type = "tiktok_session" if plat == "tiktok" else ("instagram_session" if plat == "instagram" else "studio_session")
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
    scheduler: SyncScheduler = Depends(get_scheduler),
) -> ChannelOut:
    """Connect a channel using YouTube Data API v3 (strictly read-only)."""
    api_key = (payload.api_key or "").strip() or db.get_setting("youtube_api_key", "").strip()
    if payload.api_key and payload.api_key.strip():
        db.update_settings({"youtube_api_key": payload.api_key.strip()})
        scheduler.reconfigure()

    ident = payload.youtube_channel_id.strip()
    if api_key:
        provider = YouTubeApiProvider(api_key)
        try:
            resolved = await provider.resolve_channel(ident)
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
            return ChannelOut(**ch)
        except Exception as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Could not verify channel with YouTube Data API v3: {exc}",
            ) from exc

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
    return ChannelOut(**ch)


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

    session_path = resolve_session_path(raw_session, config.data_dir)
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
def delete_channel(channel_id: str, db: Database = Depends(get_db)) -> dict:
    deleted = db.delete_channel(channel_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Channel not found")
    return {"deleted": True, "channel_id": channel_id}
