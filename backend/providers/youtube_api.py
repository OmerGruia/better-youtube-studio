"""Optional read-only YouTube Data API v3 provider (batched 50-video polling)."""

from __future__ import annotations

import asyncio
import re
from typing import Any

import httpx

from backend.providers.base import (
    DataProvider,
    NormalizedChannel,
    NormalizedVideo,
    ProviderSyncResult,
    RateLimitError,
)

YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3"


class YouTubeApiError(RuntimeError):
    """Sanitized YouTube Data API v3 error that never exposes API keys or URLs."""


def _sanitize_api_error(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        status = exc.response.status_code
        reason = ""
        try:
            payload = exc.response.json()
            err = payload.get("error") if isinstance(payload, dict) else None
            if isinstance(err, dict):
                msg = str(err.get("message") or "").strip()
                if msg:
                    reason = f": {msg}"
        except Exception:
            pass
        return f"YouTube Data API v3 returned HTTP {status}{reason}"
    if isinstance(exc, httpx.TimeoutException):
        return "YouTube Data API v3 request timed out."
    if isinstance(exc, httpx.RequestError):
        return "Network error while contacting YouTube Data API v3."
    text = re.sub(r"([?&]key=)[^&\s\"']+", r"\1[REDACTED]", str(exc))
    return text or "YouTube Data API v3 request failed."


def parse_iso8601_duration(duration: str | None) -> int | None:
    """Parse ISO 8601 duration like PT1H2M34S or PT58S into integer seconds."""
    if not duration:
        return None
    match = re.match(
        r"^P(?:(?P<days>\d+)D)?T?(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?$",
        duration.strip(),
    )
    if not match:
        return None
    days = int(match.group("days") or 0)
    hours = int(match.group("hours") or 0)
    minutes = int(match.group("minutes") or 0)
    seconds = int(match.group("seconds") or 0)
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def chunk_video_ids(video_ids: list[str], batch_size: int = 50) -> list[list[str]]:
    """Split video IDs into batches of 50 (1 API quota unit per videos.list call)."""
    unique = list(dict.fromkeys(vid for vid in video_ids if vid))
    return [unique[i : i + batch_size] for i in range(0, len(unique), batch_size)]


class YouTubeApiProvider(DataProvider):
    """Strictly read-only YouTube Data API v3 provider."""

    name = "youtube_api"
    read_only = True

    def __init__(
        self,
        api_key: str,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout: float = 20.0,
    ) -> None:
        self.api_key = api_key.strip()
        self._transport = transport
        self._timeout = timeout

    def _client(self) -> httpx.AsyncClient:
        headers = {"X-Goog-Api-Key": self.api_key} if self.api_key else {}
        return httpx.AsyncClient(
            base_url=YOUTUBE_API_BASE,
            headers=headers,
            timeout=self._timeout,
            transport=self._transport,
        )

    async def _get_json(
        self, client: httpx.AsyncClient, path: str, *, params: dict[str, Any]
    ) -> dict[str, Any]:
        try:
            resp = await client.get(path, params=params)
            if resp.status_code == 429:
                raise RateLimitError("YouTube Data API v3 returned HTTP 429")
            resp.raise_for_status()
            data = resp.json()
            return data if isinstance(data, dict) else {}
        except RateLimitError:
            raise
        except (httpx.HTTPStatusError, httpx.RequestError, ValueError) as exc:
            raise YouTubeApiError(_sanitize_api_error(exc)) from None

    async def fetch_live_pulse(
        self,
        channel: dict[str, Any],
        video_ids: list[str] | None = None,
    ) -> dict[str, Any] | None:
        """Lightweight live pulse: channels?part=statistics (1u) + videos?part=statistics (1u, max 15)."""
        uc_id = channel.get("youtube_channel_id")
        if not self.api_key or not uc_id or not str(uc_id).startswith("UC"):
            return None
        uc_id = str(uc_id)
        target_ids = [vid for vid in dict.fromkeys(video_ids or []) if vid][:15]

        async with self._client() as client:
            coros: list[Any] = [
                self._get_json(
                    client,
                    "/channels",
                    params={"part": "statistics", "id": uc_id},
                )
            ]
            if target_ids:
                coros.append(
                    self._get_json(
                        client,
                        "/videos",
                        params={"part": "statistics", "id": ",".join(target_ids)},
                    )
                )
            results = await asyncio.gather(*coros)

        ch_payload = results[0]
        ch_items = ch_payload.get("items") or []
        ch_stats = (ch_items[0].get("statistics") or {}) if ch_items else {}
        sub_count = (
            int(ch_stats["subscriberCount"])
            if ch_stats.get("subscriberCount") is not None
            else None
        )
        total_views = (
            int(ch_stats["viewCount"])
            if ch_stats.get("viewCount") is not None
            else None
        )

        video_rows: list[dict[str, Any]] = []
        if len(results) > 1:
            for item in results[1].get("items") or []:
                vid = item.get("id")
                if not isinstance(vid, str) or not vid:
                    continue
                stats = item.get("statistics") or {}
                video_rows.append(
                    {
                        "video_id": vid,
                        "views": int(stats["viewCount"]) if stats.get("viewCount") is not None else None,
                        "likes": int(stats["likeCount"]) if stats.get("likeCount") is not None else None,
                        "comments": int(stats["commentCount"]) if stats.get("commentCount") is not None else None,
                    }
                )

        return {
            "subscriber_count": sub_count,
            "subscriber_count_exact": sub_count is not None and sub_count < 1000,
            "total_views": total_views,
            "videos": video_rows,
        }

    async def resolve_channel(self, channel_identifier: str) -> NormalizedChannel:
        """Resolve channel metadata by UC... channel ID or @handle."""
        if not self.api_key:
            raise ValueError("YouTube Data API v3 key is not configured.")

        ident = channel_identifier.strip()
        params: dict[str, Any] = {
            "part": "snippet,contentDetails,statistics",
        }
        if ident.startswith("@"):
            params["forHandle"] = ident.lstrip("@")
        elif ident.startswith("UC"):
            params["id"] = ident
        else:
            params["forHandle"] = ident

        async with self._client() as client:
            payload = await self._get_json(client, "/channels", params=params)

        items = payload.get("items") or []
        if not items:
            raise ValueError(f"YouTube channel not found for identifier: {ident}")

        item = items[0]
        snippet = item.get("snippet") or {}
        stats = item.get("statistics") or {}
        related = (item.get("contentDetails") or {}).get("relatedPlaylists") or {}
        thumbs = snippet.get("thumbnails") or {}
        avatar = (
            (thumbs.get("medium") or {}).get("url")
            or (thumbs.get("default") or {}).get("url")
        )

        return NormalizedChannel(
            channel_id=item["id"],
            youtube_channel_id=item["id"],
            name=snippet.get("title") or ident,
            handle=snippet.get("customUrl"),
            avatar_url=avatar,
            uploads_playlist_id=related.get("uploads"),
            subscriber_count=int(stats["subscriberCount"])
            if stats.get("subscriberCount") is not None
            else None,
            total_views=int(stats["viewCount"])
            if stats.get("viewCount") is not None
            else None,
        )

    async def fetch_videos_batched(
        self, channel_id: str, video_ids: list[str]
    ) -> list[NormalizedVideo]:
        """Fetch live stats & metadata in batches of 50 (1 unit per 50 videos)."""
        if not self.api_key or not video_ids:
            return []

        results: list[NormalizedVideo] = []
        async with self._client() as client:
            for batch in chunk_video_ids(video_ids, 50):
                payload = await self._get_json(
                    client,
                    "/videos",
                    params={
                        "part": "snippet,contentDetails,statistics",
                        "id": ",".join(batch),
                    },
                )
                for item in payload.get("items") or []:
                    results.append(self._parse_video_item(channel_id, item))
        return results

    async def fetch_channel_data(
        self,
        channel: dict[str, Any],
        *,
        tier: str = "manual",
        target_video_ids: list[str] | None = None,
    ) -> ProviderSyncResult:
        if not self.api_key:
            return ProviderSyncResult(
                provider=self.name,
                warnings=["YouTube Data API v3 key is not configured."],
            )

        yt_cid = channel.get("youtube_channel_id") or channel["id"]

        # Fast path for 1-minute live pulse on known <=24h videos: batched videos.list only!
        if tier == "live_pulse" and target_video_ids:
            videos = await self.fetch_videos_batched(channel["id"], target_video_ids)
            return ProviderSyncResult(provider=self.name, videos=videos)

        resolved_channel: NormalizedChannel | None = None
        uploads_playlist = channel.get("uploads_playlist_id")

        if yt_cid.startswith("UC") or yt_cid.startswith("@"):
            resolved_channel = await self.resolve_channel(yt_cid)
            uploads_playlist = resolved_channel.uploads_playlist_id

        discovered_ids: list[str] = list(target_video_ids or [])

        if uploads_playlist:
            max_pages = 1 if tier == "live_pulse" else 3
            page_token: str | None = None
            async with self._client() as client:
                for _ in range(max_pages):
                    params: dict[str, Any] = {
                        "part": "contentDetails",
                        "playlistId": uploads_playlist,
                        "maxResults": 50,
                    }
                    if page_token:
                        params["pageToken"] = page_token
                    data = await self._get_json(client, "/playlistItems", params=params)
                    for item in data.get("items") or []:
                        vid = (item.get("contentDetails") or {}).get("videoId")
                        if vid:
                            discovered_ids.append(vid)
                    page_token = data.get("nextPageToken")
                    if not page_token:
                        break

        videos = await self.fetch_videos_batched(channel["id"], discovered_ids)
        return ProviderSyncResult(
            provider=self.name,
            channel=resolved_channel,
            videos=videos,
        )

    @staticmethod
    def _parse_video_item(channel_id: str, item: dict[str, Any]) -> NormalizedVideo:
        snippet = item.get("snippet") or {}
        stats = item.get("statistics") or {}
        content_details = item.get("contentDetails") or {}
        duration_sec = parse_iso8601_duration(content_details.get("duration"))
        title = snippet.get("title") or item["id"]
        desc = snippet.get("description")
        thumbs = snippet.get("thumbnails") or {}
        thumb_url = (
            (thumbs.get("medium") or {}).get("url")
            or (thumbs.get("high") or {}).get("url")
            or (thumbs.get("default") or {}).get("url")
        )

        is_short = (
            "#shorts" in title.lower()
            or (desc is not None and "#shorts" in desc.lower())
            or (duration_sec is not None and 0 < duration_sec <= 60)
        )

        return NormalizedVideo(
            video_id=item["id"],
            channel_id=channel_id,
            title=title,
            description=desc,
            thumbnail_url=thumb_url,
            published_at=snippet.get("publishedAt"),
            duration_seconds=duration_sec,
            content_type="short" if is_short else "long_form",
            views=int(stats["viewCount"]) if stats.get("viewCount") is not None else None,
            likes=int(stats["likeCount"]) if stats.get("likeCount") is not None else None,
            comments=int(stats["commentCount"])
            if stats.get("commentCount") is not None
            else None,
        )
