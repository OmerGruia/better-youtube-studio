"""Abstract read-only DataProvider interface and normalized DTOs."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Literal


class SessionExpiredError(RuntimeError):
    """Raised when a YouTube Studio session cookie is expired or redirected to sign-in."""


class RateLimitError(RuntimeError):
    """Raised when an upstream provider returns HTTP 429 rate-limit."""


@dataclass
class NormalizedChannel:
    channel_id: str
    name: str
    platform: Literal["youtube", "tiktok", "instagram"] = "youtube"
    handle: str | None = None
    avatar_url: str | None = None
    youtube_channel_id: str | None = None
    uploads_playlist_id: str | None = None
    subscriber_count: int | None = None
    total_views: int | None = None


@dataclass
class NormalizedVideo:
    video_id: str
    channel_id: str
    title: str
    platform: Literal["youtube", "tiktok", "instagram"] = "youtube"
    canonical_clip_id: str | None = None
    description: str | None = None
    thumbnail_url: str | None = None
    published_at: str | None = None
    duration_seconds: int | None = None
    content_type: Literal["short", "long_form", "post"] | None = None
    views: int | None = None
    realtime_views_48h: int | None = None
    realtime_views_60m: int | None = None
    likes: int | None = None
    comments: int | None = None
    shares: int | None = None
    saves: int | None = None
    reach: int | None = None
    watch_time_hours: float | None = None
    subs_gained: int | None = None
    subs_lost: int | None = None
    impressions: int | None = None
    ctr_pct: float | None = None
    avd_seconds: float | None = None
    avg_pct_viewed: float | None = None
    viewed_pct: float | None = None
    swiped_away_pct: float | None = None
    loop_pct: float | None = None
    historical_snapshots: list[tuple[str, int]] = field(default_factory=list)


@dataclass
class NormalizedDailyMetric:
    channel_id: str
    date: str
    video_id: str = "__CHANNEL__"
    views: int = 0
    watch_time_hours: float = 0.0
    subs_gained: int = 0
    impressions: int | None = None
    ctr_pct: float | None = None
    viewed_pct: float | None = None
    avg_pct_viewed: float | None = None


@dataclass
class NormalizedScheduledVideo:
    video_id: str
    channel_id: str
    title: str
    scheduled_for: str
    thumbnail_url: str | None = None
    duration_seconds: int | None = None
    content_type: Literal["short", "long_form", "post"] = "short"


@dataclass
class ProviderSyncResult:
    provider: str
    channel: NormalizedChannel | None = None
    videos: list[NormalizedVideo] = field(default_factory=list)
    scheduled_videos: list[NormalizedScheduledVideo] = field(default_factory=list)
    scheduled_videos_fetched: bool = False
    daily_metrics: list[NormalizedDailyMetric] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


class DataProvider(ABC):
    """Strictly read-only YouTube analytics provider protocol (v1)."""

    name: str = "base"
    read_only: bool = True

    @abstractmethod
    async def fetch_channel_data(
        self,
        channel: dict,
        *,
        tier: str = "manual",
        target_video_ids: list[str] | None = None,
    ) -> ProviderSyncResult:
        """Fetch read-only analytics data for a channel and return normalized records."""
