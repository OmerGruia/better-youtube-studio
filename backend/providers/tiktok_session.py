"""TikTok Studio authenticated session provider (Playwright storage_state).

Mirrors StudioSessionProvider for YouTube:
- Local interactive Chrome login saves a Playwright storage_state JSON under
  `./data/sessions/tiktok-<slug>.json`.
- Headless sync navigates TikTok Studio Content & Analytics pages, intercepts
  TikTok's internal JSON responses, and extracts followers, per-video views,
  likes, comments, shares, saves, avg watch time, full-video watched %, and
  scheduled posts.
"""

from __future__ import annotations

import logging
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.providers.base import (
    DataProvider,
    NormalizedChannel,
    NormalizedDailyMetric,
    NormalizedScheduledVideo,
    NormalizedVideo,
    ProviderSyncResult,
    SessionExpiredError,
)
from backend.providers.studio_session import (
    MODERN_CHROME_UA,
    resolve_session_path,
    session_lock,
    write_session_file_atomic,
)

logger = logging.getLogger(__name__)


def _safe_int(val: Any) -> int | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, int):
        return val
    if isinstance(val, float):
        return int(round(val))
    s = str(val).strip().replace(",", "")
    if not s:
        return None
    try:
        return int(float(s))
    except ValueError:
        return None


def _safe_float(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip().replace(",", "").replace("%", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _epoch_to_iso(val: Any) -> str | None:
    sec = _safe_int(val)
    if sec is None or sec <= 0:
        return None
    if sec > 10_000_000_000:
        sec = sec // 1000
    try:
        return datetime.fromtimestamp(sec, tz=timezone.utc).replace(microsecond=0).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def _clean_tiktok_title(desc: str, fallback: str) -> str:
    text = re.sub(r"\s+", " ", (desc or "").strip())
    # Strip trailing hashtag cluster for cleaner display title while keeping core caption
    stripped = re.sub(r"(?:\s+#[A-Za-z0-9_]+)+\s*$", "", text).strip()
    return (stripped or text or fallback)[:140]


def extract_tiktok_metrics_from_payloads(
    payloads: list[dict[str, Any]],
    channel_id: str,
    *,
    fallback_name: str | None = None,
    now_ts: float | None = None,
) -> tuple[
    NormalizedChannel | None,
    list[NormalizedVideo],
    list[NormalizedScheduledVideo],
    list[NormalizedDailyMetric],
]:
    """Pure extractor that walks intercepted TikTok Studio JSON payloads."""
    channel_name: str | None = None
    channel_handle: str | None = None
    channel_avatar: str | None = None
    follower_count: int | None = None
    total_views_agg: int | None = None

    video_map: dict[str, NormalizedVideo] = {}
    scheduled_map: dict[str, NormalizedScheduledVideo] = {}
    daily_map: dict[str, NormalizedDailyMetric] = {}
    now_sec = now_ts if now_ts is not None else datetime.now(timezone.utc).timestamp()

    def _extract_thumb(node: dict[str, Any], v_obj: dict[str, Any]) -> str | None:
        thumb = v_obj.get("cover") or v_obj.get("originCover") or node.get("cover_url")
        if isinstance(thumb, dict):
            url_list = thumb.get("url_list") or []
            thumb = url_list[0] if url_list else None
        elif isinstance(thumb, list):
            thumb = thumb[0] if thumb else None
        return thumb if isinstance(thumb, str) and thumb.startswith("http") else None

    def _merge_video(candidate: NormalizedVideo) -> None:
        existing = video_map.get(candidate.video_id)
        if existing is None:
            video_map[candidate.video_id] = candidate
            return
        if candidate.title and (not existing.title or existing.title == existing.video_id):
            existing.title = candidate.title
        for attr in (
            "description",
            "thumbnail_url",
            "published_at",
            "duration_seconds",
            "views",
            "likes",
            "comments",
            "shares",
            "saves",
            "reach",
            "avd_seconds",
            "avg_pct_viewed",
            "watch_time_hours",
        ):
            val = getattr(candidate, attr)
            cur = getattr(existing, attr)
            if val is not None and (cur is None or (isinstance(val, (int, float)) and val > cur)):
                setattr(existing, attr, val)

    def _walk(node: Any) -> None:
        nonlocal channel_name, channel_handle, channel_avatar, follower_count, total_views_agg

        if isinstance(node, list):
            for item in node:
                _walk(item)
            return
        if not isinstance(node, dict):
            return

        # 1. Profile / Follower info
        uid = node.get("uniqueId") or node.get("unique_id")
        nick = node.get("nickname") or node.get("nick_name")
        if isinstance(uid, str) and uid.strip() and (
            "followerCount" in node or "follower_count" in node or isinstance(nick, str)
        ):
            handle = f"@{uid.strip().lstrip('@')}"
            channel_handle = channel_handle or handle
            if isinstance(nick, str) and nick.strip():
                channel_name = channel_name or nick.strip()
            av = node.get("avatarThumb") or node.get("avatarMedium") or node.get("avatar_url")
            if isinstance(av, str) and av.startswith("http"):
                channel_avatar = channel_avatar or av

        fc = _safe_int(
            node.get("followerCount")
            if node.get("followerCount") is not None
            else node.get("follower_count")
        )
        if fc is None and isinstance(node.get("follower_num"), dict):
            fn = node["follower_num"]
            if fn.get("status") == 0:
                fc = _safe_int(fn.get("value"))
        if fc is not None and fc >= 0 and (follower_count is None or fc > follower_count):
            follower_count = fc

        # 2. Scheduled posts (TikTok Studio item_list uses status=140 and/or future schedule_time)
        sched_ts_raw = (
            node.get("schedule_time")
            or node.get("scheduleTime")
            or node.get("scheduled_time")
            or node.get("scheduledTime")
        )
        raw_id = node.get("item_id") or node.get("aweme_id") or node.get("id") or node.get("video_id")
        sched_sec = _safe_int(sched_ts_raw) if sched_ts_raw is not None else None
        if sched_sec is not None and sched_sec > 10_000_000_000:
            sched_sec = sched_sec // 1000
        status_code = _safe_int(node.get("status"))
        is_scheduled_item = (
            raw_id is not None
            and sched_sec is not None
            and (status_code == 140 or sched_sec > now_sec + 60.0)
        )
        if is_scheduled_item and sched_sec is not None:
            sched_iso = _epoch_to_iso(sched_sec)
            if sched_iso:
                raw_id_str = str(raw_id).strip()
                vid_key = raw_id_str if raw_id_str.startswith("tt_") else f"tt_{raw_id_str}"
                desc = str(node.get("desc") or node.get("title") or node.get("caption") or "")
                v_obj = node.get("video") if isinstance(node.get("video"), dict) else {}
                dur = _safe_int(v_obj.get("duration") or node.get("duration"))
                if dur is not None and dur > 1000:
                    dur = int(round(dur / 1000.0))
                thumb = _extract_thumb(node, v_obj)
                scheduled_map[vid_key] = NormalizedScheduledVideo(
                    video_id=vid_key,
                    channel_id=channel_id,
                    title=_clean_tiktok_title(desc, vid_key),
                    scheduled_for=sched_iso,
                    thumbnail_url=thumb,
                    duration_seconds=dur,
                    content_type="short",
                )

        # 3. Published TikTok video item (exclude future scheduled posts)
        stats = (
            node.get("stats")
            or node.get("statistics")
            or node.get("metrics")
            or (
                node
                if any(
                    k in node
                    for k in ("playCount", "play_count", "video_views", "like_count", "digg_count")
                )
                else None
            )
        )
        if (
            not is_scheduled_item
            and raw_id is not None
            and isinstance(stats, dict)
            and any(
                k in stats
                for k in ("playCount", "play_count", "video_views", "diggCount", "digg_count", "like_count")
            )
        ):
            raw_id_str = str(raw_id).strip()
            if raw_id_str and len(raw_id_str) >= 6:
                vid_key = raw_id_str if raw_id_str.startswith("tt_") else f"tt_{raw_id_str}"
                desc = str(node.get("desc") or node.get("title") or node.get("caption") or "")
                v_obj = node.get("video") if isinstance(node.get("video"), dict) else {}
                dur = _safe_int(v_obj.get("duration") or node.get("duration"))
                if dur is not None and dur > 1000:
                    dur = int(round(dur / 1000.0))
                thumb = _extract_thumb(node, v_obj)
                pub_iso = _epoch_to_iso(
                    node.get("post_time")
                    or node.get("createTime")
                    or node.get("create_time")
                    or node.get("published_at")
                )
                views = _safe_int(
                    stats.get("playCount")
                    if stats.get("playCount") is not None
                    else stats.get("play_count", stats.get("video_views"))
                )
                likes = _safe_int(
                    stats.get("diggCount")
                    if stats.get("diggCount") is not None
                    else (
                        stats.get("digg_count")
                        if stats.get("digg_count") is not None
                        else stats.get("like_count", stats.get("likes"))
                    )
                )
                comments = _safe_int(
                    stats.get("commentCount")
                    if stats.get("commentCount") is not None
                    else stats.get("comment_count", stats.get("comments"))
                )
                shares = _safe_int(
                    stats.get("shareCount")
                    if stats.get("shareCount") is not None
                    else stats.get("share_count", stats.get("shares"))
                )
                saves = _safe_int(
                    stats.get("collectCount")
                    if stats.get("collectCount") is not None
                    else (
                        stats.get("collect_count")
                        if stats.get("collect_count") is not None
                        else stats.get("favorite_count", stats.get("favorites"))
                    )
                )
                reach = _safe_int(stats.get("reach") or stats.get("reached_audience"))
                avd = _safe_float(
                    stats.get("average_watch_time")
                    or stats.get("avg_watch_time")
                    or node.get("average_watch_time")
                )
                full_rate = _safe_float(
                    stats.get("full_video_watched_rate")
                    or stats.get("watched_full_video_rate")
                    or node.get("full_video_watched_rate")
                )
                if full_rate is not None and 0.0 <= full_rate <= 1.0:
                    full_rate = round(full_rate * 100.0, 2)
                elif full_rate is not None:
                    full_rate = round(full_rate, 2)
                elif avd is not None and dur and dur > 0:
                    full_rate = round((avd / dur) * 100.0, 2)

                wt_hours: float | None = None
                if views is not None and avd is not None:
                    wt_hours = round((views * avd) / 3600.0, 2)

                _merge_video(
                    NormalizedVideo(
                        video_id=vid_key,
                        channel_id=channel_id,
                        platform="tiktok",
                        title=_clean_tiktok_title(desc, vid_key),
                        description=desc or None,
                        thumbnail_url=thumb if isinstance(thumb, str) else None,
                        published_at=pub_iso,
                        duration_seconds=dur,
                        content_type="short",
                        views=views,
                        likes=likes,
                        comments=comments,
                        shares=shares,
                        saves=saves,
                        reach=reach,
                        watch_time_hours=wt_hours,
                        avd_seconds=avd,
                        avg_pct_viewed=full_rate,
                    )
                )

        # 4. Daily analytics trend points (e.g., {"date": "2026-11-26", "video_views": 1200})
        date_str = node.get("date") or node.get("day")
        if isinstance(date_str, str) and re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            d_views = _safe_int(
                node.get("video_views")
                if node.get("video_views") is not None
                else node.get("views", node.get("play_count"))
            )
            d_subs = _safe_int(
                node.get("net_followers")
                if node.get("net_followers") is not None
                else node.get("follower_delta")
            )
            if d_views is not None or d_subs is not None:
                cur = daily_map.get(date_str)
                if cur is None:
                    daily_map[date_str] = NormalizedDailyMetric(
                        channel_id=channel_id,
                        date=date_str,
                        views=d_views or 0,
                        subs_gained=d_subs or 0,
                    )
                else:
                    if d_views is not None and d_views > cur.views:
                        cur.views = d_views
                    if d_subs is not None and d_subs != 0:
                        cur.subs_gained = d_subs

        for val in node.values():
            if isinstance(val, (dict, list)):
                _walk(val)

    for payload in payloads:
        _walk(payload)

    channel_obj: NormalizedChannel | None = None
    if channel_name or channel_handle or follower_count is not None:
        channel_obj = NormalizedChannel(
            channel_id=channel_id,
            name=channel_name or fallback_name or channel_handle or channel_id,
            platform="tiktok",
            handle=channel_handle,
            avatar_url=channel_avatar,
            subscriber_count=follower_count,
            total_views=total_views_agg,
        )

    return (
        channel_obj,
        list(video_map.values()),
        list(scheduled_map.values()),
        sorted(daily_map.values(), key=lambda d: d.date),
    )


class TikTokStudioProvider(DataProvider):
    """Playwright-based read-only sync provider for TikTok Studio."""

    name = "tiktok_session"
    read_only = True

    def __init__(self, *, data_dir: Path, timeout_ms: int = 45_000) -> None:
        self.data_dir = data_dir
        self.timeout_ms = timeout_ms

    async def fetch_channel_data(
        self,
        channel: dict[str, Any],
        *,
        tier: str = "manual",
        target_video_ids: list[str] | None = None,
    ) -> ProviderSyncResult:
        session_path_raw = channel.get("studio_session_path")
        if not session_path_raw:
            raise SessionExpiredError(
                "No TikTok Studio session file configured for this account."
            )
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(
                f"TikTok Studio session file missing: {session_path.name}. Run tiktok-login CLI or import cookies."
            )

        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError(
                "Playwright is not installed. Run `pip install playwright && playwright install chromium`."
            ) from exc

        captured_payloads: list[dict[str, Any]] = []
        content_api_captured = False
        warnings: list[str] = []

        async with session_lock(session_path):
            async with async_playwright() as p:
                browser = await p.chromium.launch(
                    headless=True,
                    args=[
                        "--disable-blink-features=AutomationControlled",
                        "--no-sandbox",
                        "--disable-dev-shm-usage",
                    ],
                )
                context = await browser.new_context(
                    storage_state=str(session_path),
                    viewport={"width": 1440, "height": 900},
                    user_agent=MODERN_CHROME_UA,
                )
                await context.route(
                    "**/*",
                    lambda route: route.abort()
                    if route.request.resource_type in ("image", "media", "font")
                    else route.continue_(),
                )
                page = await context.new_page()

                async def _handle_response(response: Any) -> None:
                    nonlocal content_api_captured
                    url = response.url
                    if "tiktok.com" not in url:
                        return
                    if not any(
                        marker in url
                        for marker in (
                            "/tiktok/creator/manage/item_list",
                            "/aweme/v2/data/insight",
                            "/tiktok/v1/analytics/",
                            "/api/post/item_list",
                            "/api/creator/item_list",
                            "/tiktok/web/project/",
                            "/aweme/v1/",
                            "/api/creator/",
                            "/tiktokstudio/api/",
                            "/api/user/detail",
                            "/api/analytics",
                        )
                    ):
                        return
                    try:
                        if response.status == 200:
                            data = await response.json()
                            if isinstance(data, dict):
                                captured_payloads.append(data)
                                if any(
                                    m in url
                                    for m in (
                                        "/tiktok/creator/manage/item_list",
                                        "/api/post/item_list",
                                        "/api/creator/item_list",
                                    )
                                ):
                                    content_api_captured = True
                    except Exception:
                        pass

                page.on("response", _handle_response)

                try:
                    await page.goto(
                        "https://www.tiktok.com/tiktokstudio/content",
                        wait_until="domcontentloaded",
                        timeout=self.timeout_ms,
                    )
                    await page.wait_for_timeout(4500)

                    if "/login" in page.url.lower():
                        raise SessionExpiredError(
                            "TikTok Studio session expired (redirected to login). Re-run `python -m backend.cli tiktok-login`."
                        )

                    if tier in ("manual", "deep_studio", "historical"):
                        for sub_url in (
                            "https://www.tiktok.com/tiktokstudio/analytics",
                            "https://www.tiktok.com/tiktokstudio/analytics/content",
                        ):
                            try:
                                await page.goto(
                                    sub_url,
                                    wait_until="domcontentloaded",
                                    timeout=self.timeout_ms,
                                )
                                await page.wait_for_timeout(4000)
                            except Exception as nav_exc:
                                warnings.append(f"Partial TikTok Studio navigation warning: {nav_exc}")

                    try:
                        if "/login" not in page.url.lower():
                            rotated_state = await context.storage_state()
                            write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                finally:
                    await context.close()
                    await browser.close()

        resolved_channel, videos, scheduled_videos, daily_metrics = (
            extract_tiktok_metrics_from_payloads(
                captured_payloads,
                channel["id"],
                fallback_name=channel.get("name"),
            )
        )
        if not videos:
            warnings.append(
                "TikTok Studio session authenticated, but no published videos were returned on this pull."
            )

        return ProviderSyncResult(
            provider=self.name,
            channel=resolved_channel,
            videos=videos,
            scheduled_videos=scheduled_videos,
            scheduled_videos_fetched=content_api_captured,
            daily_metrics=daily_metrics,
            warnings=warnings,
        )

    async def fetch_comments(
        self,
        channel: dict[str, Any],
        *,
        video_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch comments from TikTok Studio Comments page."""
        session_path_raw = channel.get("studio_session_path")
        if not session_path_raw:
            raise SessionExpiredError(
                "No TikTok Studio session file configured for this account."
            )
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(
                f"TikTok Studio session file missing: {session_path.name}. Run tiktok-login CLI or import cookies."
            )

        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError(
                "Playwright is not installed. Run `pip install playwright && playwright install chromium`."
            ) from exc

        captured_payloads: list[dict[str, Any]] = []

        async with session_lock(session_path):
            async with async_playwright() as p:
                browser = await p.chromium.launch(
                    headless=True,
                    args=[
                        "--disable-blink-features=AutomationControlled",
                        "--no-sandbox",
                        "--disable-dev-shm-usage",
                    ],
                )
                context = await browser.new_context(
                    storage_state=str(session_path),
                    viewport={"width": 1440, "height": 900},
                    user_agent=MODERN_CHROME_UA,
                )
                await context.route(
                    "**/*",
                    lambda route: route.abort()
                    if route.request.resource_type in ("image", "media", "font")
                    else route.continue_(),
                )
                page = await context.new_page()

                async def _handle_response(response: Any) -> None:
                    url = response.url
                    url_low = url.lower()
                    if "tiktok.com" not in url_low or not any(
                        marker in url_low
                        for marker in ("/comment/", "comment_list", "comment/list")
                    ):
                        return
                    try:
                        if response.status == 200:
                            data = await response.json()
                            if isinstance(data, dict):
                                captured_payloads.append(data)
                    except Exception:
                        pass

                page.on("response", _handle_response)

                try:
                    await page.goto(
                        "https://www.tiktok.com/tiktokstudio/comment",
                        wait_until="domcontentloaded",
                        timeout=self.timeout_ms,
                    )
                    await page.wait_for_timeout(4500)

                    if "/login" in page.url.lower():
                        raise SessionExpiredError(
                            "TikTok Studio session expired (redirected to login). Re-run `python -m backend.cli tiktok-login`."
                        )

                    try:
                        if "/login" not in page.url.lower():
                            rotated_state = await context.storage_state()
                            write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                finally:
                    await context.close()
                    await browser.close()

        extracted = extract_tiktok_comments_from_payloads(captured_payloads, channel["id"])
        if video_id:
            return [c for c in extracted if c.get("video_id") == video_id]
        return extracted


def extract_tiktok_comments_from_payloads(
    payloads: list[dict[str, Any]],
    channel_id: str,
    *,
    now_ts: float | None = None,
) -> list[dict[str, Any]]:
    """Pure extractor walking TikTok Studio comment list JSON payloads."""
    comments_by_id: dict[str, dict[str, Any]] = {}
    ref_sec = now_ts if now_ts is not None else datetime.now(timezone.utc).timestamp()

    def _rel_time(val: Any) -> str | None:
        if isinstance(val, str) and not val.isdigit():
            return val.strip() or None
        sec = _safe_int(val)
        if sec is None or sec <= 0:
            return None
        if sec > 10_000_000_000:
            sec = sec // 1000
        diff = max(0.0, ref_sec - sec)
        if diff < 60:
            return "just now"
        if diff < 3600:
            m = int(diff // 60)
            return f"{m} minute{'s' if m != 1 else ''} ago"
        if diff < 86400:
            h = int(diff // 3600)
            return f"{h} hour{'s' if h != 1 else ''} ago"
        if diff < 7 * 86400:
            d = int(diff // 86400)
            return f"{d} day{'s' if d != 1 else ''} ago"
        if diff < 30 * 86400:
            w = int(diff // (7 * 86400))
            return f"{w} week{'s' if w != 1 else ''} ago"
        try:
            return datetime.fromtimestamp(sec, tz=timezone.utc).strftime("%Y-%m-%d")
        except (OverflowError, OSError, ValueError):
            return None

    def _add_comment(node: dict[str, Any]) -> None:
        raw_cid = node.get("cid") or node.get("comment_id")
        text = node.get("text")
        if not raw_cid or not isinstance(text, str) or not text.strip():
            return
        cid_str = str(raw_cid).strip()
        cid = cid_str if cid_str.startswith("ttc_") else f"ttc_{cid_str}"

        raw_aweme = node.get("aweme_id") or node.get("item_id")
        vid: str | None = None
        if raw_aweme:
            aws = str(raw_aweme).strip()
            vid = aws if aws.startswith("tt_") else f"tt_{aws}"

        user = node.get("user") if isinstance(node.get("user"), dict) else {}
        uid = str(user.get("unique_id") or user.get("uniqueId") or "").strip().lstrip("@")
        nick = str(user.get("nickname") or user.get("nick_name") or "").strip()
        author_name = f"@{uid}" if uid else (nick or "TikTok user")

        avatar_raw = user.get("avatar_thumb") or user.get("avatarThumb") or user.get("avatar_url")
        avatar_url: str | None = None
        if isinstance(avatar_raw, dict):
            ulist = avatar_raw.get("url_list") or []
            if ulist and isinstance(ulist[0], str) and ulist[0].startswith("http"):
                avatar_url = ulist[0]
        elif isinstance(avatar_raw, str) and avatar_raw.startswith("http"):
            avatar_url = avatar_raw

        like_count = _safe_int(
            node.get("digg_count")
            if node.get("digg_count") is not None
            else node.get("like_count")
        )
        is_hearted = bool(node.get("is_author_digged") or node.get("is_liked"))
        pub_text = _rel_time(node.get("create_time") or node.get("createTime"))

        comments_by_id[cid] = {
            "comment_id": cid,
            "channel_id": channel_id,
            "platform": "tiktok",
            "video_id": vid,
            "author_name": author_name,
            "author_avatar_url": avatar_url,
            "text": text.strip(),
            "published_text": pub_text,
            "like_count": like_count or 0,
            "is_hearted": is_hearted,
            "author_is_owner": False,
        }

    def _walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                _walk(item)
            return
        if not isinstance(node, dict):
            return
        for list_key in ("comments", "comment_list"):
            clist = node.get(list_key)
            if isinstance(clist, list):
                for c in clist:
                    if isinstance(c, dict):
                        _add_comment(c)
        for k, val in node.items():
            if k in ("comments", "comment_list"):
                continue
            if isinstance(val, (dict, list)):
                _walk(val)

    for payload in payloads:
        _walk(payload)

    return list(comments_by_id.values())


def interactive_tiktok_login(
    account_slug: str, sessions_dir: Path
) -> tuple[Path, str | None]:
    """Open real Chrome for the user to sign into TikTok Studio and save storage_state."""
    from playwright.sync_api import sync_playwright

    sessions_dir.mkdir(parents=True, exist_ok=True)
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", account_slug.strip().lower()).strip("-") or "tiktok"
    if not safe_slug.startswith("tiktok-"):
        safe_slug = f"tiktok-{safe_slug}"
    out_path = sessions_dir / f"{safe_slug}.json"
    detected_handle: str | None = None

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch(
                headless=False,
                channel="chrome",
                args=["--disable-blink-features=AutomationControlled"],
            )
        except Exception:
            browser = p.chromium.launch(
                headless=False,
                args=["--disable-blink-features=AutomationControlled"],
            )
        context = browser.new_context(
            viewport={"width": 1360, "height": 900},
            user_agent=MODERN_CHROME_UA,
        )
        page = context.new_page()
        page.goto("https://www.tiktok.com/tiktokstudio", wait_until="domcontentloaded")
        print(
            "\n>>> Sign into TikTok Studio in the opened browser window.\n"
            ">>> Once your TikTok Studio dashboard is visible, press ENTER here to save the session...\n",
            flush=True,
        )
        input()

        try:
            text = page.inner_text("body")
            m = re.search(r"@([A-Za-z0-9_.]{2,30})", text)
            if m:
                detected_handle = f"@{m.group(1)}"
        except Exception:
            pass

        state = context.storage_state()
        write_session_file_atomic(out_path, state)
        browser.close()

    return out_path, detected_handle
