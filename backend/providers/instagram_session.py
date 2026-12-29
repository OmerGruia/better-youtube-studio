"""Instagram authenticated session provider (Playwright storage_state).

Strictly read-only provider mirroring TikTokStudioProvider & StudioSessionProvider:
- Local interactive Chrome login saves a Playwright storage_state JSON under
  `./data/sessions/instagram-<slug>.json`.
- Headless sync navigates Instagram profile / Reels / (best-effort) Professional
  Dashboard & Scheduled Content pages, intercepts Instagram's JSON responses,
  and extracts followers, Reels/videos AND photo/carousel posts, insights
  (views/plays, likes, comments, shares, saves, reach, impressions, avg watch
  time / retention), scheduled posts, and daily metrics.
- `fetch_comments` visits individual post/reel URLs and extracts comments from
  intercepted `/api/v1/media/.../comments/` and GraphQL payloads.
"""

from __future__ import annotations

import json
import logging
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


def _format_relative_age(val: Any, now_sec: float | None = None) -> str | None:
    if isinstance(val, str) and not val.isdigit():
        return val.strip() or None
    sec = _safe_int(val)
    if sec is None or sec <= 0:
        return None
    if sec > 10_000_000_000:
        sec = sec // 1000
    ref = now_sec if now_sec is not None else datetime.now(timezone.utc).timestamp()
    diff = max(0.0, ref - sec)
    if diff < 60:
        return "just now"
    if diff < 3600:
        mins = int(diff // 60)
        return f"{mins} minute{'s' if mins != 1 else ''} ago"
    if diff < 86400:
        hrs = int(diff // 3600)
        return f"{hrs} hour{'s' if hrs != 1 else ''} ago"
    if diff < 7 * 86400:
        days = int(diff // 86400)
        return f"{days} day{'s' if days != 1 else ''} ago"
    if diff < 30 * 86400:
        weeks = int(diff // (7 * 86400))
        return f"{weeks} week{'s' if weeks != 1 else ''} ago"
    try:
        return datetime.fromtimestamp(sec, tz=timezone.utc).strftime("%Y-%m-%d")
    except (OverflowError, OSError, ValueError):
        return None


def _clean_instagram_title(caption: str, fallback: str) -> str:
    text = re.sub(r"\s+", " ", (caption or "").strip())
    stripped = re.sub(r"(?:\s+#[A-Za-z0-9_.]+)+\s*$", "", text).strip()
    return (stripped or text or fallback)[:140]


def _extract_caption(node: dict[str, Any]) -> str:
    cap = node.get("caption")
    if isinstance(cap, dict) and isinstance(cap.get("text"), str):
        return cap["text"]
    if isinstance(cap, str):
        return cap
    edge_cap = node.get("edge_media_to_caption")
    if isinstance(edge_cap, dict):
        edges = edge_cap.get("edges")
        if isinstance(edges, list) and edges:
            first_node = edges[0].get("node") if isinstance(edges[0], dict) else None
            if isinstance(first_node, dict) and isinstance(first_node.get("text"), str):
                return first_node["text"]
    title = node.get("title")
    if isinstance(title, str):
        return title
    return ""


def _extract_thumbnail(node: dict[str, Any]) -> str | None:
    iv2 = node.get("image_versions2")
    if isinstance(iv2, dict):
        cands = iv2.get("candidates")
        if isinstance(cands, list) and cands and isinstance(cands[0], dict):
            url = cands[0].get("url")
            if isinstance(url, str) and url.startswith("http"):
                return url
    for key in ("display_url", "thumbnail_src", "thumbnail_url", "cover_url"):
        val = node.get(key)
        if isinstance(val, str) and val.startswith("http"):
            return val
    carousel = node.get("carousel_media")
    if isinstance(carousel, list) and carousel and isinstance(carousel[0], dict):
        return _extract_thumbnail(carousel[0])
    return None


def _extract_insights_dict(node: dict[str, Any]) -> dict[str, float]:
    """Flatten Instagram insights arrays/dicts into a lowercase metric map."""
    metrics: dict[str, float] = {}
    raw_insights = node.get("insights") or node.get("media_insights") or node.get("insight")
    if isinstance(raw_insights, dict):
        for k, v in raw_insights.items():
            if k == "data" and isinstance(v, list):
                for entry in v:
                    if not isinstance(entry, dict):
                        continue
                    name = str(entry.get("name") or "").strip().lower()
                    if not name:
                        continue
                    vals = entry.get("values")
                    raw_val = None
                    if isinstance(vals, list) and vals and isinstance(vals[0], dict):
                        raw_val = vals[0].get("value")
                    elif entry.get("value") is not None:
                        raw_val = entry.get("value")
                    num = _safe_float(raw_val)
                    if num is not None:
                        metrics[name] = num
            else:
                num = _safe_float(v)
                if num is not None:
                    metrics[str(k).strip().lower()] = num
    elif isinstance(raw_insights, list):
        for entry in raw_insights:
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("name") or entry.get("metric") or "").strip().lower()
            raw_val = entry.get("value")
            if raw_val is None and isinstance(entry.get("values"), list) and entry["values"]:
                first = entry["values"][0]
                raw_val = first.get("value") if isinstance(first, dict) else first
            num = _safe_float(raw_val)
            if name and num is not None:
                metrics[name] = num
    return metrics


def _detect_content_type(node: dict[str, Any]) -> str:
    product_type = str(node.get("product_type") or "").strip().lower()
    typename = str(node.get("__typename") or "")
    media_type = _safe_int(node.get("media_type"))
    if (
        product_type == "clips"
        or media_type == 2
        or node.get("is_video") is True
        or node.get("clips_metadata") is not None
        or typename == "GraphVideo"
    ):
        return "short"
    return "post"


MEDIA_TYPENAMES = {
    "GraphImage",
    "GraphVideo",
    "GraphSidecar",
    "XDTMediaDict",
    "XDTClipMediaDict",
    "XDTShortcodeMedia",
}


def _is_media_node(node: dict[str, Any]) -> bool:
    has_code_or_pk = bool(node.get("code") or node.get("shortcode") or node.get("pk"))
    if not has_code_or_pk:
        return False
    typename = str(node.get("__typename") or "")
    if typename and (
        "User" in typename
        or "Comment" in typename
        or "Profile" in typename
        or "Location" in typename
    ):
        return False
    # Exclude pure profile/user objects even if they have pk/id
    if any(
        k in node
        for k in ("follower_count", "edge_followed_by", "edge_owner_to_timeline_media", "biography")
    ):
        return False
    # Exclude pure comment objects
    if node.get("text") and not any(
        k in node
        for k in ("media_type", "product_type", "image_versions2", "display_url", "taken_at", "taken_at_timestamp")
    ):
        return False
    if typename in MEDIA_TYPENAMES:
        return True
    return any(
        k in node
        for k in (
            "media_type",
            "product_type",
            "image_versions2",
            "display_url",
            "thumbnail_src",
            "play_count",
            "ig_play_count",
            "like_count",
            "edge_liked_by",
            "edge_media_preview_like",
            "edge_media_to_caption",
            "clips_metadata",
            "carousel_media",
        )
    )


def extract_instagram_metrics_from_payloads(
    payloads: list[dict[str, Any]],
    channel_id: str,
    *,
    fallback_name: str | None = None,
    target_username: str | None = None,
    now_ts: float | None = None,
) -> tuple[
    NormalizedChannel | None,
    list[NormalizedVideo],
    list[NormalizedScheduledVideo],
    list[NormalizedDailyMetric],
]:
    """Pure extractor walking intercepted Instagram REST v1 & GraphQL JSON payloads."""
    channel_name: str | None = None
    channel_handle: str | None = None
    channel_avatar: str | None = None
    follower_count: int | None = None
    target_norm = (
        target_username.strip().lstrip("@").lower()
        if target_username and target_username.strip()
        else None
    )

    video_map: dict[str, NormalizedVideo] = {}
    scheduled_map: dict[str, NormalizedScheduledVideo] = {}
    daily_map: dict[str, NormalizedDailyMetric] = {}
    now_sec = now_ts if now_ts is not None else datetime.now(timezone.utc).timestamp()

    def _merge_video(candidate: NormalizedVideo) -> None:
        existing = video_map.get(candidate.video_id)
        if existing is None:
            video_map[candidate.video_id] = candidate
            return
        if candidate.title and (
            not existing.title
            or existing.title == existing.video_id
            or existing.title.startswith(("Reel ", "Post "))
        ):
            existing.title = candidate.title
        # Prefer "short" if any payload marks the media as a reel/video
        if candidate.content_type == "short" and existing.content_type == "post":
            existing.content_type = "short"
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
            "impressions",
            "avd_seconds",
            "avg_pct_viewed",
            "watch_time_hours",
        ):
            val = getattr(candidate, attr)
            cur = getattr(existing, attr)
            if val is not None and (cur is None or (isinstance(val, (int, float)) and val > cur)):
                setattr(existing, attr, val)

    def _maybe_extract_profile(node: dict[str, Any]) -> None:
        nonlocal channel_name, channel_handle, channel_avatar, follower_count
        username = node.get("username")
        followed_by = node.get("edge_followed_by")
        fc = _safe_int(
            node.get("follower_count")
            if node.get("follower_count") is not None
            else (followed_by.get("count") if isinstance(followed_by, dict) else None)
        )
        uname = str(username).strip().lstrip("@") if isinstance(username, str) else ""
        if target_norm and uname and uname.lower() != target_norm:
            return
        if target_norm and not uname:
            return
        has_profile_signal = (
            fc is not None
            or "edge_owner_to_timeline_media" in node
            or "biography" in node
            or "media_count" in node
            or "profile_pic_url_hd" in node
        )
        looks_like_profile = bool(uname) and has_profile_signal
        if looks_like_profile:
            channel_handle = channel_handle or f"@{uname}"
            full_name = node.get("full_name")
            if isinstance(full_name, str) and full_name.strip():
                channel_name = channel_name or full_name.strip()
            av = node.get("profile_pic_url_hd") or node.get("profile_pic_url")
            if isinstance(av, str) and av.startswith("http"):
                channel_avatar = channel_avatar or av
        if fc is not None and fc >= 0 and (follower_count is None or fc > follower_count):
            follower_count = fc

    def _matches_target_owner(node: dict[str, Any]) -> bool:
        if not target_norm:
            return True
        owner_usernames: set[str] = set()
        for key in ("user", "owner"):
            u = node.get(key)
            if isinstance(u, dict) and isinstance(u.get("username"), str) and u["username"].strip():
                owner_usernames.add(u["username"].strip().lstrip("@").lower())
        coauthors = node.get("coauthor_producers")
        if isinstance(coauthors, list):
            for ca in coauthors:
                if isinstance(ca, dict) and isinstance(ca.get("username"), str) and ca["username"].strip():
                    owner_usernames.add(ca["username"].strip().lstrip("@").lower())
        if not owner_usernames:
            return True
        return target_norm in owner_usernames

    def _process_media(node: dict[str, Any]) -> None:
        if not _matches_target_owner(node):
            return
        code = node.get("code") or node.get("shortcode")
        pk = node.get("pk") or node.get("id")
        code_str = str(code).strip() if code else ""
        pk_str = str(pk).strip() if pk else ""
        raw_id = code_str or pk_str
        if not raw_id:
            return

        caption = _extract_caption(node)
        thumb = _extract_thumbnail(node)
        content_type = _detect_content_type(node)
        dur_raw = _safe_float(node.get("video_duration") or node.get("duration"))
        dur = int(round(dur_raw)) if dur_raw is not None and dur_raw > 0 else None

        # Scheduled post check
        sched_ts_raw = (
            node.get("scheduled_publish_time")
            or node.get("scheduled_time")
            or node.get("publish_time")
        )
        sched_sec = _safe_int(sched_ts_raw) if sched_ts_raw is not None else None
        if sched_sec is not None and sched_sec > 10_000_000_000:
            sched_sec = sched_sec // 1000
        if sched_sec is not None and sched_sec > now_sec + 60.0:
            sched_iso = _epoch_to_iso(sched_sec)
            if sched_iso:
                sched_vid = raw_id if raw_id.startswith("ig_sched_") else f"ig_sched_{raw_id}"
                fallback = f"{'Reel' if content_type == 'short' else 'Post'} {raw_id}"
                scheduled_map[sched_vid] = NormalizedScheduledVideo(
                    video_id=sched_vid,
                    channel_id=channel_id,
                    title=_clean_instagram_title(caption, fallback),
                    scheduled_for=sched_iso,
                    thumbnail_url=thumb,
                    duration_seconds=dur,
                    content_type=content_type,  # type: ignore[arg-type]
                )
            return

        vid_key = f"ig_{code_str}" if code_str else f"ig_{pk_str}"
        fallback = f"{'Reel' if content_type == 'short' else 'Post'} {code_str or pk_str}"
        pub_iso = _epoch_to_iso(
            node.get("taken_at") or node.get("taken_at_timestamp") or node.get("published_at")
        )
        insights = _extract_insights_dict(node)

        views = _safe_int(
            node.get("play_count")
            if node.get("play_count") is not None
            else node.get("ig_play_count")
            if node.get("ig_play_count") is not None
            else node.get("fb_play_count")
            if node.get("fb_play_count") is not None
            else node.get("view_count")
            if node.get("view_count") is not None
            else node.get("video_view_count")
            if node.get("video_view_count") is not None
            else insights.get("views")
            if insights.get("views") is not None
            else insights.get("plays")
            if insights.get("plays") is not None
            else insights.get("impressions")
            if insights.get("impressions") is not None
            else insights.get("reach")
        )

        edge_liked = node.get("edge_liked_by")
        edge_preview_like = node.get("edge_media_preview_like")
        likes = _safe_int(
            node.get("like_count")
            if node.get("like_count") is not None
            else (
                edge_liked.get("count")
                if isinstance(edge_liked, dict)
                else (
                    edge_preview_like.get("count")
                    if isinstance(edge_preview_like, dict)
                    else insights.get("likes")
                )
            )
        )

        edge_comment = node.get("edge_media_to_comment")
        comments = _safe_int(
            node.get("comment_count")
            if node.get("comment_count") is not None
            else (
                edge_comment.get("count")
                if isinstance(edge_comment, dict)
                else insights.get("comments")
            )
        )

        shares = _safe_int(
            node.get("reshare_count")
            if node.get("reshare_count") is not None
            else (
                node.get("share_count")
                if node.get("share_count") is not None
                else insights.get("shares")
            )
        )
        saves = _safe_int(
            node.get("save_count")
            if node.get("save_count") is not None
            else (
                node.get("saved_count")
                if node.get("saved_count") is not None
                else insights.get("saved")
            )
        )
        reach = _safe_int(
            node.get("reach")
            if node.get("reach") is not None
            else (
                insights.get("reach")
                if insights.get("reach") is not None
                else insights.get("accounts_reached")
            )
        )
        impressions = _safe_int(
            node.get("impressions")
            if node.get("impressions") is not None
            else insights.get("impressions")
        )

        ig_reels_avd_ms = _safe_float(insights.get("ig_reels_avg_watch_time"))
        if ig_reels_avd_ms is not None:
            avd = round(ig_reels_avd_ms / 1000.0, 2)
        else:
            avd = _safe_float(
                insights.get("average_watch_time")
                if insights.get("average_watch_time") is not None
                else node.get("average_watch_time")
            )
            if avd is not None and avd > 1000.0:
                avd = round(avd / 1000.0, 2)
            elif avd is not None:
                avd = round(avd, 2)

        avg_pct = _safe_float(node.get("avg_pct_viewed") or insights.get("avg_pct_viewed"))
        if avg_pct is None and avd is not None and dur and dur > 0:
            avg_pct = round((avd / dur) * 100.0, 2)
        elif avg_pct is not None:
            avg_pct = round(avg_pct, 2)

        wt_hours: float | None = None
        if views is not None and avd is not None and avd > 0:
            wt_hours = round((views * avd) / 3600.0, 2)

        _merge_video(
            NormalizedVideo(
                video_id=vid_key,
                channel_id=channel_id,
                platform="instagram",
                title=_clean_instagram_title(caption, fallback),
                description=caption or None,
                thumbnail_url=thumb,
                published_at=pub_iso,
                duration_seconds=dur,
                content_type=content_type,  # type: ignore[arg-type]
                views=views,
                likes=likes,
                comments=comments,
                shares=shares,
                saves=saves,
                reach=reach,
                impressions=impressions,
                watch_time_hours=wt_hours,
                avd_seconds=avd,
                avg_pct_viewed=avg_pct,
            )
        )

    def _walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                _walk(item)
            return
        if not isinstance(node, dict):
            return

        _maybe_extract_profile(node)

        # Check scheduled wrapper BEFORE unwrapping node["media"] so unreleased posts
        # aren't duplicated as published items in video_map.
        sched_ts_raw = (
            node.get("scheduled_publish_time")
            or node.get("scheduled_time")
            or node.get("publish_time")
        )
        if sched_ts_raw is not None and not _is_media_node(node):
            sched_sec = _safe_int(sched_ts_raw)
            if sched_sec is not None and sched_sec > 10_000_000_000:
                sched_sec = sched_sec // 1000
            inner_media = node.get("media") if isinstance(node.get("media"), dict) else {}
            raw_id = (
                node.get("id")
                or node.get("pk")
                or node.get("media_id")
                or inner_media.get("code")
                or inner_media.get("pk")
                or inner_media.get("id")
            )
            if raw_id is not None and sched_sec is not None and sched_sec > now_sec + 60.0:
                sched_iso = _epoch_to_iso(sched_sec)
                if sched_iso:
                    raw_id_str = str(raw_id).strip()
                    sched_vid = (
                        raw_id_str if raw_id_str.startswith("ig_sched_") else f"ig_sched_{raw_id_str}"
                    )
                    src = inner_media if inner_media else node
                    caption = _extract_caption(node) or _extract_caption(inner_media)
                    ct = _detect_content_type(src)
                    dur_raw = _safe_float(
                        node.get("video_duration")
                        or node.get("duration")
                        or inner_media.get("video_duration")
                        or inner_media.get("duration")
                    )
                    dur = int(round(dur_raw)) if dur_raw is not None and dur_raw > 0 else None
                    scheduled_map[sched_vid] = NormalizedScheduledVideo(
                        video_id=sched_vid,
                        channel_id=channel_id,
                        title=_clean_instagram_title(
                            caption, f"{'Reel' if ct == 'short' else 'Post'} {raw_id_str}"
                        ),
                        scheduled_for=sched_iso,
                        thumbnail_url=_extract_thumbnail(node) or _extract_thumbnail(inner_media),
                        duration_seconds=dur,
                        content_type=ct,  # type: ignore[arg-type]
                    )
                return

        # Unwrap GraphQL/REST nested media wrapper (e.g. {"media": {...}})
        skip_keys: set[str] = {"insights", "media_insights"}
        if isinstance(node.get("media"), dict) and _is_media_node(node["media"]):
            _process_media(node["media"])
            skip_keys.add("media")
        elif _is_media_node(node):
            _process_media(node)
            # Do not recurse into carousel_media child slides, nested users, or preview comments
            return

        # Daily analytics trend points from Professional Dashboard insights
        date_str = node.get("date") or node.get("day")
        if isinstance(date_str, str) and re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            d_views = _safe_int(
                node.get("views")
                if node.get("views") is not None
                else (
                    node.get("plays")
                    if node.get("plays") is not None
                    else node.get("reach")
                )
            )
            d_subs = _safe_int(
                node.get("follower_delta")
                if node.get("follower_delta") is not None
                else node.get("net_followers")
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

        for k, val in node.items():
            if k in skip_keys:
                continue
            if isinstance(val, (dict, list)):
                _walk(val)

    for payload in payloads:
        _walk(payload)

    channel_obj: NormalizedChannel | None = None
    if channel_name or channel_handle or follower_count is not None:
        channel_obj = NormalizedChannel(
            channel_id=channel_id,
            name=channel_name or fallback_name or channel_handle or channel_id,
            platform="instagram",
            handle=channel_handle,
            avatar_url=channel_avatar,
            subscriber_count=follower_count,
        )

    return (
        channel_obj,
        list(video_map.values()),
        list(scheduled_map.values()),
        sorted(daily_map.values(), key=lambda d: d.date),
    )


def extract_instagram_comments_from_payloads(
    payloads: list[dict[str, Any]],
    channel_id: str,
    *,
    owner_username: str | None = None,
    now_ts: float | None = None,
) -> list[dict[str, Any]]:
    """Pure extractor walking Instagram REST & GraphQL comment payloads."""
    comments_by_id: dict[str, dict[str, Any]] = {}
    owner_norm = owner_username.strip().lstrip("@").lower() if owner_username else None

    def _add_comment(node: dict[str, Any], video_id_hint: str | None) -> None:
        pk = node.get("pk") or node.get("id")
        text = node.get("text")
        if not pk or not isinstance(text, str) or not text.strip():
            return
        pk_str = str(pk).strip()
        cid = pk_str if pk_str.startswith("igc_") else f"igc_{pk_str}"

        user = node.get("user") or node.get("owner") or {}
        if not isinstance(user, dict):
            user = {}
        username = str(user.get("username") or "").strip().lstrip("@")
        author_name = f"@{username}" if username else str(user.get("full_name") or "Instagram user")
        avatar = user.get("profile_pic_url")
        avatar_url = avatar if isinstance(avatar, str) and avatar.startswith("http") else None

        vid = video_id_hint
        if not vid:
            raw_mid = node.get("media_id")
            if raw_mid:
                ms = str(raw_mid).strip()
                vid = ms if ms.startswith("ig_") else f"ig_{ms}"

        like_count = _safe_int(
            node.get("comment_like_count")
            if node.get("comment_like_count") is not None
            else (
                node.get("like_count")
                if node.get("like_count") is not None
                else (
                    node["edge_liked_by"].get("count")
                    if isinstance(node.get("edge_liked_by"), dict)
                    else 0
                )
            )
        )
        is_hearted = bool(node.get("has_liked_comment") or node.get("viewer_has_liked"))
        is_owner = bool(owner_norm and username and username.lower() == owner_norm)
        pub_text = _format_relative_age(
            node.get("created_at_utc") or node.get("created_at"), now_sec=now_ts
        )

        comments_by_id[cid] = {
            "comment_id": cid,
            "channel_id": channel_id,
            "platform": "instagram",
            "video_id": vid,
            "author_name": author_name,
            "author_avatar_url": avatar_url,
            "text": text.strip(),
            "published_text": pub_text,
            "like_count": like_count or 0,
            "is_hearted": is_hearted,
            "author_is_owner": is_owner,
        }

    def _walk(node: Any, video_id_hint: str | None) -> None:
        if isinstance(node, list):
            for item in node:
                _walk(item, video_id_hint)
            return
        if not isinstance(node, dict):
            return

        hint = node.get("_video_id") or video_id_hint
        if isinstance(hint, str):
            hint = hint.strip() or None
        else:
            hint = video_id_hint

        # Check known comment containers
        if isinstance(node.get("comments"), list):
            for c in node["comments"]:
                if isinstance(c, dict):
                    _add_comment(c, hint)
        edge_parent = node.get("edge_media_to_parent_comment")
        if isinstance(edge_parent, dict) and isinstance(edge_parent.get("edges"), list):
            for edge in edge_parent["edges"]:
                c_node = edge.get("node") if isinstance(edge, dict) else None
                if isinstance(c_node, dict):
                    _add_comment(c_node, hint)
        conn = node.get("xdt_api__v1__media__media_id__comments__connection")
        if isinstance(conn, dict) and isinstance(conn.get("edges"), list):
            for edge in conn["edges"]:
                c_node = edge.get("node") if isinstance(edge, dict) else None
                if isinstance(c_node, dict):
                    _add_comment(c_node, hint)

        for k, val in node.items():
            if k == "comments":
                continue
            if isinstance(val, (dict, list)):
                _walk(val, hint)

    for payload in payloads:
        _walk(payload, None)

    return list(comments_by_id.values())


_IGNORED_GRAPHQL_ROOTS = {
    "xdt_api__v1__discover__chaining",
    "xdt_api__v1__feed__timeline__connection",
    "xdt_api__v1__feed__reels_tray",
    "xdt_get_inbox_tray_items",
    "get_paginated_share_sheet_ranked_items",
    "get_slide_mailbox_for_iris_subscription",
    "ig_quick_promotion_batch_fetch_root",
}


def _parse_instagram_json_objects(raw_text: str) -> list[dict[str, Any]]:
    """Parse Instagram JSON / text/javascript responses (handles `for (;;);` prefix and NDJSON)."""
    cleaned = raw_text.lstrip()
    if cleaned.startswith("for (;;);"):
        cleaned = cleaned[9:].lstrip()
    if not cleaned:
        return []
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return [parsed]
        return []
    except json.JSONDecodeError:
        pass
    objects: list[dict[str, Any]] = []
    for line in cleaned.splitlines():
        chunk = line.strip()
        if not chunk:
            continue
        try:
            obj = json.loads(chunk)
            if isinstance(obj, dict):
                objects.append(obj)
        except json.JSONDecodeError:
            continue
    return objects


class InstagramSessionProvider(DataProvider):
    """Playwright-based read-only sync provider for Instagram."""

    name = "instagram_session"
    read_only = True

    def __init__(self, *, data_dir: Path, timeout_ms: int = 45_000) -> None:
        self.data_dir = data_dir
        self.timeout_ms = timeout_ms

    @staticmethod
    def _is_login_or_challenge_url(url: str) -> bool:
        low = url.lower()
        return "/accounts/login" in low or "/challenge/" in low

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
                "No Instagram session file configured for this account."
            )
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(
                f"Instagram session file missing: {session_path.name}. Run instagram-login CLI or import cookies."
            )

        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError(
                "Playwright is not installed. Run `pip install playwright && playwright install chromium`."
            ) from exc

        captured_payloads: list[dict[str, Any]] = []
        discovery_payloads: list[dict[str, Any]] = []
        scheduled_api_captured = False
        warnings: list[str] = []

        known_handle = str(channel.get("handle") or "").strip().lstrip("@")
        known_username = known_handle if re.match(r"^[A-Za-z0-9_.]{1,40}$", known_handle) else ""
        recording_profile_payloads = bool(known_username)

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
                    nonlocal scheduled_api_captured
                    url = response.url
                    if "instagram.com" not in url:
                        return
                    if not any(
                        marker in url
                        for marker in (
                            "/api/graphql",
                            "/graphql/query",
                            "/api/v1/users/web_profile_info",
                            "/api/v1/feed/user",
                            "/api/v1/clips/user",
                            "/api/v1/insights",
                            "/api/v1/content_scheduling",
                            "/api/v1/accounts/current_user",
                        )
                    ):
                        return
                    try:
                        if response.status != 200:
                            return
                        raw_text = await response.text()
                        objs = _parse_instagram_json_objects(raw_text)
                        for data in objs:
                            d = data.get("data") if isinstance(data.get("data"), dict) else {}
                            if d and set(d.keys()).issubset(_IGNORED_GRAPHQL_ROOTS | {"xdt_viewer", "viewer"}):
                                continue
                            if recording_profile_payloads:
                                captured_payloads.append(data)
                                if "/api/v1/content_scheduling" in url:
                                    scheduled_api_captured = True
                            elif "/api/v1/accounts/current_user" in url or "viewer" in d or "xdt_viewer" in d:
                                discovery_payloads.append(data)
                    except Exception:
                        pass

                page.on("response", _handle_response)

                try:
                    start_url = (
                        f"https://www.instagram.com/{known_username}/"
                        if known_username
                        else "https://www.instagram.com/"
                    )
                    await page.goto(
                        start_url,
                        wait_until="domcontentloaded",
                        timeout=self.timeout_ms,
                    )
                    await page.wait_for_timeout(4000)

                    if self._is_login_or_challenge_url(page.url):
                        raise SessionExpiredError(
                            "Instagram session expired (redirected to login/challenge). Re-run `python -m backend.cli instagram-login`."
                        )

                    resolved_username = known_username
                    if not resolved_username:
                        for dp in discovery_payloads:
                            u = dp.get("user") if isinstance(dp.get("user"), dict) else dp
                            if isinstance(u, dict) and isinstance(u.get("username"), str) and u["username"].strip():
                                resolved_username = u["username"].strip().lstrip("@")
                                break
                    if not resolved_username:
                        try:
                            dom_username = await page.evaluate(
                                """() => {
                                    const reserved = new Set(['explore','reels','direct','accounts','stories','p','reel','tv','create','legal','about','developer','privacy']);
                                    const links = Array.from(document.querySelectorAll('nav a[href^="/"], a[href^="/"]'));
                                    for (const a of links) {
                                        const href = a.getAttribute('href') || '';
                                        const m = href.match(/^\\/([A-Za-z0-9_.]{1,35})\\/$/);
                                        if (m && !reserved.has(m[1].toLowerCase())) {
                                            if ((a.textContent && a.textContent.toLowerCase().includes('profile')) || a.querySelector('img')) {
                                                return m[1];
                                            }
                                        }
                                    }
                                    return null;
                                }"""
                            )
                            if isinstance(dom_username, str) and dom_username.strip():
                                resolved_username = dom_username.strip()
                        except Exception:
                            pass

                    if resolved_username:
                        recording_profile_payloads = True
                        for sub_url in (
                            f"https://www.instagram.com/{resolved_username}/",
                            f"https://www.instagram.com/{resolved_username}/reels/",
                        ):
                            if sub_url == start_url:
                                try:
                                    await page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                                    await page.wait_for_timeout(2000)
                                except Exception:
                                    pass
                                continue
                            try:
                                await page.goto(
                                    sub_url,
                                    wait_until="domcontentloaded",
                                    timeout=self.timeout_ms,
                                )
                                await page.wait_for_timeout(3500)
                                await page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
                                await page.wait_for_timeout(1800)
                            except Exception as nav_exc:
                                warnings.append(f"Partial Instagram navigation warning: {nav_exc}")
                    else:
                        warnings.append(
                            "Could not auto-detect Instagram username; set @handle in Settings for full profile sync."
                        )

                    if tier in ("manual", "deep_studio", "historical"):
                        recording_profile_payloads = True
                        for extra_url in (
                            "https://www.instagram.com/accounts/professional_dashboard/",
                            "https://www.instagram.com/scheduled_content/",
                        ):
                            try:
                                await page.goto(
                                    extra_url,
                                    wait_until="domcontentloaded",
                                    timeout=self.timeout_ms,
                                )
                                await page.wait_for_timeout(2500)
                            except Exception:
                                # Personal accounts may not have Professional Dashboard / Scheduled Content
                                pass

                    try:
                        if not self._is_login_or_challenge_url(page.url):
                            rotated_state = await context.storage_state()
                            write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                finally:
                    await context.close()
                    await browser.close()

        resolved_channel, videos, scheduled_videos, daily_metrics = (
            extract_instagram_metrics_from_payloads(
                captured_payloads,
                channel["id"],
                fallback_name=channel.get("name"),
                target_username=resolved_username or None,
            )
        )
        if not videos:
            warnings.append(
                "Instagram session authenticated, but no posts or reels were returned on this pull."
            )

        return ProviderSyncResult(
            provider=self.name,
            channel=resolved_channel,
            videos=videos,
            scheduled_videos=scheduled_videos,
            scheduled_videos_fetched=scheduled_api_captured or bool(scheduled_videos),
            daily_metrics=daily_metrics,
            warnings=warnings,
        )

    async def fetch_comments(
        self,
        channel: dict[str, Any],
        *,
        video_id: str | None = None,
        target_video_ids: list[str] | None = None,
        max_posts: int = 6,
    ) -> list[dict[str, Any]]:
        """Fetch comments for a specific Instagram post/reel or up to max_posts recent items."""
        session_path_raw = channel.get("studio_session_path")
        if not session_path_raw:
            raise SessionExpiredError(
                "No Instagram session file configured for this account."
            )
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(
                f"Instagram session file missing: {session_path.name}. Run instagram-login CLI or import cookies."
            )

        ids_to_visit: list[str] = []
        if video_id:
            ids_to_visit = [video_id]
        elif target_video_ids:
            ids_to_visit = [vid for vid in target_video_ids if vid][:max_posts]

        if not ids_to_visit:
            return []

        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError(
                "Playwright is not installed. Run `pip install playwright && playwright install chromium`."
            ) from exc

        captured_payloads: list[dict[str, Any]] = []
        current_video_id: str | None = None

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
                    if "instagram.com" not in url:
                        return
                    if not any(
                        marker in url
                        for marker in ("/comments/", "/api/graphql", "/graphql/query")
                    ):
                        return
                    try:
                        if response.status != 200:
                            return
                        raw_text = await response.text()
                        for data in _parse_instagram_json_objects(raw_text):
                            if current_video_id:
                                data = {**data, "_video_id": current_video_id}
                            captured_payloads.append(data)
                    except Exception:
                        pass

                page.on("response", _handle_response)

                try:
                    for vid in ids_to_visit:
                        current_video_id = vid
                        raw_code = vid[3:] if vid.startswith("ig_") else vid
                        post_url = f"https://www.instagram.com/p/{raw_code}/"
                        try:
                            await page.goto(
                                post_url,
                                wait_until="domcontentloaded",
                                timeout=self.timeout_ms,
                            )
                            await page.wait_for_timeout(3000)
                        except Exception:
                            continue
                        if self._is_login_or_challenge_url(page.url):
                            raise SessionExpiredError(
                                "Instagram session expired (redirected to login/challenge). Re-run `python -m backend.cli instagram-login`."
                            )

                    try:
                        if not self._is_login_or_challenge_url(page.url):
                            rotated_state = await context.storage_state()
                            write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                finally:
                    await context.close()
                    await browser.close()

        owner_username = str(channel.get("handle") or "").strip().lstrip("@") or None
        return extract_instagram_comments_from_payloads(
            captured_payloads,
            channel["id"],
            owner_username=owner_username,
        )


def interactive_instagram_login(
    account_slug: str, sessions_dir: Path
) -> tuple[Path, str | None]:
    """Open real Chrome for the user to sign into Instagram and save storage_state."""
    from playwright.sync_api import sync_playwright

    sessions_dir.mkdir(parents=True, exist_ok=True)
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", account_slug.strip().lower()).strip("-") or "instagram"
    if not safe_slug.startswith("instagram-"):
        safe_slug = f"instagram-{safe_slug}"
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
        page.goto("https://www.instagram.com/", wait_until="domcontentloaded")
        print(
            "\n>>> Sign into Instagram in the opened browser window.\n"
            ">>> Once your Instagram feed/profile is visible, press ENTER here to save the session...\n",
            flush=True,
        )
        input()

        try:
            dom_username = page.evaluate(
                """() => {
                    const reserved = new Set(['explore','reels','direct','accounts','stories','p','reel','tv','create','legal','about','developer','privacy']);
                    const links = Array.from(document.querySelectorAll('nav a[href^="/"], a[href^="/"]'));
                    for (const a of links) {
                        const href = a.getAttribute('href') || '';
                        const m = href.match(/^\\/([A-Za-z0-9_.]{1,35})\\/$/);
                        if (m && !reserved.has(m[1].toLowerCase())) {
                            if (a.textContent && a.textContent.toLowerCase().includes('profile')) return m[1];
                        }
                    }
                    return null;
                }"""
            )
            if isinstance(dom_username, str) and dom_username.strip():
                detected_handle = f"@{dom_username.strip().lstrip('@')}"
        except Exception:
            pass

        state = context.storage_state()
        write_session_file_atomic(out_path, state)
        browser.close()

    return out_path, detected_handle
