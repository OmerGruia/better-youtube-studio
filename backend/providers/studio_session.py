"""Strictly read-only YouTube Studio Session Provider using Playwright storage_state."""

from __future__ import annotations

import asyncio
import base64
from contextlib import asynccontextmanager
import hashlib
import json
import logging
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, AsyncIterator
from urllib.parse import urlencode

import httpx

try:
    import fcntl
except ImportError:  # pragma: no cover - non-POSIX platforms
    fcntl = None  # type: ignore[assignment]

from backend.providers.base import (
    DataProvider,
    NormalizedChannel,
    NormalizedDailyMetric,
    NormalizedScheduledVideo,
    NormalizedVideo,
    ProviderSyncResult,
    RateLimitError,
    SessionExpiredError,
)

logger = logging.getLogger(__name__)

# Modern desktop Chrome UA so YouTube Studio never shows the outdated-browser interstitial
MODERN_CHROME_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/145.0.0.0 Safari/537.36"
)

REQUIRED_AUTH_COOKIE_NAMES = {
    "SAPISID",
    "__Secure-3PAPISID",
    "__Secure-1PAPISID",
    "SID",
    "__Secure-3PSID",
    "LOGIN_INFO",
}

SAME_SITE_MAP = {
    "strict": "Strict",
    "lax": "Lax",
    "none": "None",
    "no_restriction": "None",
    "unspecified": "Lax",
}

# Disables YouTube Studio's default "Unresponded" comment filter so already-hearted comments are also returned.
STUDIO_COMMENTS_ALL_FILTER = "%5B%7B%22isDisabled%22%3Afalse%2C%22isPinned%22%3Atrue%2C%22name%22%3A%22SORT_BY%22%2C%22value%22%3A%22SORT_BY_MOST_RELEVANT%22%7D%5D"


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", value.strip().lower()).strip("-")
    return slug[:48] or "studio-account"


PLATFORM_COOKIE_RULES: dict[str, tuple[tuple[str, ...], set[str], str]] = {
    "youtube": (
        ("youtube.com", "google.com", "googleusercontent.com"),
        REQUIRED_AUTH_COOKIE_NAMES,
        "YouTube/Google authentication cookies (expected e.g. SAPISID, __Secure-3PAPISID, SID, or LOGIN_INFO)",
    ),
    "tiktok": (
        ("tiktok.com", "tiktokcdn.com"),
        {"sessionid", "sessionid_ss", "sid_tt", "sid_guard", "uid_tt", "tt_csrf_token"},
        "TikTok authentication cookies (expected e.g. sessionid, sid_tt, or sid_guard)",
    ),
    "instagram": (
        ("instagram.com", "facebook.com"),
        {"sessionid", "ds_user_id", "c_user", "xs"},
        "Instagram/Meta authentication cookies (expected e.g. sessionid, ds_user_id, or c_user)",
    ),
}


def normalize_cookies_to_storage_state(
    raw_payload: Any, *, platform: str = "youtube"
) -> dict[str, Any]:
    """Normalize Playwright storage_state.json or browser cookie-export JSON into Playwright format."""
    if isinstance(raw_payload, str):
        try:
            raw_payload = json.loads(raw_payload)
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON cookie payload: {exc}") from exc

    origins: list[dict[str, Any]] = []
    if isinstance(raw_payload, dict) and isinstance(raw_payload.get("cookies"), list):
        raw_cookies = raw_payload["cookies"]
        if isinstance(raw_payload.get("origins"), list):
            origins = raw_payload["origins"]
    elif isinstance(raw_payload, list):
        raw_cookies = raw_payload
    else:
        raise ValueError(
            "Cookie JSON must be either a Playwright storage_state object ({cookies: [...]}) "
            "or an exported array of cookie objects."
        )

    allowed_domains, required_names, auth_hint = PLATFORM_COOKIE_RULES.get(
        platform, PLATFORM_COOKIE_RULES["youtube"]
    )
    normalized_cookies: list[dict[str, Any]] = []
    found_auth_names: set[str] = set()

    for c in raw_cookies:
        if not isinstance(c, dict):
            continue
        name = str(c.get("name") or "").strip()
        value = str(c.get("value") or "")
        domain = str(c.get("domain") or "").strip()
        if not name or not domain:
            continue

        domain_clean = domain.lower().lstrip(".")
        if not any(
            domain_clean == allowed or domain_clean.endswith(f".{allowed}")
            for allowed in allowed_domains
        ):
            continue

        if name in required_names:
            found_auth_names.add(name)

        expires_raw = c.get("expires", c.get("expirationDate", -1))
        try:
            expires = float(expires_raw) if expires_raw is not None else -1
        except (TypeError, ValueError):
            expires = -1

        same_site_raw = str(c.get("sameSite") or "Lax").strip().lower()
        same_site = SAME_SITE_MAP.get(same_site_raw, "Lax")

        normalized_cookies.append(
            {
                "name": name,
                "value": value,
                "domain": domain,
                "path": str(c.get("path") or "/"),
                "expires": expires,
                "httpOnly": bool(c.get("httpOnly", False)),
                "secure": bool(c.get("secure", True)),
                "sameSite": same_site,
            }
        )

    if not normalized_cookies:
        raise ValueError(
            f"No valid {platform} cookies found in the uploaded JSON."
        )

    if not found_auth_names:
        raise ValueError(f"Uploaded cookies do not include {auth_hint}.")

    return {"cookies": normalized_cookies, "origins": origins}


_IN_PROCESS_SESSION_LOCKS: dict[Path, asyncio.Lock] = {}


def write_session_file_atomic(path: Path, storage_state: dict[str, Any]) -> None:
    """Atomically persist a Playwright storage_state JSON file with mode 0o600."""
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(path.parent, 0o700)
    except OSError:
        pass
    tmp_path = path.parent / f".{path.name}.{secrets.token_hex(6)}.tmp"
    payload = json.dumps(storage_state, indent=2).encode("utf-8")
    fd = os.open(str(tmp_path), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, path)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def ensure_valid_tmpdir() -> None:
    """Reset TMPDIR/TEMP/TMP to /tmp if pointing at a deleted ephemeral directory (prevents Playwright mkdtemp ENOENT)."""
    for var in ("TMPDIR", "TEMP", "TMP"):
        val = os.environ.get(var)
        if val and not os.path.isdir(val):
            os.environ[var] = "/tmp"


@asynccontextmanager
async def session_lock(session_path: Path) -> AsyncIterator[None]:
    """Serialize Playwright reads/writes for a given session file in-process and across processes."""
    ensure_valid_tmpdir()
    key = session_path.resolve()
    lock = _IN_PROCESS_SESSION_LOCKS.setdefault(key, asyncio.Lock())
    async with lock:
        lock_file = None
        if fcntl is not None:
            lock_path = key.parent / f"{key.name}.lock"
            lock_path.parent.mkdir(parents=True, exist_ok=True)
            fd = os.open(str(lock_path), os.O_RDWR | os.O_CREAT, 0o600)
            lock_file = os.fdopen(fd, "a+")
            await asyncio.to_thread(fcntl.flock, lock_file.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            if lock_file is not None:
                try:
                    await asyncio.to_thread(fcntl.flock, lock_file.fileno(), fcntl.LOCK_UN)
                finally:
                    lock_file.close()


def save_session_storage_state(
    sessions_dir: Path,
    account_name: str,
    raw_payload: Any,
    *,
    platform: str = "youtube",
) -> tuple[Path, int]:
    """Validate, normalize, and atomically write storage_state.json to ./data/sessions/."""
    storage_state = normalize_cookies_to_storage_state(raw_payload, platform=platform)
    sessions_dir.mkdir(parents=True, exist_ok=True)
    slug = _slugify(account_name)
    out_path = sessions_dir / f"{slug}.json"
    write_session_file_atomic(out_path, storage_state)
    return out_path, len(storage_state["cookies"])


def resolve_session_path(raw_path: str, data_dir: Path | None = None) -> Path:
    """Resolve a stored session path strictly within `<data_dir>/sessions/`."""
    cleaned = str(raw_path or "").strip()
    if not cleaned:
        raise ValueError("Session path is empty.")
    candidate = Path(cleaned)

    if data_dir is None:
        return candidate.resolve()

    sessions_root = (data_dir / "sessions").resolve()
    if candidate.is_absolute():
        resolved = candidate.resolve()
        if resolved.is_relative_to(sessions_root) and resolved.suffix.lower() == ".json":
            return resolved
        # Portable fallback across host CLI and Docker (/app/data/sessions/<name>.json)
        if candidate.parent.name == "sessions" and candidate.suffix.lower() == ".json":
            fallback = (sessions_root / candidate.name).resolve()
            if fallback.is_relative_to(sessions_root):
                return fallback
        raise ValueError("Session path must stay inside the sessions directory.")

    resolved = (data_dir / candidate).resolve()
    if not resolved.is_relative_to(sessions_root) or resolved.suffix.lower() != ".json":
        raise ValueError("Session path must stay inside the sessions directory.")
    return resolved


SESSION_EXPIRY_COOKIE_NAMES: dict[str, set[str]] = {
    "youtube": {
        "SAPISID",
        "__Secure-1PAPISID",
        "__Secure-3PAPISID",
        "SID",
        "__Secure-1PSID",
        "__Secure-3PSID",
        "LOGIN_INFO",
        "SIDCC",
        "__Secure-1PSIDCC",
        "__Secure-3PSIDCC",
        "__Secure-1PSIDTS",
        "__Secure-3PSIDTS",
    },
    "tiktok": {
        "sessionid",
        "sessionid_ss",
        "sid_tt",
        "sid_guard",
        "uid_tt",
        "uid_tt_ss",
    },
    "instagram": {
        "sessionid",
        "ds_user_id",
        "c_user",
        "xs",
    },
}


def inspect_session_expiry(
    raw_session_path: str | None,
    *,
    platform: str = "youtube",
    data_dir: Path | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Read auth cookie expiry metadata from a saved Playwright storage_state JSON.

    Uses the latest expiry per distinct auth cookie name (so a freshly rotated
    `.youtube.com` SIDCC supersedes an older `.google.com` copy), then returns
    the earliest expiring auth cookie across the set.
    """
    empty = {
        "session_expires_at": None,
        "session_expires_in_days": None,
        "session_refreshed_at": None,
    }
    if not raw_session_path:
        return empty
    try:
        session_path = resolve_session_path(raw_session_path, data_dir)
    except ValueError:
        return empty
    if not session_path.is_file():
        return empty

    ref_now = now or datetime.now(timezone.utc)
    try:
        mtime = session_path.stat().st_mtime
        refreshed_at = (
            datetime.fromtimestamp(mtime, tz=timezone.utc)
            .replace(microsecond=0)
            .isoformat()
        )
    except OSError:
        refreshed_at = None

    try:
        payload = json.loads(session_path.read_text(encoding="utf-8"))
    except Exception:
        return {**empty, "session_refreshed_at": refreshed_at}

    raw_cookies = (
        payload.get("cookies", [])
        if isinstance(payload, dict)
        else (payload if isinstance(payload, list) else [])
    )
    if not isinstance(raw_cookies, list):
        return {**empty, "session_refreshed_at": refreshed_at}

    auth_names = SESSION_EXPIRY_COOKIE_NAMES.get(
        platform, SESSION_EXPIRY_COOKIE_NAMES["youtube"]
    )
    best_expiry_by_name: dict[str, float] = {}
    for c in raw_cookies:
        if not isinstance(c, dict):
            continue
        name = str(c.get("name") or "").strip()
        if name not in auth_names:
            continue
        exp_raw = c.get("expires", c.get("expirationDate"))
        try:
            exp = float(exp_raw) if exp_raw is not None else -1.0
        except (TypeError, ValueError):
            continue
        if exp <= 0:
            continue
        prev = best_expiry_by_name.get(name)
        if prev is None or exp > prev:
            best_expiry_by_name[name] = exp

    if not best_expiry_by_name:
        return {**empty, "session_refreshed_at": refreshed_at}

    earliest_exp = min(best_expiry_by_name.values())
    try:
        exp_dt = datetime.fromtimestamp(earliest_exp, tz=timezone.utc).replace(
            microsecond=0
        )
    except (OverflowError, OSError, ValueError):
        return {**empty, "session_refreshed_at": refreshed_at}

    delta_days = int((exp_dt - ref_now).total_seconds() // 86400)
    return {
        "session_expires_at": exp_dt.isoformat(),
        "session_expires_in_days": delta_days,
        "session_refreshed_at": refreshed_at,
    }


async def refresh_studio_session(
    session_path: Path,
    *,
    platform: str = "youtube",
    youtube_channel_id: str | None = None,
    timeout_ms: int = 35000,
) -> tuple[bool, str]:
    """Verify a stored session in headless Chromium and persist freshly rotated cookies."""
    if not session_path.is_file():
        return False, f"Session file not found: {session_path.name}"

    try:
        from playwright.async_api import async_playwright
    except ImportError as exc:
        return False, f"Playwright is not available in this environment: {exc}"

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
            page = await context.new_page()
            try:
                if platform == "tiktok":
                    target_url = "https://www.tiktok.com/tiktokstudio"
                    login_markers = ("/login", "tiktok.com/signup")
                elif platform == "instagram":
                    target_url = "https://www.instagram.com/"
                    login_markers = ("/accounts/login",)
                else:
                    target_url = (
                        f"https://studio.youtube.com/channel/{youtube_channel_id}"
                        if youtube_channel_id and str(youtube_channel_id).startswith("UC")
                        else "https://studio.youtube.com"
                    )
                    login_markers = ("accounts.google.com", "servicelogin", "/signin")

                await page.goto(target_url, wait_until="domcontentloaded", timeout=timeout_ms)
                await page.wait_for_timeout(4000)

                current_url = page.url.lower()
                if any(marker in current_url for marker in login_markers):
                    return (
                        False,
                        "Session has expired server-side and redirected to sign-in. "
                        "Use Update Cookies below or re-run the local login CLI.",
                    )

                rotated_state = await context.storage_state()
                write_session_file_atomic(session_path, rotated_state)
                return True, "Session verified and auth cookies rotated successfully."
            except Exception as exc:
                return False, f"Session refresh failed: {exc}"
            finally:
                await context.close()
                await browser.close()


def _safe_float(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        cleaned = val.strip().replace(",", "").replace("%", "")
        if not cleaned:
            return None
        try:
            return float(cleaned)
        except ValueError:
            return None
    if isinstance(val, dict):
        for key in ("doubleValue", "floatValue", "int64Value", "intValue", "value"):
            if key in val:
                return _safe_float(val[key])
    return None


def _safe_int(val: Any) -> int | None:
    f = _safe_float(val)
    return int(round(f)) if f is not None else None


def _epoch_to_iso(seconds_val: Any) -> str | None:
    sec = _safe_int(seconds_val)
    if sec is None or sec <= 0:
        return None
    try:
        return datetime.fromtimestamp(sec, tz=timezone.utc).replace(microsecond=0).isoformat()
    except (OverflowError, OSError, ValueError):
        return None


def _date_id_to_iso(date_id: Any) -> str | None:
    raw = str(date_id or "").strip()
    if len(raw) == 8 and raw.isdigit():
        return f"{raw[:4]}-{raw[4:6]}-{raw[6:8]}"
    return None


def _extract_column_values(col: dict[str, Any]) -> list[Any]:
    for key in ("counts", "milliseconds", "percentages", "doubles", "floats", "strings", "dateIds"):
        container = col.get(key)
        if isinstance(container, dict) and isinstance(container.get("values"), list):
            return container["values"]
    return []


def _parse_creator_video_object(
    node: dict[str, Any], channel_id: str
) -> NormalizedVideo | None:
    """Parse a video object from creator/list_creator_videos or creator/get_creator_videos."""
    vid = node.get("videoId") or node.get("externalVideoId")
    if not isinstance(vid, str) or not (8 <= len(vid) <= 16):
        return None

    # Skip pure unpublished private drafts unless they already have views
    privacy = str(node.get("privacy") or "")
    pub_iso = _epoch_to_iso(node.get("timePublishedSeconds")) or node.get("publishedTimeIso") or node.get("publishedAt")
    public_metrics = node.get("publicMetrics") or {}
    metrics = node.get("metrics") or {}
    views = _safe_int(
        public_metrics.get("externalViewCount")
        or public_metrics.get("viewCount")
        or metrics.get("views")
        or metrics.get("viewCount")
        or metrics.get("VIDEO_VIEWS")
    )
    if privacy == "VIDEO_PRIVACY_PRIVATE" and not pub_iso and (views is None or views == 0):
        return None

    if not pub_iso:
        pub_iso = _epoch_to_iso(node.get("timeCreatedSeconds"))

    title_raw = node.get("title") or node.get("videoTitle")
    if isinstance(title_raw, dict):
        title_raw = title_raw.get("simpleText")
    title = title_raw.strip() if isinstance(title_raw, str) and title_raw.strip() else vid

    desc = node.get("description") if isinstance(node.get("description"), str) else None
    duration = _safe_int(node.get("lengthSeconds") or node.get("durationSeconds"))
    if duration is None and node.get("videoDurationMs") is not None:
        ms = _safe_float(node.get("videoDurationMs"))
        if ms is not None:
            duration = int(round(ms / 1000.0))

    thumbs = (node.get("thumbnailDetails") or {}).get("thumbnails") or []
    thumb_url = None
    if isinstance(thumbs, list) and thumbs:
        last_t = thumbs[-1]
        if isinstance(last_t, dict) and isinstance(last_t.get("url"), str):
            thumb_url = last_t["url"]

    shorts_obj = node.get("shorts") or node.get("publicShorts") or {}
    is_short = (
        bool(node.get("isShort"))
        or bool(isinstance(shorts_obj, dict) and shorts_obj.get("isShortsRenderable"))
        or "#shorts" in title.lower()
        or (duration is not None and 0 < duration <= 60)
    )

    likes = _safe_int(
        public_metrics.get("likeCount") or metrics.get("likes") or metrics.get("likeCount")
    )
    comments = _safe_int(
        public_metrics.get("commentCount") or metrics.get("comments") or metrics.get("commentCount")
    )
    watch_hours = _safe_float(
        metrics.get("watchTimeHours") or metrics.get("watch_time_hours")
    )
    subs = _safe_int(metrics.get("subscribersGained") or metrics.get("subs_gained"))
    impressions = _safe_int(
        metrics.get("impressions") or metrics.get("VIDEO_THUMBNAIL_IMPRESSIONS")
    )
    ctr = _safe_float(
        metrics.get("impressionsCtr")
        or metrics.get("ctr")
        or metrics.get("VIDEO_THUMBNAIL_IMPRESSIONS_VTR")
    )
    if ctr is not None and 0 < ctr <= 1.0:
        ctr = round(ctr * 100.0, 2)
    avd = _safe_float(
        metrics.get("averageViewDurationSeconds") or metrics.get("averageViewDuration")
    )
    avg_pct = _safe_float(
        metrics.get("averageViewPercentage") or metrics.get("avgPctViewed")
    )
    if avg_pct is not None and 0 < avg_pct <= 2.5:
        avg_pct = round(avg_pct * 100.0, 2)
    vvsa = _safe_float(
        metrics.get("shortsViewedPct")
        or metrics.get("viewedVsSwipedAwayPct")
        or metrics.get("SHORTS_ENGAGED_VIEW_RATE")
    )
    if vvsa is not None and 0 < vvsa <= 1.0:
        vvsa = round(vvsa * 100.0, 2)
    rt_48h = _safe_int(metrics.get("realtimeViews48h") or metrics.get("views48h"))
    rt_60m = _safe_int(metrics.get("realtimeViews60m") or metrics.get("views60m"))

    return NormalizedVideo(
        video_id=vid,
        channel_id=channel_id,
        title=title,
        description=desc,
        thumbnail_url=thumb_url,
        published_at=pub_iso if isinstance(pub_iso, str) else None,
        duration_seconds=duration,
        content_type="short" if is_short else "long_form",
        views=views,
        realtime_views_48h=rt_48h,
        realtime_views_60m=rt_60m,
        likes=likes,
        comments=comments,
        watch_time_hours=watch_hours,
        subs_gained=subs,
        impressions=impressions,
        ctr_pct=ctr,
        avd_seconds=avd,
        avg_pct_viewed=avg_pct,
        viewed_pct=vvsa,
    )


def extract_studio_metrics_from_payloads(
    payloads: list[dict[str, Any]],
    channel_id: str,
    *,
    expected_youtube_channel_id: str | None = None,
) -> tuple[NormalizedChannel | None, list[NormalizedVideo], list[NormalizedDailyMetric]]:
    """Extract channel info, per-video metrics, and daily time series from Studio payloads."""
    channel_info: NormalizedChannel | None = None
    video_map: dict[str, NormalizedVideo] = {}
    daily_map: dict[tuple[str, str], NormalizedDailyMetric] = {}

    def _merge_video(candidate: NormalizedVideo, *, prefer_new_metrics: bool = False) -> None:
        existing = video_map.get(candidate.video_id)
        if existing is None:
            video_map[candidate.video_id] = candidate
            return

        # Merge non-null fields cleanly
        if candidate.title and candidate.title != candidate.video_id:
            if existing.title == existing.video_id or prefer_new_metrics:
                existing.title = candidate.title
        for attr in (
            "description",
            "thumbnail_url",
            "published_at",
            "duration_seconds",
            "realtime_views_48h",
            "realtime_views_60m",
            "watch_time_hours",
            "subs_gained",
            "impressions",
            "ctr_pct",
            "avd_seconds",
            "avg_pct_viewed",
            "viewed_pct",
            "swiped_away_pct",
            "loop_pct",
            "likes",
            "comments",
            "shares",
        ):
            new_val = getattr(candidate, attr)
            cur_val = getattr(existing, attr)
            if new_val is not None and (cur_val is None or prefer_new_metrics):
                setattr(existing, attr, new_val)

        if candidate.content_type == "short":
            existing.content_type = "short"
        elif existing.content_type is None and candidate.content_type is not None:
            existing.content_type = candidate.content_type

        if candidate.views is not None:
            if existing.views is None or prefer_new_metrics or candidate.views > existing.views:
                existing.views = candidate.views

    def _parse_yta_join(payload: dict[str, Any]) -> None:
        results = payload.get("results")
        if not isinstance(results, list):
            return

        for res in results:
            if not isinstance(res, dict):
                continue
            key = str(res.get("key") or "")
            val = res.get("value")
            if not isinstance(val, dict):
                continue

            # Embedded video metadata from getCreatorVideos
            gcv = val.get("getCreatorVideos")
            if isinstance(gcv, dict) and isinstance(gcv.get("videos"), list):
                for v_node in gcv["videos"]:
                    if isinstance(v_node, dict):
                        parsed = _parse_creator_video_object(v_node, channel_id)
                        if parsed:
                            _merge_video(parsed)

            rt = val.get("resultTable")
            if not isinstance(rt, dict):
                continue
            dcols = rt.get("dimensionColumns") or []
            mcols = rt.get("metricColumns") or []
            if not dcols or not mcols:
                continue

            # Index non-percentage metric columns by metric type
            metric_series: dict[str, list[Any]] = {}
            for mc in mcols:
                if not isinstance(mc, dict):
                    continue
                m_meta = mc.get("metric") or {}
                if m_meta.get("asPercentagesOfTotal"):
                    continue
                m_type = str(m_meta.get("type") or "")
                if not m_type:
                    continue
                metric_series[m_type] = _extract_column_values(mc)

            # Case A: Channel daily timeline (dimension = DAY)
            if len(dcols) == 1 and (dcols[0].get("dimension") or {}).get("type") == "DAY":
                dates = _extract_column_values(dcols[0])
                views_col = metric_series.get("EXTERNAL_VIEWS") or metric_series.get("VIEWS") or []
                wt_col = metric_series.get("EXTERNAL_WATCH_TIME") or metric_series.get("WATCH_TIME") or []
                subs_col = metric_series.get("SUBSCRIBERS_NET_CHANGE") or []
                for idx, raw_d in enumerate(dates):
                    d_iso = _date_id_to_iso(raw_d)
                    if not d_iso:
                        continue
                    v_val = _safe_int(views_col[idx]) if idx < len(views_col) else 0
                    wt_ms = _safe_float(wt_col[idx]) if idx < len(wt_col) else None
                    s_val = _safe_int(subs_col[idx]) if idx < len(subs_col) else 0
                    daily_map[("__CHANNEL__", d_iso)] = NormalizedDailyMetric(
                        channel_id=channel_id,
                        video_id="__CHANNEL__",
                        date=d_iso,
                        views=v_val or 0,
                        watch_time_hours=round(wt_ms / 3_600_000.0, 3) if wt_ms is not None else 0.0,
                        subs_gained=s_val or 0,
                    )
                continue

            # Case B: Per-video analytics table (dimension = VIDEO)
            if len(dcols) == 1 and (dcols[0].get("dimension") or {}).get("type") == "VIDEO":
                video_ids = _extract_column_values(dcols[0])
                views_col = metric_series.get("EXTERNAL_VIEWS") or metric_series.get("VIEWS") or []
                engaged_col = metric_series.get("ENGAGED_VIEWS") or []
                wt_col = metric_series.get("EXTERNAL_WATCH_TIME") or metric_series.get("WATCH_TIME") or []
                subs_col = metric_series.get("SUBSCRIBERS_NET_CHANGE") or []
                imp_col = metric_series.get("VIDEO_THUMBNAIL_IMPRESSIONS") or []
                ctr_col = metric_series.get("VIDEO_THUMBNAIL_IMPRESSIONS_VTR") or []
                avd_col = metric_series.get("AVERAGE_WATCH_TIME") or []
                avg_pct_col = metric_series.get("AVERAGE_WATCH_PERCENTAGE") or []
                likes_col = metric_series.get("LIKES") or []
                comments_col = metric_series.get("COMMENTS") or []
                shares_col = metric_series.get("SHARES") or []

                for idx, raw_vid in enumerate(video_ids):
                    vid = str(raw_vid or "").strip()
                    if not (8 <= len(vid) <= 16):
                        continue
                    v_views = _safe_int(views_col[idx]) if idx < len(views_col) else None
                    v_engaged = _safe_int(engaged_col[idx]) if idx < len(engaged_col) else None
                    wt_ms = _safe_float(wt_col[idx]) if idx < len(wt_col) else None
                    avd_ms = _safe_float(avd_col[idx]) if idx < len(avd_col) else None
                    avg_pct = _safe_float(avg_pct_col[idx]) if idx < len(avg_pct_col) else None
                    ctr_val = _safe_float(ctr_col[idx]) if idx < len(ctr_col) else None
                    imp_val = _safe_int(imp_col[idx]) if idx < len(imp_col) else None
                    subs_val = _safe_int(subs_col[idx]) if idx < len(subs_col) else None
                    likes_val = _safe_int(likes_col[idx]) if idx < len(likes_col) else None
                    comments_val = _safe_int(comments_col[idx]) if idx < len(comments_col) else None
                    shares_val = _safe_int(shares_col[idx]) if idx < len(shares_col) else None

                    # Derive Shorts VVSA (Viewed vs Swiped Away) from engaged/external views when applicable
                    vvsa_val: float | None = None
                    existing_v = video_map.get(vid)
                    is_known_short = existing_v is not None and existing_v.content_type == "short"
                    if (
                        is_known_short
                        and v_views is not None
                        and v_views > 0
                        and v_engaged is not None
                        and 0 <= v_engaged <= v_views
                    ):
                        vvsa_val = round((v_engaged / v_views) * 100.0, 2)

                    _merge_video(
                        NormalizedVideo(
                            video_id=vid,
                            channel_id=channel_id,
                            title=existing_v.title if existing_v else vid,
                            content_type=existing_v.content_type if existing_v else None,
                            views=v_views,
                            watch_time_hours=round(wt_ms / 3_600_000.0, 3)
                            if wt_ms is not None
                            else None,
                            subs_gained=subs_val,
                            impressions=imp_val,
                            ctr_pct=round(ctr_val, 2) if ctr_val is not None else None,
                            avd_seconds=round(avd_ms / 1000.0, 2) if avd_ms is not None else None,
                            avg_pct_viewed=round(avg_pct, 2) if avg_pct is not None else None,
                            viewed_pct=vvsa_val,
                            likes=likes_val,
                            comments=comments_val,
                            shares=shares_val,
                        ),
                        prefer_new_metrics=("TOP_ENTITIES_TABLE" in key),
                    )

    def _walk(node: Any) -> None:
        nonlocal channel_info
        if isinstance(node, list):
            for item in node:
                _walk(item)
            return
        if not isinstance(node, dict):
            return

        # Detect channel info blocks matching the creator's channel ID (never video objects!)
        if (
            "channelId" in node
            and "videoId" not in node
            and "externalVideoId" not in node
            and ("title" in node or "name" in node)
        ):
            cid = str(node["channelId"])
            if cid.startswith("UC") and (
                expected_youtube_channel_id is None or cid == expected_youtube_channel_id
            ):
                cname = node.get("title") or node.get("name")
                if isinstance(cname, dict):
                    cname = cname.get("simpleText") or ""
                if isinstance(cname, str) and cname.strip():
                    thumbs = (node.get("thumbnailDetails") or {}).get("thumbnails") or []
                    avatar = (
                        thumbs[-1].get("url")
                        if isinstance(thumbs, list) and thumbs and isinstance(thumbs[-1], dict)
                        else None
                    )
                    metric_obj = node.get("metric") if isinstance(node.get("metric"), dict) else {}
                    channel_info = NormalizedChannel(
                        channel_id=channel_id,
                        youtube_channel_id=cid,
                        name=cname.strip(),
                        handle=node.get("channelHandle")
                        if isinstance(node.get("channelHandle"), str)
                        else None,
                        avatar_url=avatar,
                        subscriber_count=_safe_int(
                            node.get("subscriberCount") or metric_obj.get("subscriberCount")
                        ),
                        total_views=_safe_int(node.get("viewCount") or metric_obj.get("viewCount")),
                    )

        # Creator video object
        if ("videoId" in node or "externalVideoId" in node) and (
            "publicMetrics" in node or "metrics" in node or "timePublishedSeconds" in node
        ):
            parsed = _parse_creator_video_object(node, channel_id)
            if parsed:
                _merge_video(parsed)

        for value in node.values():
            if isinstance(value, (dict, list)):
                _walk(value)

    # Pass 1: Extract list_creator_videos / get_creator_videos / dashboard metadata first
    for payload in payloads:
        if "results" not in payload:
            _walk(payload)

    # Pass 2: Merge yta_web/join analytics tables & daily timelines on top
    for payload in payloads:
        if isinstance(payload.get("results"), list):
            _parse_yta_join(payload)

    return channel_info, list(video_map.values()), list(daily_map.values())


def extract_scheduled_videos_from_payloads(
    payloads: list[dict[str, Any]],
    channel_id: str,
    *,
    now_ts: float | None = None,
) -> list[NormalizedScheduledVideo]:
    """Extract scheduled (queued) uploads from YouTube Studio list_creator_videos payloads."""
    scheduled_map: dict[str, NormalizedScheduledVideo] = {}
    cutoff_ts = (now_ts if now_ts is not None else datetime.now(timezone.utc).timestamp()) - 300.0

    def _walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                _walk(item)
            return
        if not isinstance(node, dict):
            return

        vid = node.get("videoId") or node.get("externalVideoId")
        spd = node.get("scheduledPublishingDetails")
        privacy = str(node.get("privacy") or "").upper()
        if (
            isinstance(vid, str)
            and 8 <= len(vid) <= 16
            and isinstance(spd, dict)
            and privacy != "VIDEO_PRIVACY_PUBLIC"
        ):
            entries = spd.get("scheduledPublishings") or []
            best_iso: str | None = None
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                status = str(entry.get("status") or "").upper()
                if status and any(bad in status for bad in ("CANCEL", "FAIL", "COMPLETE", "DONE")):
                    continue
                raw_sec = entry.get("scheduledTimeSeconds")
                ts_sec = _safe_int(raw_sec)
                if ts_sec is None or ts_sec < cutoff_ts:
                    continue
                ts_iso = _epoch_to_iso(raw_sec)
                if ts_iso:
                    best_iso = ts_iso
                    break

            if best_iso:
                title_raw = node.get("title") or node.get("videoTitle")
                if isinstance(title_raw, dict):
                    title_raw = title_raw.get("simpleText")
                title = title_raw.strip() if isinstance(title_raw, str) and title_raw.strip() else vid
                duration = _safe_int(node.get("lengthSeconds") or node.get("durationSeconds"))
                thumbs = (node.get("thumbnailDetails") or {}).get("thumbnails") or []
                thumb_url = (
                    thumbs[-1].get("url")
                    if isinstance(thumbs, list) and thumbs and isinstance(thumbs[-1], dict)
                    else f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
                )
                shorts_obj = node.get("shorts") or node.get("publicShorts") or {}
                is_short = (
                    bool(node.get("isShort"))
                    or bool(isinstance(shorts_obj, dict) and shorts_obj.get("isShortsRenderable"))
                    or "#shorts" in title.lower()
                    or (duration is not None and 0 < duration <= 60)
                )
                scheduled_map[vid] = NormalizedScheduledVideo(
                    video_id=vid,
                    channel_id=channel_id,
                    title=title,
                    scheduled_for=best_iso,
                    thumbnail_url=thumb_url,
                    duration_seconds=duration,
                    content_type="short" if is_short else "long_form",
                )

        for value in node.values():
            if isinstance(value, (dict, list)):
                _walk(value)

    for payload in payloads:
        if "results" not in payload:
            _walk(payload)

    return sorted(scheduled_map.values(), key=lambda x: x.scheduled_for)


def _parse_compact_number(val: str | None) -> float | None:
    """Parse Studio UI metric strings like '1.8k', '14.2M', '4.0', '+12', '56.4%'."""
    if not val:
        return None
    s = val.strip().replace(",", "").replace("%", "").replace("+", "")
    if s in ("", "-", "--", "—", "N/A", "Not enough data"):
        return None
    mult = 1.0
    low = s.lower()
    if low.endswith("k"):
        mult = 1_000.0
        s = s[:-1]
    elif low.endswith("m"):
        mult = 1_000_000.0
        s = s[:-1]
    elif low.endswith("b"):
        mult = 1_000_000_000.0
        s = s[:-1]
    try:
        return float(s) * mult
    except ValueError:
        return None


def _parse_duration_str(val: str | None) -> float | None:
    if not val or ":" not in val:
        return None
    parts = val.strip().split(":")
    try:
        nums = [int(p) for p in parts]
    except ValueError:
        return None
    if len(nums) == 3:
        return float(nums[0] * 3600 + nums[1] * 60 + nums[2])
    if len(nums) == 2:
        return float(nums[0] * 60 + nums[1])
    return None


def _downsample_history_points(
    data_points: list[dict[str, Any]], max_points: int = 36
) -> list[tuple[str, int]]:
    """Convert Studio lineChartViewModel dataPoints (epoch ms, cumulative views) into clean snapshots."""
    cleaned: list[tuple[float, int]] = []
    for pt in data_points:
        if not isinstance(pt, dict):
            continue
        dom = _safe_float(pt.get("domain"))
        meas = _safe_float(pt.get("measure"))
        if dom is None or meas is None or dom <= 0:
            continue
        sec = dom / 1000.0 if dom > 1e11 else dom
        cleaned.append((sec, int(round(meas))))

    if not cleaned:
        return []
    cleaned.sort(key=lambda item: item[0])

    if len(cleaned) <= max_points:
        chosen = cleaned
    else:
        start_sec = cleaned[0][0]
        selected_indices: set[int] = {0, len(cleaned) - 1}
        # Pin exact milestone hours (1h, 6h, 12h, 24h, 48h) when covered by the curve
        for target_h in (1.0, 6.0, 12.0, 24.0, 48.0):
            target_sec = start_sec + target_h * 3600.0
            if cleaned[-1][0] >= target_sec - 1800.0:
                best_idx = min(
                    range(len(cleaned)),
                    key=lambda idx: abs(cleaned[idx][0] - target_sec),
                )
                selected_indices.add(best_idx)
        # Fill remaining budget evenly across timeline
        remaining = max(2, max_points - len(selected_indices))
        step = (len(cleaned) - 1) / remaining
        for i in range(remaining + 1):
            selected_indices.add(round(i * step))
        chosen = [cleaned[i] for i in sorted(selected_indices)]

    result: list[tuple[str, int]] = []
    for sec, views in chosen:
        try:
            ts_iso = (
                datetime.fromtimestamp(sec, tz=timezone.utc)
                .replace(microsecond=0)
                .isoformat()
            )
            result.append((ts_iso, views))
        except (OverflowError, OSError, ValueError):
            continue
    return result


def extract_video_hub_overview(
    browse_payload: dict[str, Any],
    video_id: str,
    channel_id: str,
) -> NormalizedVideo:
    """Parse per-video Studio /analytics/hub_overview browse JSON for deep metrics & historical curve."""
    views: int | None = None
    watch_hours: float | None = None
    subs_gained: int | None = None
    rt_60m: int | None = None
    rt_48h: int | None = None
    viewed_pct: float | None = None
    swiped_away_pct: float | None = None
    likes: int | None = None
    impressions: int | None = None
    ctr_pct: float | None = None
    avd_seconds: float | None = None
    avg_pct_viewed: float | None = None
    historical_snapshots: list[tuple[str, int]] = []

    def _walk_metrics(node: Any, out: list[tuple[str | None, str | None, str | None]]) -> None:
        if isinstance(node, dict):
            if "simpleMetricViewModel" in node and isinstance(node["simpleMetricViewModel"], dict):
                sm = node["simpleMetricViewModel"]
                out.append(
                    (
                        (sm.get("title") or {}).get("content"),
                        (sm.get("value") or {}).get("content"),
                        (sm.get("subtitle") or {}).get("content"),
                    )
                )
            for v in node.values():
                if isinstance(v, (dict, list)):
                    _walk_metrics(v, out)
        elif isinstance(node, list):
            for item in node:
                if isinstance(item, (dict, list)):
                    _walk_metrics(item, out)

    def _walk_cards(node: Any) -> None:
        nonlocal views, watch_hours, subs_gained, rt_60m, rt_48h
        nonlocal viewed_pct, swiped_away_pct, likes, impressions, ctr_pct
        nonlocal avd_seconds, avg_pct_viewed, historical_snapshots

        if isinstance(node, list):
            for item in node:
                _walk_cards(item)
            return
        if not isinstance(node, dict):
            return

        # Historical cumulative views chart (minute/hour points from publish to now)
        if "lineChartViewModel" in node and isinstance(node["lineChartViewModel"], dict):
            series_list = node["lineChartViewModel"].get("series") or []
            for series in series_list:
                if not isinstance(series, dict):
                    continue
                label = str(series.get("label") or "").strip().lower()
                pts = series.get("dataPoints") or []
                if label == "views" and isinstance(pts, list) and len(pts) >= 2:
                    snaps = _downsample_history_points(pts)
                    if len(snaps) > len(historical_snapshots):
                        historical_snapshots = snaps
                        if snaps:
                            views = max(views or 0, snaps[-1][1])

        if "cardViewModel" in node and isinstance(node["cardViewModel"], dict):
            card = node["cardViewModel"]
            tc = card.get("topContent") or {}
            headline = ""
            if isinstance(tc.get("sectionHeaderViewModel"), dict):
                headline = str(
                    ((tc["sectionHeaderViewModel"].get("headline") or {}).get("content") or "")
                ).strip()
            hl_low = headline.lower()
            metrics: list[tuple[str | None, str | None, str | None]] = []
            _walk_metrics(card.get("bodyContent"), metrics)

            if hl_low == "watch time (hours)" and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    watch_hours = round(val, 2)
            elif hl_low == "subscribers" and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    subs_gained = int(round(val))
            elif "60-minute views" in hl_low and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    rt_60m = int(round(val))
            elif "48-hour views" in hl_low and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    rt_48h = int(round(val))
            elif hl_low == "likes" and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    likes = int(round(val))
            elif hl_low == "impressions" and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    impressions = int(round(val))
            elif "click-through rate" in hl_low and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    ctr_pct = round(val, 2)
            elif "how viewers engaged" in hl_low or "viewed vs" in hl_low:
                for _t, v_str, sub in metrics:
                    sub_low = (sub or "").lower()
                    num = _parse_compact_number(v_str)
                    if num is None:
                        continue
                    if "stayed to watch" in sub_low or "viewed" in sub_low:
                        viewed_pct = round(num, 2)
                    elif "swiped away" in sub_low:
                        swiped_away_pct = round(num, 2)
            elif "audience retention" in hl_low:
                for title_s, v_str, sub in metrics:
                    label_low = f"{title_s or ''} {sub or ''}".lower()
                    if "average view duration" in label_low or (v_str and ":" in v_str):
                        dur = _parse_duration_str(v_str)
                        if dur is not None:
                            avd_seconds = dur
                    elif "average percentage viewed" in label_low or (v_str and "%" in v_str):
                        pct = _parse_compact_number(v_str)
                        if pct is not None:
                            avg_pct_viewed = round(pct, 2)
            elif hl_low == "views" and metrics:
                val = _parse_compact_number(metrics[0][1])
                if val is not None:
                    views = max(views or 0, int(round(val)))

        for value in node.values():
            if isinstance(value, (dict, list)):
                _walk_cards(value)

    _walk_cards(browse_payload)

    return NormalizedVideo(
        video_id=video_id,
        channel_id=channel_id,
        title="",
        views=views,
        watch_time_hours=watch_hours,
        subs_gained=subs_gained,
        realtime_views_60m=rt_60m,
        realtime_views_48h=rt_48h,
        viewed_pct=viewed_pct,
        swiped_away_pct=swiped_away_pct,
        likes=likes,
        impressions=impressions,
        ctr_pct=ctr_pct,
        avd_seconds=avd_seconds,
        avg_pct_viewed=avg_pct_viewed,
        historical_snapshots=historical_snapshots,
    )


def _build_explore_url(uc_channel_id: str, time_period: str = "lifetime") -> str:
    params = [
        ("entity_type", "CHANNEL"),
        ("entity_id", uc_channel_id),
        ("time_period", time_period),
        ("explore_type", "TABLE_AND_CHART"),
        ("metric", "VIEWS"),
        ("granularity", "DAY"),
        ("t_metrics", "VIEWS"),
        ("t_metrics", "ENGAGED_VIEWS"),
        ("t_metrics", "WATCH_TIME"),
        ("t_metrics", "SUBSCRIBERS_NET_CHANGE"),
        ("t_metrics", "VIDEO_THUMBNAIL_IMPRESSIONS"),
        ("t_metrics", "VIDEO_THUMBNAIL_IMPRESSIONS_VTR"),
        ("t_metrics", "AVERAGE_WATCH_TIME"),
        ("t_metrics", "AVERAGE_WATCH_PERCENTAGE"),
        ("t_metrics", "LIKES"),
        ("t_metrics", "COMMENTS"),
        ("t_metrics", "SHARES"),
        ("dimension", "VIDEO"),
        ("o_column", "VIEWS"),
        ("o_direction", "ANALYTICS_ORDER_DIRECTION_DESC"),
    ]
    return (
        f"https://studio.youtube.com/channel/{uc_channel_id}"
        f"/analytics/tab-overview/period-default/explore?{urlencode(params)}"
    )


_YOUTUBEI_CLIENT_VERSION = "1.20261201.09.00"
_YOUTUBEI_ORIGIN = "https://studio.youtube.com"
_BLOCKED_RESOURCE_TYPES = frozenset({"image", "media", "font"})
_BLOCKED_URL_FRAGMENTS = (
    "doubleclick.net",
    "googlesyndication.com",
    "google-analytics.com",
    "googletagmanager.com",
)
_STORAGE_STATE_MIN_AGE_SEC = 900.0  # 15 minutes


def _encode_varint(n: int) -> bytes:
    out = bytearray()
    while True:
        byte = n & 0x7F
        n >>= 7
        if n:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def _encode_delegation_context(uc_channel_id: str) -> str:
    """Encode YouTube Studio protobuf delegation context for a UC... channel ID."""
    raw = uc_channel_id.encode("utf-8")
    pb = b"\x12" + _encode_varint(len(raw)) + raw + b"\x2a\x02\x08\x08"
    return base64.b64encode(pb).decode("ascii")


def _encode_hub_overview_params(video_id: str) -> str:
    """Encode FEanalytics_hub_video_overview protobuf browse params for a video ID."""
    raw = video_id.encode("utf-8")
    inner = b"\x0a" + _encode_varint(len(raw)) + raw
    mid = b"\x0a" + _encode_varint(len(inner)) + inner
    pb = b"\xc2\x0c" + _encode_varint(len(mid)) + mid
    return base64.b64encode(pb).decode("ascii")


def _build_sapisidhash_header(
    cookies: dict[str, str],
    origin: str = _YOUTUBEI_ORIGIN,
    *,
    now_ts: int | None = None,
) -> str | None:
    """Compute YouTube Studio SAPISIDHASH Authorization header from session cookies."""
    ts = int(now_ts if now_ts is not None else time.time())
    parts: list[str] = []
    sapisid = cookies.get("SAPISID") or cookies.get("__Secure-3PAPISID")
    if sapisid:
        digest = hashlib.sha1(f"{ts} {sapisid} {origin}".encode("utf-8")).hexdigest()
        parts.append(f"SAPISIDHASH {ts}_{digest}")
    p1 = cookies.get("__Secure-1PAPISID")
    if p1:
        digest = hashlib.sha1(f"{ts} {p1} {origin}".encode("utf-8")).hexdigest()
        parts.append(f"SAPISID1PHASH {ts}_{digest}")
    p3 = cookies.get("__Secure-3PAPISID")
    if p3:
        digest = hashlib.sha1(f"{ts} {p3} {origin}".encode("utf-8")).hexdigest()
        parts.append(f"SAPISID3PHASH {ts}_{digest}")
    return " ".join(parts) if parts else None


def _load_youtube_cookies_from_session(session_path: Path) -> dict[str, str]:
    """Load non-expired youtube.com cookies from a Playwright storage_state JSON file."""
    try:
        state = json.loads(session_path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    now_ts = time.time()
    cookies: dict[str, str] = {}
    for c in state.get("cookies", []):
        if not isinstance(c, dict):
            continue
        domain = str(c.get("domain") or "").lower()
        if not (domain == "youtube.com" or domain.endswith(".youtube.com")):
            continue
        expires = c.get("expires")
        if isinstance(expires, (int, float)) and expires > 0 and expires < now_ts:
            continue
        name = c.get("name")
        value = c.get("value")
        if isinstance(name, str) and name and isinstance(value, str):
            cookies[name] = value
    return cookies


def _build_youtubei_headers_and_context(
    uc_channel_id: str,
    cookies: dict[str, str],
) -> tuple[dict[str, str], dict[str, Any]] | None:
    auth_header = _build_sapisidhash_header(cookies)
    if not auth_header:
        return None
    deleg = _encode_delegation_context(uc_channel_id)
    headers = {
        "Authorization": auth_header,
        "Content-Type": "application/json",
        "Origin": _YOUTUBEI_ORIGIN,
        "Referer": f"{_YOUTUBEI_ORIGIN}/channel/{uc_channel_id}",
        "User-Agent": MODERN_CHROME_UA,
        "X-Goog-AuthUser": "0",
        "X-Origin": _YOUTUBEI_ORIGIN,
        "X-YouTube-Client-Name": "62",
        "X-YouTube-Client-Version": _YOUTUBEI_CLIENT_VERSION,
        "X-YouTube-Delegation-Context": deleg,
    }
    ctx = {
        "client": {
            "clientName": 62,
            "clientVersion": _YOUTUBEI_CLIENT_VERSION,
            "hl": "en",
            "gl": "US",
        },
        "user": {
            "delegationContext": {
                "externalChannelId": uc_channel_id,
                "roleType": {"channelRoleType": "CREATOR_CHANNEL_ROLE_TYPE_OWNER"},
            },
            "serializedDelegationContext": deleg,
        },
    }
    return headers, ctx


_LIST_VIDEOS_MASK: dict[str, Any] = {
    "channelId": True,
    "videoId": True,
    "lengthSeconds": True,
    "videoDurationMs": True,
    "title": True,
    "description": True,
    "thumbnailDetails": {"all": True},
    "timeCreatedSeconds": True,
    "timePublishedSeconds": True,
    "privacy": True,
    "status": True,
    "draftStatus": True,
    "contentType": True,
    "publicShorts": {"all": True},
    "publicMetrics": {"all": True},
    "scheduledPublishingDetails": {"all": True},
}


def _build_list_videos_payload(
    ctx: dict[str, Any],
    uc_channel_id: str,
    *,
    shorts: bool,
    page_size: int = 50,
) -> dict[str, Any]:
    if shorts:
        filt = {
            "and": {
                "operands": [
                    {"channelIdIs": {"value": uc_channel_id}},
                    {"contentTypeIs": {"value": "CREATOR_CONTENT_TYPE_SHORTS"}},
                ]
            }
        }
    else:
        filt = {
            "and": {
                "operands": [
                    {"channelIdIs": {"value": uc_channel_id}},
                    {
                        "and": {
                            "operands": [
                                {"videoOriginIs": {"value": "VIDEO_ORIGIN_UPLOAD"}},
                                {
                                    "not": {
                                        "operand": {
                                            "contentTypeIs": {
                                                "value": "CREATOR_CONTENT_TYPE_SHORTS"
                                            }
                                        }
                                    }
                                },
                            ]
                        }
                    },
                ]
            }
        }
    return {
        "context": ctx,
        "filter": filt,
        "order": "VIDEO_ORDER_DISPLAY_TIME_DESC",
        "pageSize": page_size,
        "mask": _LIST_VIDEOS_MASK,
    }


def _build_yta_join_payload(
    ctx: dict[str, Any],
    uc_channel_id: str,
    *,
    now: datetime | None = None,
) -> dict[str, Any]:
    ref_date = (now or datetime.now(timezone.utc)).date()
    start_4w = int((ref_date - timedelta(days=28)).strftime("%Y%m%d"))
    end_excl = int((ref_date + timedelta(days=1)).strftime("%Y%m%d"))
    return {
        "context": ctx,
        "nodes": [
            {
                "key": "1__TOTALS_TIMELINE_QUERY_KEY",
                "value": {
                    "query": {
                        "dimensions": [{"type": "DAY"}],
                        "metrics": [
                            {"type": "EXTERNAL_VIEWS"},
                            {"type": "EXTERNAL_WATCH_TIME"},
                            {"type": "SUBSCRIBERS_NET_CHANGE"},
                        ],
                        "restricts": [{"dimension": {"type": "USER"}, "inValues": [uc_channel_id]}],
                        "orders": [
                            {"dimension": {"type": "DAY"}, "direction": "ANALYTICS_ORDER_DIRECTION_ASC"}
                        ],
                        "timeRange": {
                            "dateIdRange": {"inclusiveStart": start_4w, "exclusiveEnd": end_excl}
                        },
                        "currency": "USD",
                        "returnDataInNewFormat": True,
                        "limitedToBatchedData": False,
                    }
                },
            },
            {
                "key": "2__TOP_ENTITIES_TABLE_QUERY_KEY",
                "value": {
                    "query": {
                        "dimensions": [{"type": "VIDEO"}],
                        "metrics": [
                            {"type": "EXTERNAL_VIEWS"},
                            {"type": "ENGAGED_VIEWS"},
                            {"type": "EXTERNAL_WATCH_TIME"},
                            {"type": "SUBSCRIBERS_NET_CHANGE"},
                            {"type": "VIDEO_THUMBNAIL_IMPRESSIONS"},
                            {"type": "VIDEO_THUMBNAIL_IMPRESSIONS_VTR"},
                            {"type": "AVERAGE_WATCH_TIME"},
                            {"type": "AVERAGE_WATCH_PERCENTAGE"},
                            {"type": "COMMENTS"},
                        ],
                        "restricts": [{"dimension": {"type": "USER"}, "inValues": [uc_channel_id]}],
                        "orders": [
                            {
                                "metric": {"type": "EXTERNAL_VIEWS"},
                                "direction": "ANALYTICS_ORDER_DIRECTION_DESC",
                            }
                        ],
                        "timeRange": {
                            "dateIdRange": {"inclusiveStart": 20050101, "exclusiveEnd": end_excl}
                        },
                        "currency": "USD",
                        "returnDataInNewFormat": True,
                        "limitedToBatchedData": False,
                    }
                },
            },
        ],
    }


def _select_recent_hub_video_ids(
    prelim_videos: list[NormalizedVideo],
    *,
    tier: str,
    target_video_ids: list[str] | None = None,
    now_utc: datetime | None = None,
) -> list[str]:
    max_age_h = 24.0 if tier == "live_pulse" else 48.0
    max_hub_videos = 4 if tier == "live_pulse" else 12
    ref = now_utc or datetime.now(timezone.utc)
    recent_ids: list[str] = []
    for pv in sorted(prelim_videos, key=lambda x: x.published_at or "", reverse=True):
        if pv.published_at:
            try:
                dt = datetime.fromisoformat(pv.published_at.replace("Z", "+00:00"))
                if (ref - dt).total_seconds() / 3600.0 <= max_age_h:
                    recent_ids.append(pv.video_id)
            except ValueError:
                pass
    if target_video_ids:
        for tid in target_video_ids:
            if tid not in recent_ids:
                recent_ids.append(tid)
    return recent_ids[:max_hub_videos]


def _merge_hub_videos(
    videos: list[NormalizedVideo],
    hub_videos: dict[str, NormalizedVideo],
) -> None:
    if not hub_videos:
        return
    by_vid = {v.video_id: v for v in videos}
    for vid, hv in hub_videos.items():
        target = by_vid.get(vid)
        if target is None:
            videos.append(hv)
            by_vid[vid] = hv
            continue
        if hv.views is not None and (target.views is None or hv.views > target.views):
            target.views = hv.views
        for attr in (
            "watch_time_hours",
            "subs_gained",
            "realtime_views_60m",
            "realtime_views_48h",
            "viewed_pct",
            "swiped_away_pct",
            "likes",
            "impressions",
            "ctr_pct",
            "avd_seconds",
            "avg_pct_viewed",
        ):
            val = getattr(hv, attr)
            if val is not None:
                setattr(target, attr, val)
        if hv.historical_snapshots:
            target.historical_snapshots = hv.historical_snapshots


async def _attach_asset_blocker(context: Any) -> None:
    """Abort non-essential heavy assets (images, fonts, media, ads) to cut Chromium CPU usage."""
    async def _route_handler(route: Any) -> None:
        req = route.request
        if req.resource_type in _BLOCKED_RESOURCE_TYPES or any(
            frag in req.url for frag in _BLOCKED_URL_FRAGMENTS
        ):
            await route.abort()
        else:
            await route.continue_()

    await context.route("**/*", _route_handler)


class StudioSessionProvider(DataProvider):
    """Read-only YouTube Studio provider: direct youtubei/v1 HTTP with Playwright fallback."""

    name = "studio_session"
    read_only = True

    def __init__(
        self,
        *,
        data_dir: Path | None = None,
        timeout_ms: int = 35000,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.data_dir = data_dir
        self.timeout_ms = timeout_ms
        self._transport = transport

    async def _dismiss_browser_interstitial_if_present(self, page: Any) -> None:
        try:
            skip = page.locator("text=SKIP TO YOUTUBE STUDIO")
            if await skip.count() > 0:
                await skip.first.click()
                await page.wait_for_timeout(2500)
        except Exception:
            pass

    async def _goto_and_wait_for_api(
        self,
        page: Any,
        url: str,
        api_marker: str,
        *,
        settle_ms: int = 600,
    ) -> bool:
        """Navigate and wait for a matching 200 youtubei/v1 response instead of blind sleeping."""
        expect_timeout = min(self.timeout_ms, 18000)
        try:
            async with page.expect_response(
                lambda r: api_marker in r.url and r.status == 200,
                timeout=expect_timeout,
            ):
                await page.goto(url, wait_until="domcontentloaded", timeout=self.timeout_ms)
            if settle_ms > 0:
                await page.wait_for_timeout(settle_ms)
            return True
        except Exception:
            # Page may still have loaded or redirected; let caller inspect state/warnings
            return False

    async def _fetch_channel_data_http(
        self,
        channel: dict[str, Any],
        session_path: Path,
        *,
        tier: str,
        target_video_ids: list[str] | None = None,
    ) -> ProviderSyncResult | None:
        """Fast path: call Studio youtubei/v1 endpoints directly via httpx (no Chromium)."""
        uc_id = channel.get("youtube_channel_id")
        if not uc_id or not str(uc_id).startswith("UC"):
            return None
        uc_id = str(uc_id)

        cookies = _load_youtube_cookies_from_session(session_path)
        built = _build_youtubei_headers_and_context(uc_id, cookies)
        if built is None:
            return None
        headers, ctx = built

        warnings: list[str] = []
        captured_payloads: list[dict[str, Any]] = []
        list_videos_ok = 0

        try:
            async with httpx.AsyncClient(
                cookies=cookies,
                timeout=httpx.Timeout(20.0, connect=10.0),
                http2=False,
            ) as client:
                coros: list[Any] = [
                    client.post(
                        f"{_YOUTUBEI_ORIGIN}/youtubei/v1/creator/list_creator_videos?alt=json",
                        headers=headers,
                        json=_build_list_videos_payload(ctx, uc_id, shorts=True),
                    ),
                    client.post(
                        f"{_YOUTUBEI_ORIGIN}/youtubei/v1/creator/list_creator_videos?alt=json",
                        headers=headers,
                        json=_build_list_videos_payload(ctx, uc_id, shorts=False),
                    ),
                    client.post(
                        f"{_YOUTUBEI_ORIGIN}/youtubei/v1/creator/get_creator_channels?alt=json",
                        headers=headers,
                        json={
                            "context": ctx,
                            "channelIds": [uc_id],
                            "mask": {
                                "channelId": True,
                                "title": True,
                                "metric": {"all": True},
                                "thumbnailDetails": {"all": True},
                                "channelHandle": True,
                            },
                        },
                    ),
                ]
                include_yta = tier in ("manual", "deep_studio", "historical")
                if include_yta:
                    coros.append(
                        client.post(
                            f"{_YOUTUBEI_ORIGIN}/youtubei/v1/yta_web/join?alt=json",
                            headers=headers,
                            json=_build_yta_join_payload(ctx, uc_id),
                        )
                    )

                responses = await asyncio.gather(*coros, return_exceptions=True)

                for idx, resp in enumerate(responses):
                    if isinstance(resp, Exception):
                        logger.debug("Direct youtubei request %d error: %s", idx, resp)
                        continue
                    if resp.status_code in (401, 403):
                        logger.info(
                            "Direct youtubei HTTP returned %d for %s; falling back to Playwright",
                            resp.status_code,
                            channel["id"],
                        )
                        return None
                    if resp.status_code != 200:
                        logger.debug(
                            "Direct youtubei request %d returned HTTP %d", idx, resp.status_code
                        )
                        continue
                    try:
                        data = resp.json()
                    except Exception:
                        continue
                    if isinstance(data, dict):
                        err_code = (data.get("error") or {}).get("code")
                        if err_code in (401, 403):
                            return None
                        captured_payloads.append(data)
                        if idx in (0, 1):
                            list_videos_ok += 1

                if list_videos_ok == 0:
                    return None

                resolved_channel, videos, daily_metrics = extract_studio_metrics_from_payloads(
                    captured_payloads,
                    channel["id"],
                    expected_youtube_channel_id=uc_id,
                )
                # Drop dateless stub rows emitted only by yta_web/join for ancient videos outside list_creator_videos
                videos = [
                    v
                    for v in videos
                    if not (v.published_at is None and (not v.title or v.title == v.video_id))
                ]
                scheduled_videos = extract_scheduled_videos_from_payloads(
                    captured_payloads, channel["id"]
                )

                hub_videos: dict[str, NormalizedVideo] = {}
                if tier in ("manual", "deep_studio", "live_pulse"):
                    fetched_id_set = {v.video_id for v in videos}
                    # When both Shorts + Uploads lists succeeded, don't resurrect deleted DB videos via hub_overview
                    safe_target_ids = (
                        [tid for tid in target_video_ids if tid in fetched_id_set]
                        if (target_video_ids and list_videos_ok == 2)
                        else target_video_ids
                    )
                    hub_ids = _select_recent_hub_video_ids(
                        videos, tier=tier, target_video_ids=safe_target_ids
                    )
                    if hub_ids:
                        sem = asyncio.Semaphore(4)

                        async def _fetch_hub(vid: str) -> tuple[str, NormalizedVideo | None]:
                            async with sem:
                                try:
                                    r = await client.post(
                                        f"{_YOUTUBEI_ORIGIN}/youtubei/v1/browse?prettyPrint=false",
                                        headers=headers,
                                        json={
                                            "context": ctx,
                                            "browseId": "FEanalytics_hub_video_overview",
                                            "params": _encode_hub_overview_params(vid),
                                        },
                                    )
                                    if r.status_code == 200:
                                        d = r.json()
                                        if isinstance(d, dict):
                                            return vid, extract_video_hub_overview(
                                                d, vid, channel["id"]
                                            )
                                except Exception as hub_exc:
                                    warnings.append(f"Deep video HTTP warning ({vid}): {hub_exc}")
                                return vid, None

                        hub_results = await asyncio.gather(*[_fetch_hub(v) for v in hub_ids])
                        for vid, hv in hub_results:
                            if hv is not None:
                                hub_videos[vid] = hv

                _merge_hub_videos(videos, hub_videos)

                if not videos:
                    # Let Playwright verify whether the session was silently redirected
                    return None

                if resolved_channel is None:
                    resolved_channel = NormalizedChannel(
                        channel_id=channel["id"],
                        name=channel["name"],
                        youtube_channel_id=uc_id,
                    )

                return ProviderSyncResult(
                    provider=self.name,
                    channel=resolved_channel,
                    videos=videos,
                    scheduled_videos=scheduled_videos,
                    scheduled_videos_fetched=(list_videos_ok == 2),
                    daily_metrics=daily_metrics,
                    warnings=warnings,
                )
        except Exception as exc:
            logger.info(
                "Direct youtubei HTTP sync failed for %s (%s); falling back to Playwright",
                channel["id"],
                exc,
            )
            return None

    async def _fetch_single_video_deep_http(
        self,
        channel: dict[str, Any],
        session_path: Path,
        video_id: str,
    ) -> ProviderSyncResult | None:
        uc_id = channel.get("youtube_channel_id")
        if not uc_id or not str(uc_id).startswith("UC"):
            return None
        cookies = _load_youtube_cookies_from_session(session_path)
        built = _build_youtubei_headers_and_context(str(uc_id), cookies)
        if built is None:
            return None
        headers, ctx = built
        try:
            async with httpx.AsyncClient(
                cookies=cookies,
                timeout=httpx.Timeout(15.0, connect=8.0),
                http2=False,
            ) as client:
                r = await client.post(
                    f"{_YOUTUBEI_ORIGIN}/youtubei/v1/browse?prettyPrint=false",
                    headers=headers,
                    json={
                        "context": ctx,
                        "browseId": "FEanalytics_hub_video_overview",
                        "params": _encode_hub_overview_params(video_id),
                    },
                )
                if r.status_code != 200:
                    return None
                data = r.json()
                if not isinstance(data, dict) or (data.get("error") or {}).get("code"):
                    return None
                hv = extract_video_hub_overview(data, video_id, channel["id"])
                return ProviderSyncResult(provider=self.name, videos=[hv])
        except Exception:
            return None

    async def find_deleted_video_ids(
        self,
        channel: dict[str, Any],
        candidate_video_ids: list[str],
    ) -> list[str]:
        """Verify candidate video IDs via creator/get_creator_videos; return confirmed deleted IDs."""
        candidates = [vid for vid in dict.fromkeys(candidate_video_ids) if vid]
        if not candidates:
            return []
        session_path_raw = channel.get("studio_session_path")
        uc_id = channel.get("youtube_channel_id")
        if not session_path_raw or not uc_id or not str(uc_id).startswith("UC"):
            return []
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            return []
        cookies = _load_youtube_cookies_from_session(session_path)
        built = _build_youtubei_headers_and_context(str(uc_id), cookies)
        if built is None:
            return []
        headers, ctx = built

        deleted: list[str] = []
        try:
            async with httpx.AsyncClient(
                cookies=cookies,
                timeout=httpx.Timeout(15.0, connect=8.0),
                http2=False,
            ) as client:
                for start in range(0, len(candidates), 50):
                    batch = candidates[start : start + 50]
                    r = await client.post(
                        f"{_YOUTUBEI_ORIGIN}/youtubei/v1/creator/get_creator_videos?alt=json",
                        headers=headers,
                        json={
                            "context": ctx,
                            "videoIds": batch,
                            "mask": {"videoId": True, "status": True, "privacy": True},
                        },
                    )
                    if r.status_code != 200:
                        return []
                    data = r.json()
                    if not isinstance(data, dict) or (data.get("error") or {}).get("code"):
                        return []
                    alive_ids: set[str] = set()
                    for v in data.get("videos") or []:
                        if not isinstance(v, dict):
                            continue
                        vid = v.get("videoId")
                        status = str(v.get("status") or "").upper()
                        if isinstance(vid, str) and "DELETED" not in status:
                            alive_ids.add(vid)
                    for vid in batch:
                        if vid not in alive_ids:
                            deleted.append(vid)
        except Exception as exc:
            logger.debug("Deleted-video verification skipped for %s: %s", channel.get("id"), exc)
            return []
        return deleted

    async def fetch_live_pulse_http(
        self,
        channel: dict[str, Any],
        video_ids: list[str] | None = None,
    ) -> dict[str, Any] | None:
        """Lightweight live metrics pulse via direct youtubei/v1 HTTP (no Chromium/yta/browse).

        Runs up to 2 parallel POSTs:
        1. creator/get_creator_channels?alt=json (exact subscriber_count, total_views)
        2. creator/get_creator_videos?alt=json for up to 15 recent video_ids (views, likes, comments)
        Returns None on missing session/UC id or HTTP 401/403 so caller can fall back.
        Raises RateLimitError on HTTP 429.
        """
        session_path_raw = channel.get("studio_session_path")
        uc_id = channel.get("youtube_channel_id")
        if not session_path_raw or not uc_id or not str(uc_id).startswith("UC"):
            return None
        uc_id = str(uc_id)

        try:
            session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        except ValueError:
            return None
        if not session_path.exists():
            return None

        cookies = _load_youtube_cookies_from_session(session_path)
        built = _build_youtubei_headers_and_context(uc_id, cookies)
        if built is None:
            return None
        headers, ctx = built

        target_ids = [vid for vid in dict.fromkeys(video_ids or []) if vid][:15]

        try:
            async with httpx.AsyncClient(
                cookies=cookies,
                timeout=httpx.Timeout(10.0, connect=5.0),
                http2=False,
                transport=self._transport,
            ) as client:
                coros: list[Any] = [
                    client.post(
                        f"{_YOUTUBEI_ORIGIN}/youtubei/v1/creator/get_creator_channels?alt=json",
                        headers=headers,
                        json={
                            "context": ctx,
                            "channelIds": [uc_id],
                            "mask": {
                                "channelId": True,
                                "title": True,
                                "metric": {"all": True},
                                "thumbnailDetails": {"all": True},
                                "channelHandle": True,
                            },
                        },
                    )
                ]
                if target_ids:
                    coros.append(
                        client.post(
                            f"{_YOUTUBEI_ORIGIN}/youtubei/v1/creator/get_creator_videos?alt=json",
                            headers=headers,
                            json={
                                "context": ctx,
                                "videoIds": target_ids,
                                "mask": {
                                    "videoId": True,
                                    "publicMetrics": {"all": True},
                                },
                            },
                        )
                    )

                responses = await asyncio.gather(*coros, return_exceptions=True)

            captured_payloads: list[dict[str, Any]] = []
            ok_count = 0
            for resp in responses:
                if isinstance(resp, Exception):
                    logger.debug("Live pulse youtubei request error: %s", resp)
                    continue
                if resp.status_code == 429:
                    raise RateLimitError("YouTube Studio returned HTTP 429")
                if resp.status_code in (401, 403):
                    return None
                if resp.status_code != 200:
                    continue
                try:
                    data = resp.json()
                except Exception:
                    continue
                if isinstance(data, dict):
                    err_code = (data.get("error") or {}).get("code")
                    if err_code == 429:
                        raise RateLimitError("YouTube Studio returned error code 429")
                    if err_code in (401, 403):
                        return None
                    if err_code:
                        continue
                    captured_payloads.append(data)
                    ok_count += 1

            if ok_count == 0:
                return None

            resolved_channel, videos, _ = extract_studio_metrics_from_payloads(
                captured_payloads,
                str(channel.get("id") or uc_id),
                expected_youtube_channel_id=uc_id,
            )

            sub_count = resolved_channel.subscriber_count if resolved_channel else None
            total_views = resolved_channel.total_views if resolved_channel else None

            # Fallback if get_creator_channels omitted title in a minimal payload
            if sub_count is None and total_views is None:
                for payload in captured_payloads:
                    for ch_node in payload.get("channels") or []:
                        if isinstance(ch_node, dict) and str(ch_node.get("channelId") or "") == uc_id:
                            metric_obj = ch_node.get("metric") if isinstance(ch_node.get("metric"), dict) else {}
                            sub_count = _safe_int(
                                ch_node.get("subscriberCount") or metric_obj.get("subscriberCount")
                            )
                            total_views = _safe_int(
                                ch_node.get("viewCount") or metric_obj.get("viewCount")
                            )
                            break

            video_rows = [
                {
                    "video_id": v.video_id,
                    "views": v.views,
                    "likes": v.likes,
                    "comments": v.comments,
                }
                for v in videos
            ]
            if sub_count is None and total_views is None and not video_rows:
                return None

            return {
                "subscriber_count": sub_count,
                "subscriber_count_exact": sub_count is not None,
                "total_views": total_views,
                "videos": video_rows,
            }
        except RateLimitError:
            raise
        except Exception as exc:
            logger.debug("Live pulse HTTP failed for %s: %s", channel.get("id"), exc)
            return None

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
                "No YouTube Studio session file configured for this channel."
            )
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(
                f"Studio session file missing: {session_path.name}. Re-run login CLI or re-upload cookies."
            )

        # Fast path: direct authenticated youtubei/v1 HTTP (skips headless Chromium completely)
        http_result = await self._fetch_channel_data_http(
            channel, session_path, tier=tier, target_video_ids=target_video_ids
        )
        if http_result is not None:
            return http_result

        return await self._fetch_channel_data_playwright(
            channel, session_path, tier=tier, target_video_ids=target_video_ids
        )

    async def _fetch_channel_data_playwright(
        self,
        channel: dict[str, Any],
        session_path: Path,
        *,
        tier: str = "manual",
        target_video_ids: list[str] | None = None,
    ) -> ProviderSyncResult:
        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError(
                "Playwright is not installed. Run `pip install playwright && playwright install chromium`."
            ) from exc

        captured_payloads: list[dict[str, Any]] = []
        list_videos_captured = False
        video_list_nav_errors = 0
        warnings: list[str] = []
        detected_uc_id: str | None = channel.get("youtube_channel_id")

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
                await _attach_asset_blocker(context)
                page = await context.new_page()

                async def _handle_response(response: Any) -> None:
                    nonlocal list_videos_captured
                    url = response.url
                    if "youtubei/v1/" not in url:
                        return
                    if not any(
                        marker in url
                        for marker in (
                            "creator/list_creator_videos",
                            "creator/get_creator_videos",
                            "creator/get_channel_dashboard",
                            "yta_web/join",
                            "ytcreator",
                        )
                    ):
                        return
                    try:
                        if response.status == 200:
                            data = await response.json()
                            if isinstance(data, dict):
                                captured_payloads.append(data)
                                if "creator/list_creator_videos" in url:
                                    list_videos_captured = True
                    except Exception:
                        pass

                page.on("response", _handle_response)

                try:
                    dom_subscriber_count: int | None = None
                    has_known_uc = bool(detected_uc_id and str(detected_uc_id).startswith("UC"))

                    # 1. Open Studio dashboard only when UC channel ID is unknown or on deep/manual/historical tiers
                    if not has_known_uc or tier != "live_pulse":
                        entry_url = (
                            f"https://studio.youtube.com/channel/{detected_uc_id}"
                            if has_known_uc
                            else "https://studio.youtube.com"
                        )
                        await self._goto_and_wait_for_api(
                            page, entry_url, "creator/get_channel_dashboard", settle_ms=800
                        )
                        await self._dismiss_browser_interstitial_if_present(page)

                        current_url = page.url.lower()
                        if (
                            "accounts.google.com" in current_url
                            or "servicelogin" in current_url
                            or "/signin" in current_url
                        ):
                            raise SessionExpiredError(
                                "YouTube Studio session has expired and redirected to Google Sign-In. "
                                "Re-run `.venv/bin/python -m backend.cli login --account <name>` or import fresh cookies."
                            )

                        url_match = re.search(r"/channel/(UC[a-zA-Z0-9_-]{10,})", page.url)
                        if url_match:
                            detected_uc_id = url_match.group(1)

                        # Extract live total subscriber count shown on the Studio Dashboard card
                        try:
                            dash_text = await page.evaluate("() => (document.body && document.body.innerText) || ''")
                            sub_match = re.search(
                                r"Current subscribers\s*\n\s*([0-9][0-9.,]*\s*[KMBkmb]?)",
                                dash_text,
                                re.IGNORECASE,
                            )
                            if sub_match:
                                parsed_sub = _parse_compact_number(sub_match.group(1))
                                if parsed_sub is not None:
                                    dom_subscriber_count = int(round(parsed_sub))
                        except Exception:
                            pass

                    # 2. Pull Shorts + Long-form video lists & Studio analytics Explore tables
                    if detected_uc_id:
                        shorts_url = f"https://studio.youtube.com/channel/{detected_uc_id}/videos/short"
                        uploads_url = f"https://studio.youtube.com/channel/{detected_uc_id}/videos/upload"
                        list_targets = {shorts_url, uploads_url}
                        nav_targets: list[tuple[str, str]] = [
                            (shorts_url, "creator/list_creator_videos"),
                            (uploads_url, "creator/list_creator_videos"),
                        ]
                        if tier in ("manual", "deep_studio", "historical"):
                            nav_targets.append((_build_explore_url(detected_uc_id, "4_weeks"), "yta_web/join"))
                            nav_targets.append((_build_explore_url(detected_uc_id, "lifetime"), "yta_web/join"))

                        for idx_nav, (sub_url, api_marker) in enumerate(nav_targets):
                            try:
                                matched = await self._goto_and_wait_for_api(
                                    page, sub_url, api_marker, settle_ms=600
                                )
                                if idx_nav == 0 and tier == "live_pulse":
                                    await self._dismiss_browser_interstitial_if_present(page)
                                    cur = page.url.lower()
                                    if (
                                        "accounts.google.com" in cur
                                        or "servicelogin" in cur
                                        or "/signin" in cur
                                    ):
                                        raise SessionExpiredError(
                                            "YouTube Studio session has expired and redirected to Google Sign-In. "
                                            "Re-run `.venv/bin/python -m backend.cli login --account <name>` or import fresh cookies."
                                        )
                                if not matched and sub_url in list_targets:
                                    video_list_nav_errors += 1
                            except SessionExpiredError:
                                raise
                            except Exception as nav_exc:
                                if sub_url in list_targets:
                                    video_list_nav_errors += 1
                                warnings.append(f"Partial Studio navigation warning: {nav_exc}")

                    # 3. Deep per-video hub_overview pull for recent videos
                    hub_videos: dict[str, NormalizedVideo] = {}
                    if detected_uc_id and tier in ("manual", "deep_studio", "live_pulse"):
                        _, prelim_videos, _ = extract_studio_metrics_from_payloads(
                            captured_payloads,
                            channel["id"],
                            expected_youtube_channel_id=detected_uc_id,
                        )
                        hub_ids = _select_recent_hub_video_ids(
                            prelim_videos, tier=tier, target_video_ids=target_video_ids
                        )

                        for vid in hub_ids:
                            hub_payloads: list[dict[str, Any]] = []

                            async def _capture_hub(resp: Any, bucket: list[dict[str, Any]] = hub_payloads) -> None:
                                if "youtubei/v1/browse" in resp.url and resp.status == 200:
                                    try:
                                        d = await resp.json()
                                        if isinstance(d, dict):
                                            bucket.append(d)
                                    except Exception:
                                        pass

                            page.on("response", _capture_hub)
                            try:
                                await self._goto_and_wait_for_api(
                                    page,
                                    f"https://studio.youtube.com/video/{vid}/analytics/hub_overview",
                                    "youtubei/v1/browse",
                                    settle_ms=400,
                                )
                            except Exception as hub_exc:
                                warnings.append(f"Deep video fetch warning ({vid}): {hub_exc}")
                            finally:
                                page.remove_listener("response", _capture_hub)

                            if hub_payloads:
                                hub_videos[vid] = extract_video_hub_overview(
                                    hub_payloads[-1], vid, channel["id"]
                                )

                    # Persist refreshed cookies atomically if still authenticated (throttled on live_pulse)
                    try:
                        final_url = page.url.lower()
                        should_rotate = tier != "live_pulse" or (
                            time.time() - session_path.stat().st_mtime > _STORAGE_STATE_MIN_AGE_SEC
                        )
                        if should_rotate and not (
                            "accounts.google.com" in final_url
                            or "servicelogin" in final_url
                            or "/signin" in final_url
                        ):
                            rotated_state = await context.storage_state()
                            write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                finally:
                    await context.close()
                    await browser.close()

        resolved_channel, videos, daily_metrics = extract_studio_metrics_from_payloads(
            captured_payloads,
            channel["id"],
            expected_youtube_channel_id=detected_uc_id,
        )
        scheduled_videos = extract_scheduled_videos_from_payloads(
            captured_payloads, channel["id"]
        )

        _merge_hub_videos(videos, hub_videos)
        if detected_uc_id and resolved_channel is None:
            resolved_channel = NormalizedChannel(
                channel_id=channel["id"],
                name=channel["name"],
                youtube_channel_id=detected_uc_id,
                subscriber_count=dom_subscriber_count,
            )
        elif resolved_channel is not None and dom_subscriber_count is not None:
            resolved_channel.subscriber_count = dom_subscriber_count

        if not videos:
            warnings.append(
                "Studio session authenticated successfully, but no published videos were returned on this pull."
            )

        return ProviderSyncResult(
            provider=self.name,
            channel=resolved_channel,
            videos=videos,
            scheduled_videos=scheduled_videos,
            scheduled_videos_fetched=list_videos_captured and video_list_nav_errors == 0,
            daily_metrics=daily_metrics,
            warnings=warnings,
        )

    async def fetch_single_video_deep(
        self, channel: dict[str, Any], video_id: str
    ) -> ProviderSyncResult:
        """On-demand deep fetch of a single video's /analytics/hub_overview metrics & historical curve."""
        session_path_raw = channel.get("studio_session_path")
        if not session_path_raw:
            raise SessionExpiredError(
                "No YouTube Studio session file configured for this channel."
            )
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(
                f"Studio session file missing: {session_path.name}."
            )

        http_res = await self._fetch_single_video_deep_http(channel, session_path, video_id)
        if http_res is not None:
            return http_res

        from playwright.async_api import async_playwright

        hub_payloads: list[dict[str, Any]] = []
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
                await _attach_asset_blocker(context)
                page = await context.new_page()

                async def _capture(resp: Any) -> None:
                    if "youtubei/v1/browse" in resp.url and resp.status == 200:
                        try:
                            d = await resp.json()
                            if isinstance(d, dict):
                                hub_payloads.append(d)
                        except Exception:
                            pass

                page.on("response", _capture)
                try:
                    await self._goto_and_wait_for_api(
                        page,
                        f"https://studio.youtube.com/video/{video_id}/analytics/hub_overview",
                        "youtubei/v1/browse",
                        settle_ms=500,
                    )
                    await self._dismiss_browser_interstitial_if_present(page)
                    cur = page.url.lower()
                    if "accounts.google.com" in cur or "servicelogin" in cur or "/signin" in cur:
                        raise SessionExpiredError(
                            "YouTube Studio session expired. Re-run login CLI or import fresh cookies."
                        )
                    try:
                        rotated_state = await context.storage_state()
                        write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                finally:
                    await context.close()
                    await browser.close()

        if not hub_payloads:
            return ProviderSyncResult(
                provider=self.name,
                warnings=[f"No hub_overview payload captured for video {video_id}."],
            )

        hv = extract_video_hub_overview(hub_payloads[-1], video_id, channel["id"])
        return ProviderSyncResult(provider=self.name, videos=[hv])

    async def fetch_comments(
        self,
        channel: dict[str, Any],
        *,
        video_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """Fetch comments from YouTube Studio (channel inbox or specific video)."""
        session_path_raw = channel.get("studio_session_path")
        if not session_path_raw:
            raise SessionExpiredError("No YouTube Studio session configured for this channel.")
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(f"Studio session file missing: {session_path.name}.")

        from playwright.async_api import async_playwright

        captured: list[dict[str, Any]] = []
        uc_cid = channel.get("youtube_channel_id")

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
                await _attach_asset_blocker(context)
                page = await context.new_page()

                async def _capture(resp: Any) -> None:
                    if "youtubei/v1/comment/get_comments" in resp.url and resp.status == 200:
                        try:
                            d = await resp.json()
                            if isinstance(d, dict):
                                captured.append(d)
                        except Exception:
                            pass

                async def _wait_for_comments_capture(
                    expected_min: int, max_wait_s: float = 25.0
                ) -> None:
                    deadline = asyncio.get_running_loop().time() + max_wait_s
                    interstitial_checked = False
                    while asyncio.get_running_loop().time() < deadline:
                        cur_url = page.url.lower()
                        if (
                            "accounts.google.com" in cur_url
                            or "servicelogin" in cur_url
                            or "/signin" in cur_url
                        ):
                            raise SessionExpiredError("YouTube Studio session expired.")
                        if len(captured) >= expected_min:
                            await page.wait_for_timeout(1000)
                            return
                        if not interstitial_checked and (deadline - asyncio.get_running_loop().time()) < (max_wait_s - 3.0):
                            interstitial_checked = True
                            await self._dismiss_browser_interstitial_if_present(page)
                        await page.wait_for_timeout(300)

                page.on("response", _capture)
                try:
                    if video_id:
                        target_url = f"https://studio.youtube.com/video/{video_id}/comments/inbox?filter={STUDIO_COMMENTS_ALL_FILTER}"
                    elif uc_cid and str(uc_cid).startswith("UC"):
                        target_url = f"https://studio.youtube.com/channel/{uc_cid}/comments/inbox?filter={STUDIO_COMMENTS_ALL_FILTER}"
                    else:
                        target_url = "https://studio.youtube.com"

                    await page.goto(target_url, wait_until="domcontentloaded", timeout=self.timeout_ms)
                    if video_id or (uc_cid and str(uc_cid).startswith("UC")):
                        await _wait_for_comments_capture(1)
                    else:
                        await page.wait_for_timeout(5200)
                        await self._dismiss_browser_interstitial_if_present(page)
                        cur = page.url.lower()
                        if "accounts.google.com" in cur or "servicelogin" in cur or "/signin" in cur:
                            raise SessionExpiredError("YouTube Studio session expired.")

                        m = re.search(r"/channel/(UC[a-zA-Z0-9_-]{10,})", page.url)
                        if m:
                            before = len(captured)
                            await page.goto(
                                f"https://studio.youtube.com/channel/{m.group(1)}/comments/inbox?filter={STUDIO_COMMENTS_ALL_FILTER}",
                                wait_until="domcontentloaded",
                                timeout=self.timeout_ms,
                            )
                            await _wait_for_comments_capture(before + 1)

                    try:
                        final_url = page.url.lower()
                        if not (
                            "accounts.google.com" in final_url
                            or "servicelogin" in final_url
                            or "/signin" in final_url
                        ):
                            rotated_state = await context.storage_state()
                            write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                finally:
                    await context.close()
                    await browser.close()

        return extract_studio_comments(captured, channel["id"], default_video_id=video_id)

    async def toggle_heart_comment(
        self,
        channel: dict[str, Any],
        *,
        comment_id: str,
        comment_text: str,
        author_name: str | None = None,
        video_id: str | None = None,
        heart: bool = True,
    ) -> bool:
        """Toggle Creator Heart on a comment inside YouTube Studio using the saved session."""
        session_path_raw = channel.get("studio_session_path")
        if not session_path_raw:
            raise SessionExpiredError("No YouTube Studio session configured for this channel.")
        session_path = resolve_session_path(str(session_path_raw), self.data_dir)
        if not session_path.exists():
            raise SessionExpiredError(f"Studio session file missing: {session_path.name}.")

        from playwright.async_api import async_playwright

        uc_cid = channel.get("youtube_channel_id")
        normalized_target = " ".join(comment_text.split()).strip()
        normalized_author = " ".join((author_name or "").split()).strip().lstrip("@").lower()
        if not normalized_target:
            raise RuntimeError(f"Comment ({comment_id}) has empty text and cannot be matched safely.")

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
                page = await context.new_page()
                action_ok = False

                async def _on_resp(resp: Any) -> None:
                    nonlocal action_ok
                    if "youtubei/v1/comment/perform_comment_action" in resp.url and resp.status == 200:
                        action_ok = True

                page.on("response", _on_resp)
                try:
                    if video_id:
                        url = f"https://studio.youtube.com/video/{video_id}/comments/inbox"
                    elif uc_cid and str(uc_cid).startswith("UC"):
                        url = f"https://studio.youtube.com/channel/{uc_cid}/comments/inbox?filter=%5B%5D"
                    else:
                        raise RuntimeError("Missing video_id and youtube_channel_id to locate comment.")

                    await page.goto(url, wait_until="domcontentloaded", timeout=self.timeout_ms)
                    threads = page.locator("ytcp-comment-thread")
                    deadline = asyncio.get_running_loop().time() + 25.0
                    interstitial_checked = False
                    while asyncio.get_running_loop().time() < deadline:
                        cur = page.url.lower()
                        if "accounts.google.com" in cur or "servicelogin" in cur or "/signin" in cur:
                            raise SessionExpiredError("YouTube Studio session expired.")
                        if await threads.count() > 0:
                            await page.wait_for_timeout(800)
                            break
                        if not interstitial_checked and (deadline - asyncio.get_running_loop().time()) < 22.0:
                            interstitial_checked = True
                            await self._dismiss_browser_interstitial_if_present(page)
                        await page.wait_for_timeout(300)

                    count = await threads.count()
                    exact_matches = []
                    fallback_matches = []
                    for i in range(min(count, 40)):
                        t = threads.nth(i)
                        body_loc = t.locator("#content-text").first
                        if await body_loc.count() > 0:
                            body_txt = " ".join((await body_loc.inner_text()).split()).strip()
                        else:
                            body_txt = ""
                        thread_txt = " ".join((await t.inner_text()).split()).strip()

                        author_ok = True
                        if normalized_author:
                            author_ok = normalized_author in thread_txt.lower()

                        if body_txt and body_txt == normalized_target:
                            if author_ok:
                                exact_matches.append(t)
                            else:
                                fallback_matches.append(t)
                        elif not body_txt and author_ok and normalized_target in thread_txt:
                            fallback_matches.append(t)

                    candidates = exact_matches or fallback_matches
                    if not candidates:
                        raise RuntimeError(
                            f"Could not locate comment ({comment_id}) on the Studio comments page."
                        )
                    if len(candidates) > 1:
                        raise RuntimeError(
                            f"Multiple matching comments found for ({comment_id}); refusing to toggle heart ambiguously."
                        )
                    matched_thread = candidates[0]

                    heart_btn = matched_thread.locator(
                        'ytcp-icon-button[aria-label="Heart"], ytcp-icon-button[aria-label="Remove heart"]'
                    ).first
                    if await heart_btn.count() == 0:
                        raise RuntimeError("Heart button not found on comment thread.")

                    current_label = (await heart_btn.get_attribute("aria-label") or "").strip().lower()
                    currently_hearted = current_label == "remove heart"

                    if currently_hearted != heart:
                        await heart_btn.click()
                        await page.wait_for_timeout(2200)
                        new_label = (await heart_btn.get_attribute("aria-label") or "").strip().lower()
                        if not action_ok and (new_label == "remove heart") != heart:
                            raise RuntimeError("YouTube Studio did not confirm the heart action.")

                    try:
                        rotated_state = await context.storage_state()
                        write_session_file_atomic(session_path, rotated_state)
                    except Exception:
                        pass
                    return heart
                finally:
                    await context.close()
                    await browser.close()


def extract_studio_comments(
    payloads: list[dict[str, Any]],
    channel_id: str,
    *,
    default_video_id: str | None = None,
) -> list[dict[str, Any]]:
    """Extract normalized comment dicts from intercepted comment/get_comments JSON payloads."""
    seen: dict[str, dict[str, Any]] = {}

    def _text_from(obj: Any) -> str:
        if isinstance(obj, str):
            return obj
        if isinstance(obj, dict):
            if isinstance(obj.get("simpleText"), str):
                return obj["simpleText"]
            runs = obj.get("runs")
            if isinstance(runs, list):
                return "".join(str(r.get("text", "")) for r in runs if isinstance(r, dict))
        return ""

    def _extract_video_id(cr: dict[str, Any]) -> str | None:
        direct_vid = cr.get("videoId")
        if isinstance(direct_vid, str) and direct_vid.strip():
            return direct_vid.strip()

        vt = cr.get("videoThumbnail")
        if isinstance(vt, dict):
            cvtr = vt.get("commentVideoThumbnailRenderer")
            if isinstance(cvtr, dict):
                cvtr_vid = cvtr.get("videoId")
                if isinstance(cvtr_vid, str) and cvtr_vid.strip():
                    return cvtr_vid.strip()
                cvtr_thumbs = (cvtr.get("thumbnail") or {}).get("thumbnails") or []
                if isinstance(cvtr_thumbs, list):
                    for thumb in cvtr_thumbs:
                        if isinstance(thumb, dict):
                            m = re.search(
                                r"/vi(?:_webp)?/([a-zA-Z0-9_-]{8,16})/",
                                str(thumb.get("url") or ""),
                            )
                            if m:
                                return m.group(1)

            v_thumbs = vt.get("thumbnails") or []
            if isinstance(v_thumbs, list):
                for thumb in v_thumbs:
                    if isinstance(thumb, dict):
                        m = re.search(
                            r"/vi(?:_webp)?/([a-zA-Z0-9_-]{8,16})/",
                            str(thumb.get("url") or ""),
                        )
                        if m:
                            return m.group(1)
        return None

    def _walk(node: Any, inherited_video_id: str | None = None) -> None:
        if isinstance(node, list):
            for item in node:
                _walk(item, inherited_video_id)
            return
        if not isinstance(node, dict):
            return

        next_vid = inherited_video_id
        if "commentThreadRenderer" in node and isinstance(node["commentThreadRenderer"], dict):
            ctr = node["commentThreadRenderer"]
            top_cr = (ctr.get("comment") or {}).get("commentRenderer")
            if isinstance(top_cr, dict):
                top_vid = _extract_video_id(top_cr)
                if top_vid:
                    next_vid = top_vid

        if "commentRenderer" in node and isinstance(node["commentRenderer"], dict):
            cr = node["commentRenderer"]
            cid = str(cr.get("commentId") or "").strip()
            if cid:
                author = _text_from(cr.get("authorText")) or "Unknown"
                thumbs = (cr.get("authorThumbnail") or {}).get("thumbnails") or []
                avatar = (
                    thumbs[0].get("url")
                    if isinstance(thumbs, list) and thumbs and isinstance(thumbs[0], dict)
                    else None
                )
                text = _text_from(cr.get("contentText")).strip()
                published = _text_from(cr.get("publishedTimeText")).strip() or None
                likes_str = _text_from(cr.get("voteCount"))
                likes_num = _parse_compact_number(likes_str)

                # Detect creator heart state
                cab = (cr.get("actionButtons") or {}).get("commentActionButtonsRenderer") or {}
                ch_r = (cab.get("creatorHeart") or {}).get("creatorHeartRenderer") or {}
                is_hearted = bool(ch_r.get("isHearted"))

                # Detect video_id from commentRenderer, enclosing thread, or explicit default
                vid = default_video_id or _extract_video_id(cr) or inherited_video_id

                seen[cid] = {
                    "comment_id": cid,
                    "channel_id": channel_id,
                    "video_id": vid,
                    "author_name": author,
                    "author_avatar_url": avatar,
                    "text": text,
                    "published_text": published,
                    "like_count": int(round(likes_num)) if likes_num is not None else 0,
                    "is_hearted": is_hearted,
                    "author_is_owner": bool(cr.get("authorIsChannelOwner")),
                }

        for v in node.values():
            if isinstance(v, (dict, list)):
                _walk(v, next_vid)

    for payload in payloads:
        _walk(payload)

    return list(seen.values())


def interactive_studio_login(account_name: str, sessions_dir: Path) -> tuple[Path, str | None]:
    """Launch headed Chrome/Chromium so the creator can sign into YouTube Studio and save storage_state."""
    from playwright.sync_api import sync_playwright

    sessions_dir.mkdir(parents=True, exist_ok=True)
    out_path = sessions_dir / f"{_slugify(account_name)}.json"
    detected_channel_id: str | None = None

    with sync_playwright() as p:
        launch_kwargs: dict[str, Any] = {
            "headless": False,
            "ignore_default_args": ["--enable-automation"],
            "args": ["--disable-blink-features=AutomationControlled"],
        }
        try:
            browser = p.chromium.launch(channel="chrome", **launch_kwargs)
        except Exception:
            browser = p.chromium.launch(**launch_kwargs)

        context = browser.new_context(viewport={"width": 1280, "height": 860})
        page = context.new_page()
        page.goto("https://studio.youtube.com", wait_until="domcontentloaded")
        print(
            "\n[Better YouTube Studio] Sign in to your YouTube Studio account in the opened browser.\n"
            "Once your Studio dashboard is loaded, return here and press ENTER to save the session..."
        )
        input()
        url_match = re.search(r"/channel/(UC[a-zA-Z0-9_-]{10,})", page.url)
        if url_match:
            detected_channel_id = url_match.group(1)
        state = context.storage_state()
        write_session_file_atomic(out_path, state)
        browser.close()

    return out_path, detected_channel_id
