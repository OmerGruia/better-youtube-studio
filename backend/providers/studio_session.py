"""Strictly read-only YouTube Studio Session Provider using Playwright storage_state."""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any

from backend.providers.base import (
    DataProvider,
    NormalizedChannel,
    NormalizedVideo,
    ProviderSyncResult,
    SessionExpiredError,
)

logger = logging.getLogger(__name__)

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


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", value.strip().lower()).strip("-")
    return slug[:48] or "studio-account"


def normalize_cookies_to_storage_state(raw_payload: Any) -> dict[str, Any]:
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

        # Keep YouTube and Google auth cookies only
        domain_low = domain.lower()
        if not any(
            allowed in domain_low
            for allowed in ("youtube.com", "google.com", "googleusercontent.com")
        ):
            continue

        if name in REQUIRED_AUTH_COOKIE_NAMES:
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
            "No valid YouTube or Google cookies found in the uploaded JSON."
        )

    if not found_auth_names:
        raise ValueError(
            "Uploaded cookies do not include YouTube/Google authentication cookies "
            "(expected e.g. SAPISID, __Secure-3PAPISID, SID, or LOGIN_INFO)."
        )

    return {"cookies": normalized_cookies, "origins": origins}


def save_session_storage_state(
    sessions_dir: Path, account_name: str, raw_payload: Any
) -> tuple[Path, int]:
    """Validate, normalize, and write storage_state.json to ./data/sessions/."""
    storage_state = normalize_cookies_to_storage_state(raw_payload)
    sessions_dir.mkdir(parents=True, exist_ok=True)
    slug = _slugify(account_name)
    out_path = sessions_dir / f"{slug}.json"
    out_path.write_text(json.dumps(storage_state, indent=2), encoding="utf-8")
    return out_path, len(storage_state["cookies"])


def _safe_float(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        cleaned = val.strip().replace(",", "").replace("%", "")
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


def extract_studio_metrics_from_payloads(
    payloads: list[dict[str, Any]], channel_id: str
) -> tuple[NormalizedChannel | None, list[NormalizedVideo]]:
    """Extract normalized channel & video metrics from intercepted YouTube Studio JSON payloads."""
    channel_info: NormalizedChannel | None = None
    video_map: dict[str, NormalizedVideo] = {}

    def _merge_video(vid: str, **kwargs: Any) -> None:
        if not vid or len(vid) < 6:
            return
        existing = video_map.get(vid)
        if existing is None:
            existing = NormalizedVideo(
                video_id=vid,
                channel_id=channel_id,
                title=kwargs.pop("title", None) or vid,
            )
            video_map[vid] = existing
        for k, v in kwargs.items():
            if v is not None and hasattr(existing, k):
                setattr(existing, k, v)

    def _walk(node: Any) -> None:
        nonlocal channel_info
        if isinstance(node, list):
            for item in node:
                _walk(item)
            return
        if not isinstance(node, dict):
            return

        # Detect channel info blocks
        if "channelId" in node and ("title" in node or "name" in node):
            cid = str(node["channelId"])
            if cid.startswith("UC"):
                cname = node.get("title") or node.get("name")
                if isinstance(cname, dict):
                    cname = cname.get("simpleText") or ""
                if isinstance(cname, str) and cname.strip():
                    channel_info = NormalizedChannel(
                        channel_id=channel_id,
                        youtube_channel_id=cid,
                        name=cname.strip(),
                        subscriber_count=_safe_int(node.get("subscriberCount")),
                        total_views=_safe_int(node.get("viewCount")),
                    )

        # Detect video list / analytics rows
        vid = node.get("videoId") or node.get("externalVideoId")
        if isinstance(vid, str) and 8 <= len(vid) <= 16:
            title_raw = node.get("title") or node.get("videoTitle")
            if isinstance(title_raw, dict):
                title_raw = title_raw.get("simpleText")
            metrics = node.get("metrics") or node.get("publicMetrics") or node
            views = _safe_int(
                metrics.get("views")
                or metrics.get("viewCount")
                or metrics.get("VIDEO_VIEWS")
            )
            likes = _safe_int(metrics.get("likes") or metrics.get("likeCount"))
            comments = _safe_int(
                metrics.get("comments") or metrics.get("commentCount")
            )
            watch_hours = _safe_float(
                metrics.get("watchTimeHours") or metrics.get("watch_time_hours")
            )
            subs = _safe_int(
                metrics.get("subscribersGained") or metrics.get("subs_gained")
            )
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
                metrics.get("averageViewDurationSeconds")
                or metrics.get("averageViewDuration")
            )
            avg_pct = _safe_float(
                metrics.get("averageViewPercentage") or metrics.get("avgPctViewed")
            )
            if avg_pct is not None and 0 < avg_pct <= 2.5:
                # Some internal endpoints return ratios (e.g., 0.82 or 1.15 -> 82% / 115%)
                avg_pct = round(avg_pct * 100.0, 2)
            vvsa = _safe_float(
                metrics.get("shortsViewedPct")
                or metrics.get("viewedVsSwipedAwayPct")
                or metrics.get("SHORTS_ENGAGED_VIEW_RATE")
            )
            if vvsa is not None and 0 < vvsa <= 1.0:
                vvsa = round(vvsa * 100.0, 2)
            rt_48h = _safe_int(
                metrics.get("realtimeViews48h") or metrics.get("views48h")
            )
            rt_60m = _safe_int(
                metrics.get("realtimeViews60m") or metrics.get("views60m")
            )
            duration = _safe_int(
                node.get("lengthSeconds") or node.get("durationSeconds")
            )
            published = node.get("publishedTimeIso") or node.get("publishedAt")
            is_short = (
                bool(node.get("isShort"))
                or vvsa is not None
                or (duration is not None and 0 < duration <= 60)
            )
            _merge_video(
                vid,
                title=title_raw if isinstance(title_raw, str) else None,
                published_at=published if isinstance(published, str) else None,
                duration_seconds=duration,
                content_type="short" if is_short else None,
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

        for value in node.values():
            if isinstance(value, (dict, list)):
                _walk(value)

    for payload in payloads:
        _walk(payload)

    return channel_info, list(video_map.values())


class StudioSessionProvider(DataProvider):
    """Read-only YouTube Studio headless Chromium provider using Playwright storage_state."""

    name = "studio_session"
    read_only = True

    def __init__(self, timeout_ms: int = 35000) -> None:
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
                "No YouTube Studio session file configured for this channel."
            )
        session_path = Path(session_path_raw)
        if not session_path.exists():
            raise SessionExpiredError(
                f"Studio session file missing: {session_path.name}. Re-run login CLI or re-upload cookies."
            )

        try:
            from playwright.async_api import async_playwright
        except ImportError as exc:
            raise RuntimeError(
                "Playwright is not installed. Run `pip install playwright && playwright install chromium`."
            ) from exc

        captured_payloads: list[dict[str, Any]] = []
        warnings: list[str] = []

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
                user_agent=(
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/131.0.0.0 Safari/537.36"
                ),
            )
            page = await context.new_page()

            async def _handle_response(response: Any) -> None:
                url = response.url
                if any(
                    marker in url
                    for marker in (
                        "youtubei/v1/ytcreator",
                        "youtubei/v1/analytics",
                        "youtubei/v1/creator",
                    )
                ):
                    try:
                        if response.status == 200:
                            data = await response.json()
                            if isinstance(data, dict):
                                captured_payloads.append(data)
                    except Exception:
                        pass

            page.on("response", _handle_response)

            try:
                yt_cid = channel.get("youtube_channel_id")
                base_url = (
                    f"https://studio.youtube.com/channel/{yt_cid}"
                    if yt_cid and str(yt_cid).startswith("UC")
                    else "https://studio.youtube.com"
                )
                target_url = (
                    f"{base_url}/analytics/tab-overview/period-default"
                    if tier in ("live_pulse", "manual", "deep_studio")
                    else f"{base_url}/videos/upload"
                )

                await page.goto(
                    target_url, wait_until="domcontentloaded", timeout=self.timeout_ms
                )
                await page.wait_for_timeout(4500)

                current_url = page.url.lower()
                if (
                    "accounts.google.com" in current_url
                    or "servicelogin" in current_url
                    or "/signin" in current_url
                ):
                    raise SessionExpiredError(
                        "YouTube Studio session has expired and redirected to Google Sign-In. "
                        "Re-run `python -m backend.cli login --account <name>` or import fresh cookies."
                    )

                # Extract resolved UC channel ID from URL if not already known
                url_match = re.search(r"/channel/(UC[a-zA-Z0-9_-]{10,})", page.url)
                detected_uc_id = url_match.group(1) if url_match else yt_cid

                if tier in ("deep_studio", "manual") and detected_uc_id:
                    # Visit Content/Videos & Shorts tabs to capture Studio-only metrics
                    for sub_path in (
                        f"https://studio.youtube.com/channel/{detected_uc_id}/videos/short",
                        f"https://studio.youtube.com/channel/{detected_uc_id}/videos/upload",
                    ):
                        try:
                            await page.goto(
                                sub_path,
                                wait_until="domcontentloaded",
                                timeout=self.timeout_ms,
                            )
                            await page.wait_for_timeout(3000)
                        except Exception as nav_exc:
                            warnings.append(f"Partial Studio navigation warning: {nav_exc}")

                # Save refreshed cookies back to storage_state to keep session alive longer
                try:
                    await context.storage_state(path=str(session_path))
                except Exception:
                    pass
            finally:
                await context.close()
                await browser.close()

        resolved_channel, videos = extract_studio_metrics_from_payloads(
            captured_payloads, channel["id"]
        )
        if detected_uc_id and resolved_channel is None:
            resolved_channel = NormalizedChannel(
                channel_id=channel["id"],
                name=channel["name"],
                youtube_channel_id=detected_uc_id,
            )

        if not videos:
            warnings.append(
                "Studio session authenticated successfully, but no structured video analytics payloads "
                "were intercepted on this pull. You can also import Studio CSVs or pair YouTube Data API v3."
            )

        return ProviderSyncResult(
            provider=self.name,
            channel=resolved_channel,
            videos=videos,
            warnings=warnings,
        )


def interactive_studio_login(account_name: str, sessions_dir: Path) -> Path:
    """Launch headed Chromium so the creator can sign into YouTube Studio and save storage_state."""
    from playwright.sync_api import sync_playwright

    sessions_dir.mkdir(parents=True, exist_ok=True)
    out_path = sessions_dir / f"{_slugify(account_name)}.json"

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=False,
            args=["--disable-blink-features=AutomationControlled"],
        )
        context = browser.new_context(viewport={"width": 1280, "height": 860})
        page = context.new_page()
        page.goto("https://studio.youtube.com", wait_until="domcontentloaded")
        print(
            "\n[Better YouTube Studio] Sign in to your YouTube Studio account in the opened browser.\n"
            "Once your Studio dashboard is loaded, return here and press ENTER to save the session..."
        )
        input()
        context.storage_state(path=str(out_path))
        browser.close()

    return out_path
