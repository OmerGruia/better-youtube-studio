"""Smart tiered sync orchestration and provider execution."""

from __future__ import annotations

import asyncio
import logging
import re
from datetime import datetime, timezone
from typing import Any

from backend.analytics import parse_iso_dt
from backend.database import Database, utc_now_iso
from backend.providers.base import ProviderSyncResult, SessionExpiredError
from backend.providers.instagram_session import InstagramSessionProvider
from backend.providers.studio_session import StudioSessionProvider
from backend.providers.tiktok_session import TikTokStudioProvider
from backend.providers.youtube_api import YouTubeApiProvider

logger = logging.getLogger(__name__)


def _sanitize_error_message(exc: Exception) -> str:
    return re.sub(r"([?&]key=)[^&\s\"']+", r"\1[REDACTED]", str(exc))


def classify_video_ids_by_tier(
    videos: list[dict[str, Any]], now: datetime | None = None
) -> dict[str, list[str]]:
    """Partition video IDs into <=24h (live_pulse), <=48h (deep_studio), and >48h (historical)."""
    ref = now or datetime.now(timezone.utc)
    buckets: dict[str, list[str]] = {
        "live_pulse": [],
        "deep_studio": [],
        "historical": [],
    }
    for v in videos:
        vid = v["video_id"]
        pub = parse_iso_dt(v.get("published_at"))
        if pub is None:
            buckets["historical"].append(vid)
            continue
        age_hours = max(0.0, (ref - pub).total_seconds() / 3600.0)
        if age_hours <= 24.0:
            buckets["live_pulse"].append(vid)
            buckets["deep_studio"].append(vid)
        elif age_hours <= 48.0:
            buckets["deep_studio"].append(vid)
        else:
            buckets["historical"].append(vid)
    return buckets


class SyncService:
    """Coordinates read-only provider syncs across channels and tiers."""

    def __init__(
        self,
        db: Database,
        *,
        studio_provider: StudioSessionProvider | None = None,
        tiktok_provider: TikTokStudioProvider | None = None,
        instagram_provider: InstagramSessionProvider | None = None,
    ) -> None:
        self.db = db
        self.studio_provider = studio_provider or StudioSessionProvider()
        self.tiktok_provider = tiktok_provider or TikTokStudioProvider(
            data_dir=self.studio_provider.data_dir
        )
        self.instagram_provider = instagram_provider or InstagramSessionProvider(
            data_dir=self.studio_provider.data_dir
        )
        self._lock = asyncio.Lock()
        self._is_syncing = False

    @property
    def is_syncing(self) -> bool:
        return self._is_syncing

    def _get_channel_videos(self, channel_id: str) -> list[dict[str, Any]]:
        with self.db.connection() as conn:
            rows = conn.execute(
                "SELECT video_id, published_at FROM videos WHERE channel_id = ?",
                (channel_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def _persist_provider_result(
        self, channel_id: str, result: ProviderSyncResult
    ) -> tuple[int, int]:
        # Skip persistence if the channel was deleted while the sync was in flight
        if self.db.get_channel(channel_id) is None:
            logger.info("Skipping sync persistence for deleted channel %s", channel_id)
            return 0, 0

        videos_updated = 0
        snapshots_recorded = 0
        with self.db.transaction():
            if result.channel is not None:
                ch = result.channel
                self.db.upsert_channel(
                    channel_id,
                    ch.name,
                    platform=ch.platform,
                    handle=ch.handle,
                    avatar_url=ch.avatar_url,
                    add_source_type=result.provider,
                    youtube_channel_id=ch.youtube_channel_id,
                    uploads_playlist_id=ch.uploads_playlist_id,
                    subscriber_count=ch.subscriber_count,
                    total_views=ch.total_views,
                )

            for v in result.videos:
                has_views = v.views is not None
                self.db.upsert_video(
                    video_id=v.video_id,
                    channel_id=channel_id,
                    platform=v.platform,
                    canonical_clip_id=v.canonical_clip_id,
                    title=v.title,
                    description=v.description,
                    thumbnail_url=v.thumbnail_url,
                    published_at=v.published_at,
                    duration_seconds=v.duration_seconds,
                    content_type=v.content_type,
                    views=v.views,
                    realtime_views_48h=v.realtime_views_48h,
                    realtime_views_60m=v.realtime_views_60m,
                    likes=v.likes,
                    comments=v.comments,
                    shares=v.shares,
                    saves=v.saves,
                    reach=v.reach,
                    watch_time_hours=v.watch_time_hours,
                    subs_gained=v.subs_gained,
                    subs_lost=v.subs_lost,
                    impressions=v.impressions,
                    ctr_pct=v.ctr_pct,
                    avd_seconds=v.avd_seconds,
                    avg_pct_viewed=v.avg_pct_viewed,
                    viewed_pct=v.viewed_pct,
                    swiped_away_pct=v.swiped_away_pct,
                    loop_pct=v.loop_pct,
                    source=result.provider,
                    record_snapshot=has_views,
                )
                videos_updated += 1
                if has_views:
                    snapshots_recorded += 1
                if v.historical_snapshots:
                    snapshots_recorded += self.db.upsert_historical_snapshots(
                        v.video_id,
                        channel_id,
                        v.historical_snapshots,
                        source=f"{result.provider}_history",
                    )

            for d in result.daily_metrics:
                self.db.upsert_daily_metric(
                    channel_id=channel_id,
                    video_id=d.video_id,
                    date=d.date,
                    views=d.views,
                    watch_time_hours=d.watch_time_hours,
                    subs_gained=d.subs_gained,
                    impressions=d.impressions,
                    ctr_pct=d.ctr_pct,
                    viewed_pct=d.viewed_pct,
                    avg_pct_viewed=d.avg_pct_viewed,
                )

            if result.provider in ("studio_session", "tiktok_session", "instagram_session") and result.scheduled_videos_fetched:
                sched_platform = (
                    "tiktok"
                    if result.provider == "tiktok_session"
                    else ("instagram" if result.provider == "instagram_session" else "youtube")
                )
                self.db.replace_scheduled_videos(
                    channel_id,
                    [
                        {
                            "video_id": sv.video_id,
                            "platform": sched_platform,
                            "title": sv.title,
                            "thumbnail_url": sv.thumbnail_url,
                            "duration_seconds": sv.duration_seconds,
                            "content_type": sv.content_type,
                            "scheduled_for": sv.scheduled_for,
                        }
                        for sv in result.scheduled_videos
                    ],
                    platform=sched_platform,
                )

        return videos_updated, snapshots_recorded

    async def sync_channel(
        self,
        channel: dict[str, Any],
        *,
        tier: str = "manual",
        use_api_override: YouTubeApiProvider | None = None,
    ) -> dict[str, Any]:
        """Sync a single channel for the requested tier."""
        channel_id = channel["id"]
        if not channel.get("enabled", True):
            return {
                "channel_id": channel_id,
                "tier": tier,
                "status": "disabled",
                "videos_updated": 0,
                "snapshots_recorded": 0,
                "message": "Channel is disabled; skipping sync.",
            }

        platform = channel.get("platform") or "youtube"
        now_iso = utc_now_iso()

        # Route Instagram channels directly to InstagramSessionProvider
        if platform == "instagram":
            if tier == "live_pulse":
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "skipped",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": "Instagram sync runs on deep, historical, and manual tiers (skipped on 60s live pulse).",
                }
            if not channel.get("studio_session_path"):
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "skipped",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": "No Instagram session attached.",
                }
            run_id = self.db.create_sync_run(channel_id, tier, "instagram_session")
            try:
                res = await self.instagram_provider.fetch_channel_data(channel, tier=tier)
                updated, snaps = self._persist_provider_result(channel_id, res)
                self.db.update_channel_sync_meta(
                    channel_id,
                    last_synced_at=now_iso,
                    last_deep_synced_at=now_iso if tier in ("manual", "deep_studio", "historical") else None,
                    session_status="active",
                    session_message="Instagram session active.",
                )
                msg = "; ".join(res.warnings) if res.warnings else f"Synced {updated} item(s) via Instagram"
                self.db.finish_sync_run(
                    run_id,
                    status="partial" if res.warnings else "success",
                    videos_updated=updated,
                    snapshots_recorded=snaps,
                    message=msg,
                )
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "success",
                    "videos_updated": updated,
                    "snapshots_recorded": snaps,
                    "message": msg,
                }
            except SessionExpiredError as exc:
                safe_msg = _sanitize_error_message(exc)
                self.db.update_channel_sync_meta(
                    channel_id,
                    session_status="expired",
                    session_message=safe_msg,
                )
                self.db.finish_sync_run(run_id, status="session_expired", message=safe_msg)
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "session_expired",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": safe_msg,
                }
            except Exception as exc:
                safe_msg = _sanitize_error_message(exc)
                logger.warning("Instagram sync failed for %s: %s", channel_id, safe_msg)
                self.db.finish_sync_run(run_id, status="error", message=safe_msg)
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "error",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": f"Instagram sync error: {safe_msg}",
                }

        # Route TikTok channels directly to TikTokStudioProvider
        if platform == "tiktok":
            if tier == "live_pulse":
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "skipped",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": "TikTok Studio sync runs on deep, historical, and manual tiers (skipped on 60s live pulse).",
                }
            if not channel.get("studio_session_path"):
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "skipped",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": "No TikTok Studio session attached.",
                }
            run_id = self.db.create_sync_run(channel_id, tier, "tiktok_session")
            try:
                res = await self.tiktok_provider.fetch_channel_data(channel, tier=tier)
                updated, snaps = self._persist_provider_result(channel_id, res)
                self.db.update_channel_sync_meta(
                    channel_id,
                    last_synced_at=now_iso,
                    last_deep_synced_at=now_iso if tier in ("manual", "deep_studio", "historical") else None,
                    session_status="active",
                    session_message="TikTok Studio session active.",
                )
                msg = "; ".join(res.warnings) if res.warnings else f"Synced {updated} video(s) via TikTok Studio"
                self.db.finish_sync_run(
                    run_id,
                    status="partial" if res.warnings else "success",
                    videos_updated=updated,
                    snapshots_recorded=snaps,
                    message=msg,
                )
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "success",
                    "videos_updated": updated,
                    "snapshots_recorded": snaps,
                    "message": msg,
                }
            except SessionExpiredError as exc:
                safe_msg = _sanitize_error_message(exc)
                self.db.update_channel_sync_meta(
                    channel_id,
                    session_status="expired",
                    session_message=safe_msg,
                )
                self.db.finish_sync_run(run_id, status="session_expired", message=safe_msg)
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "session_expired",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": safe_msg,
                }
            except Exception as exc:
                safe_msg = _sanitize_error_message(exc)
                logger.warning("TikTok Studio sync failed for %s: %s", channel_id, safe_msg)
                self.db.finish_sync_run(run_id, status="error", message=safe_msg)
                return {
                    "channel_id": channel_id,
                    "tier": tier,
                    "status": "error",
                    "videos_updated": 0,
                    "snapshots_recorded": 0,
                    "message": f"TikTok sync error: {safe_msg}",
                }

        settings = self.db.get_settings()
        api_key = settings.get("youtube_api_key", "").strip()
        channel_videos = self._get_channel_videos(channel_id)
        tiers_map = classify_video_ids_by_tier(channel_videos)

        target_ids: list[str] | None = None
        if tier == "live_pulse":
            target_ids = tiers_map["live_pulse"]
        elif tier == "deep_studio":
            target_ids = tiers_map["deep_studio"]
        elif tier == "historical":
            target_ids = tiers_map["historical"]

        total_updated = 0
        total_snapshots = 0
        messages: list[str] = []
        statuses: list[str] = []

        # 1. YouTube Data API v3 (fast, zero-risk live pulse + metadata discovery)
        can_use_api = bool(api_key or use_api_override) and (
            channel.get("api_enabled")
            or (channel.get("youtube_channel_id") or "").startswith("UC")
            or bool(target_ids)
        )
        if can_use_api and tier in ("manual", "live_pulse", "historical"):
            if tier == "live_pulse" and not target_ids and channel_videos:
                # No <=24h videos to poll on live_pulse
                pass
            else:
                run_id = self.db.create_sync_run(channel_id, tier, "youtube_api")
                try:
                    api_provider = use_api_override or YouTubeApiProvider(api_key)
                    res = await api_provider.fetch_channel_data(
                        channel, tier=tier, target_video_ids=target_ids
                    )
                    updated, snaps = self._persist_provider_result(channel_id, res)
                    total_updated += updated
                    total_snapshots += snaps
                    self.db.update_channel_sync_meta(
                        channel_id,
                        last_synced_at=now_iso,
                        session_message=channel.get("session_message"),
                    )
                    msg = "; ".join(res.warnings) if res.warnings else f"Synced {updated} video(s) via API"
                    self.db.finish_sync_run(
                        run_id,
                        status="partial" if res.warnings else "success",
                        videos_updated=updated,
                        snapshots_recorded=snaps,
                        message=msg,
                    )
                    statuses.append("success")
                    messages.append(msg)
                except Exception as exc:
                    safe_msg = _sanitize_error_message(exc)
                    logger.warning("YouTube API sync failed for %s: %s", channel_id, safe_msg)
                    self.db.finish_sync_run(run_id, status="error", message=safe_msg)
                    statuses.append("error")
                    messages.append(f"API error: {safe_msg}")

        # 2. YouTube Studio Session Provider (VVSA, CTR, Impressions, AVD, Realtime)
        has_studio_session = bool(channel.get("studio_session_path"))
        should_run_studio = has_studio_session and (
            tier in ("manual", "deep_studio", "historical")
            or (tier == "live_pulse" and not can_use_api)
        )
        if should_run_studio:
            if tier in ("live_pulse", "deep_studio") and channel_videos and not target_ids:
                # No videos in this age window
                pass
            else:
                run_id = self.db.create_sync_run(channel_id, tier, "studio_session")
                try:
                    res = await self.studio_provider.fetch_channel_data(
                        channel, tier=tier, target_video_ids=target_ids
                    )
                    updated, snaps = self._persist_provider_result(channel_id, res)
                    # Prune recent DB videos that disappeared from Studio lists (verified via get_creator_videos)
                    if res.scheduled_videos_fetched and channel_videos:
                        fetched_ids = {v.video_id for v in res.videos}
                        now_utc = datetime.now(timezone.utc)
                        missing_recent: list[str] = []
                        for cv in channel_videos:
                            vid = cv["video_id"]
                            if vid in fetched_ids:
                                continue
                            pub_dt = parse_iso_dt(cv.get("published_at"))
                            if pub_dt is not None and (now_utc - pub_dt).total_seconds() <= 30 * 86400:
                                missing_recent.append(vid)
                        if missing_recent:
                            deleted_ids = await self.studio_provider.find_deleted_video_ids(
                                channel, missing_recent
                            )
                            if deleted_ids:
                                pruned = self.db.delete_videos(channel_id, deleted_ids)
                                if pruned:
                                    logger.info(
                                        "Pruned %d deleted YouTube video(s) for %s: %s",
                                        pruned,
                                        channel_id,
                                        deleted_ids,
                                    )
                    total_updated += updated
                    total_snapshots += snaps
                    self.db.update_channel_sync_meta(
                        channel_id,
                        last_synced_at=now_iso,
                        last_deep_synced_at=now_iso
                        if tier in ("manual", "deep_studio", "historical")
                        else None,
                        session_status="active",
                        session_message=None,
                    )
                    msg = (
                        "; ".join(res.warnings)
                        if res.warnings
                        else f"Synced {updated} video(s) via Studio session"
                    )
                    self.db.finish_sync_run(
                        run_id,
                        status="partial" if res.warnings else "success",
                        videos_updated=updated,
                        snapshots_recorded=snaps,
                        message=msg,
                    )
                    statuses.append("partial" if res.warnings else "success")
                    messages.append(msg)
                except SessionExpiredError as exc:
                    safe_msg = _sanitize_error_message(exc)
                    logger.warning("Studio session expired for %s: %s", channel_id, safe_msg)
                    self.db.update_channel_sync_meta(
                        channel_id,
                        session_status="expired",
                        session_message=safe_msg,
                    )
                    self.db.finish_sync_run(
                        run_id, status="session_expired", message=safe_msg
                    )
                    statuses.append("session_expired")
                    messages.append(safe_msg)
                except Exception as exc:
                    safe_msg = _sanitize_error_message(exc)
                    logger.warning("Studio session sync failed for %s: %s", channel_id, safe_msg)
                    self.db.update_channel_sync_meta(
                        channel_id,
                        session_status="error",
                        session_message=safe_msg,
                    )
                    self.db.finish_sync_run(run_id, status="error", message=safe_msg)
                    statuses.append("error")
                    messages.append(f"Studio error: {safe_msg}")

        if not statuses:
            # CSV-only channel: no live provider configured
            if tier == "manual":
                run_id = self.db.create_sync_run(channel_id, tier, "csv_only")
                msg = (
                    "Channel uses CSV import only. Connect a Studio session or YouTube Data API v3 key for live syncing."
                )
                self.db.finish_sync_run(run_id, status="partial", message=msg)
                statuses.append("partial")
                messages.append(msg)

        final_status = (
            "session_expired"
            if "session_expired" in statuses
            else ("error" if "error" in statuses and "success" not in statuses else "success")
        )
        return {
            "channel_id": channel_id,
            "tier": tier,
            "status": final_status,
            "videos_updated": total_updated,
            "snapshots_recorded": total_snapshots,
            "message": " | ".join(messages) if messages else "Nothing to sync",
        }

    async def sync_all(
        self,
        *,
        channel_id: str | None = None,
        tier: str = "manual",
    ) -> list[dict[str, Any]]:
        """Run a sync across all channels or a single selected channel."""
        async with self._lock:
            self._is_syncing = True
            try:
                if channel_id and channel_id != "all":
                    ch = self.db.get_channel(channel_id)
                    channels = [ch] if ch else []
                else:
                    channels = self.db.list_channels()

                if len(channels) <= 1:
                    results = [await self.sync_channel(ch, tier=tier) for ch in channels]
                else:
                    sem = asyncio.Semaphore(3)

                    async def _bounded_sync(ch: dict[str, Any]) -> dict[str, Any]:
                        async with sem:
                            return await self.sync_channel(ch, tier=tier)

                    results = list(await asyncio.gather(*[_bounded_sync(ch) for ch in channels]))
                if tier == "historical":
                    try:
                        summary = await asyncio.to_thread(self.db.compact_snapshots)
                        deleted = summary.get("total_snapshots_deleted", 0)
                        if deleted or summary.get("sync_runs_pruned", 0):
                            logger.info(
                                "Compacted snapshots (deduped=%d, hourly=%d, daily=%d, runs=%d).",
                                summary.get("deduped", 0),
                                summary.get("hourly_rolled_up", 0),
                                summary.get("daily_rolled_up", 0),
                                summary.get("sync_runs_pruned", 0),
                            )
                    except Exception as compact_exc:
                        logger.warning("Snapshot compaction skipped: %s", compact_exc)
                try:
                    from backend.analytics import prewarm_overview_cache

                    await asyncio.to_thread(prewarm_overview_cache, self.db)
                except Exception as warm_exc:
                    logger.warning("Overview cache prewarm skipped: %s", warm_exc)
                return results
            finally:
                self._is_syncing = False

    async def refresh_video_deep(self, video_id: str) -> dict[str, Any]:
        """On-demand deep Studio fetch for a single video (VVSA, watch hours, historical curve)."""
        with self.db.connection() as conn:
            row = conn.execute(
                "SELECT channel_id FROM videos WHERE video_id = ?", (video_id,)
            ).fetchone()
        if row is None:
            raise ValueError("Video not found")
        channel = self.db.get_channel(row["channel_id"])
        if channel is None:
            raise ValueError("Channel not found for video.")
        if (channel.get("platform") or "youtube") != "youtube":
            raise ValueError("Deep Studio refresh is only supported for YouTube channels.")
        if not channel.get("studio_session_path"):
            raise ValueError("This channel does not have an active YouTube Studio session.")

        async with self._lock:
            self._is_syncing = True
            try:
                res = await self.studio_provider.fetch_single_video_deep(channel, video_id)
                updated, snaps = self._persist_provider_result(channel["id"], res)
                return {
                    "ok": True,
                    "video_id": video_id,
                    "videos_updated": updated,
                    "snapshots_recorded": snaps,
                    "warnings": res.warnings,
                }
            except SessionExpiredError as exc:
                self.db.update_channel_sync_meta(
                    channel["id"], session_status="expired", session_message=str(exc)
                )
                raise
            finally:
                self._is_syncing = False
