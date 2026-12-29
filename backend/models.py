"""Pydantic API schemas for Better YouTube Studio."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


PlatformType = Literal["youtube", "tiktok", "instagram"]
PlatformFilter = Literal["all", "youtube", "tiktok", "instagram"]
ContentFilter = Literal["all", "short", "long_form", "post"]
DateRangeFilter = Literal["7d", "28d", "90d", "all"]
SyncTier = Literal["manual", "live_pulse", "deep_studio", "historical"]


class ChannelOut(BaseModel):
    id: str
    name: str
    platform: PlatformType = "youtube"
    handle: str | None = None
    avatar_url: str | None = None
    source_types: list[str] = Field(default_factory=list)
    studio_session_path: str | None = None
    session_status: str = "none"
    session_message: str | None = None
    session_expires_at: str | None = None
    session_expires_in_days: int | None = None
    session_refreshed_at: str | None = None
    youtube_channel_id: str | None = None
    api_enabled: bool = False
    enabled: bool = True
    subscriber_count: int | None = None
    total_views: int | None = None
    video_count: int = 0
    shorts_count: int = 0
    long_form_count: int = 0
    posts_count: int = 0
    last_synced_at: str | None = None
    last_deep_synced_at: str | None = None
    created_at: str
    updated_at: str


class ChannelCreateApiRequest(BaseModel):
    youtube_channel_id: str = Field(..., min_length=2)
    name: str | None = None
    handle: str | None = None
    api_key: str | None = None


class ChannelToggleRequest(BaseModel):
    enabled: bool


class SessionRefreshResponse(BaseModel):
    ok: bool
    refreshed: bool
    message: str
    channel: ChannelOut


class CookieImportRequest(BaseModel):
    account_name: str = Field(..., min_length=1, max_length=100)
    platform: PlatformType = "youtube"
    handle: str | None = None
    channel_id: str | None = None
    youtube_channel_id: str | None = None
    cookies_json: Any


class SparklinePoint(BaseModel):
    ts: str
    views: int


class VelocityCurvePoint(BaseModel):
    hours_since_publish: float
    captured_at: str
    views: int
    delta_views: int
    views_per_hour: float
    window_label: str | None = None


class VelocityMilestones(BaseModel):
    views_1h: int | None = None
    views_6h: int | None = None
    views_24h: int | None = None
    views_48h: int | None = None
    delta_1h: int | None = None
    delta_24h: int | None = None
    views_per_hour_recent: float | None = None


class VideoRowOut(BaseModel):
    video_id: str
    channel_id: str
    channel_name: str
    platform: PlatformType = "youtube"
    canonical_clip_id: str | None = None
    title: str
    thumbnail_url: str | None = None
    published_at: str | None = None
    age_hours: float | None = None
    duration_seconds: int | None = None
    content_type: Literal["short", "long_form", "post"]
    views: int
    realtime_views_48h: int | None = None
    realtime_views_60m: int | None = None
    likes: int
    comments: int
    shares: int
    saves: int = 0
    reach: int | None = None
    watch_time_hours: float
    subs_gained: int
    impressions: int | None = None
    ctr_pct: float | None = None
    avd_seconds: float | None = None
    avg_pct_viewed: float | None = None
    viewed_pct: float | None = None
    swiped_away_pct: float | None = None
    loop_pct: float | None = None
    likes_per_view_pct: float | None = None
    outlier_score: float | None = None
    status_badge: Literal["breakout", "flatlined", "normal"] = "normal"
    views_per_hour: float | None = None
    sparkline_24h: list[SparklinePoint] = Field(default_factory=list)
    tags: dict[str, str] = Field(default_factory=dict)
    notes: str = ""
    source: str = "csv"
    last_synced_at: str | None = None
    performance_score: VideoPerformanceScoreOut | None = None


class VideoScorePillarOut(BaseModel):
    key: Literal["reach", "hook", "hold"]
    label: str
    score: float | None = None
    value_display: str
    target_display: str
    weight_pct: int = 0


class VideoPerformanceScoreOut(BaseModel):
    score: float | None = None
    status: Literal["scored", "too_early", "not_seeded"] = "scored"
    verdict: str
    diagnostic: str
    cohort_size: int = 0
    age_weighted_early: bool = False
    pillars: list[VideoScorePillarOut] = Field(default_factory=list)


class VideoDetailOut(VideoRowOut):
    description: str | None = None
    velocity_curve: list[VelocityCurvePoint] = Field(default_factory=list)
    milestones: VelocityMilestones = Field(default_factory=VelocityMilestones)
    channel_30d_median_views: float | None = None


class VideoNotesUpdate(BaseModel):
    notes: str


class VideoTagsUpdate(BaseModel):
    tags: dict[str, str]
    replace: bool = False


class MetadataBulkItem(BaseModel):
    video_id: str
    tags: dict[str, str] = Field(default_factory=dict)
    notes: str | None = None
    replace_tags: bool = False


class MetadataBulkRequest(BaseModel):
    items: list[MetadataBulkItem] = Field(default_factory=list)
    replace_tags: bool = False


class PlatformSummaryOut(BaseModel):
    platform: PlatformType
    channel_count: int = 0
    subscribers: int = 0
    video_count: int = 0
    total_views: int = 0
    total_likes: int = 0
    total_comments: int = 0
    total_shares: int = 0
    total_saves: int = 0
    avg_pct_viewed: float | None = None


class KpiSummary(BaseModel):
    total_views: int = 0
    views_last_24h: int = 0
    total_watch_hours: float = 0.0
    total_subs_gained: int = 0
    total_subscribers: int | None = None
    total_comments: int = 0
    total_shares: int = 0
    total_saves: int = 0
    avg_viewed_pct: float | None = None
    avg_pct_viewed: float | None = None
    avg_ctr_pct: float | None = None
    avg_avd_seconds: float | None = None
    video_count: int = 0
    shorts_count: int = 0
    long_form_count: int = 0
    posts_count: int = 0
    breakout_count: int = 0
    rate_metrics_min_views: int = 100
    rate_metrics_sample_count: int = 0
    rate_metrics_excluded_count: int = 0
    platform_breakdown: list[PlatformSummaryOut] = Field(default_factory=list)


class CrossPlatformEntryOut(BaseModel):
    platform: PlatformType
    video_id: str
    channel_id: str
    channel_name: str
    title: str
    views: int = 0
    likes: int = 0
    comments: int = 0
    shares: int = 0
    saves: int = 0
    avg_pct_viewed: float | None = None
    viewed_pct: float | None = None
    outlier_score: float | None = None
    published_at: str | None = None


class CrossPlatformClipOut(BaseModel):
    clip_key: str
    canonical_clip_id: str | None = None
    title: str
    thumbnail_url: str | None = None
    total_views: int = 0
    total_likes: int = 0
    total_comments: int = 0
    total_shares: int = 0
    total_saves: int = 0
    platform_count: int = 0
    winning_platform: PlatformType | None = None
    published_at: str | None = None
    platforms: dict[str, CrossPlatformEntryOut] = Field(default_factory=dict)


class CrossPlatformResponse(BaseModel):
    platform_totals: list[PlatformSummaryOut] = Field(default_factory=list)
    clips: list[CrossPlatformClipOut] = Field(default_factory=list)
    matched_multi_platform_count: int = 0


class DailyTrendPoint(BaseModel):
    date: str
    views: int
    watch_time_hours: float
    subs_gained: int
    impressions: int | None = None
    ctr_pct: float | None = None
    viewed_pct: float | None = None


class Views24hBreakdownItem(BaseModel):
    video_id: str
    title: str
    thumbnail_url: str | None = None
    published_at: str | None = None
    content_type: str = "short"
    platform: PlatformType = "youtube"
    views_gained_24h: int = 0
    current_views: int = 0
    share_pct: float = 0.0


class ScoreboardStreakOut(BaseModel):
    current_streak: int = 0
    best_streak: int = 0
    threshold: float = 5.5


class OverviewResponse(BaseModel):
    kpis: KpiSummary
    daily_trends: list[DailyTrendPoint] = Field(default_factory=list)
    live_watchlist: list[VideoRowOut] = Field(default_factory=list)
    top_performers: list[VideoRowOut] = Field(default_factory=list)
    views_24h_breakdown: list[Views24hBreakdownItem] = Field(default_factory=list)
    videos: list[VideoRowOut] | None = None
    scoreboard_streak: ScoreboardStreakOut | None = None


class ExperimentVariantOut(BaseModel):
    tag_value: str
    video_count: int
    qualified_video_count: int = 0
    avg_views: float
    median_views: float
    total_views: int
    avg_viewed_pct: float | None = None
    avg_pct_viewed: float | None = None
    avg_ctr_pct: float | None = None
    avg_avd_seconds: float | None = None
    avg_outlier_score: float | None = None
    avg_likes_per_view_pct: float | None = None


class ExperimentsResponse(BaseModel):
    available_keys: list[str] = Field(default_factory=list)
    selected_key: str | None = None
    variants: list[ExperimentVariantOut] = Field(default_factory=list)
    tagged_video_count: int = 0
    min_views_for_rate_metrics: int = 100


class YppChannelProgressOut(BaseModel):
    channel_id: str
    channel_name: str
    subscribers: int = 0
    subscribers_target: int = 1000
    longform_watch_hours_365d: float = 0.0
    watch_hours_target: float = 4000.0
    shorts_views_90d: int = 0
    shorts_views_target: int = 10_000_000
    longform_views_28d: int = 0
    shorts_views_28d: int = 0
    watch_hours_pace_28d_per_day: float = 0.0
    shorts_views_pace_28d_per_day: float = 0.0
    subs_pace_28d_per_day: float = 0.0
    est_days_to_1k_subs: int | None = None
    est_days_to_ypp_watch_hours: int | None = None
    est_days_to_ypp_shorts: int | None = None
    ypp_eligible: bool = False
    est_monthly_revenue_low_usd: float = 0.0
    est_monthly_revenue_high_usd: float = 0.0


class MonetizationResponse(BaseModel):
    channels: list[YppChannelProgressOut] = Field(default_factory=list)
    combined_monthly_views_28d: int = 0
    sponsor_readiness_tier: str = "Pre-Scale (<500k/mo)"
    sponsor_next_milestone_views: int = 500_000


class CompilationCandidateOut(BaseModel):
    video_id: str
    channel_id: str
    channel_name: str
    title: str
    published_at: str | None = None
    duration_seconds: int | None = None
    views: int = 0
    likes: int = 0
    viewed_pct: float | None = None
    avg_pct_viewed: float | None = None
    outlier_score: float | None = None
    tags: dict[str, str] = Field(default_factory=dict)


class CompilationCandidatesResponse(BaseModel):
    candidates: list[CompilationCandidateOut] = Field(default_factory=list)
    total_available: int = 0


class SyncRequest(BaseModel):
    channel_id: str | None = None
    tier: SyncTier = "manual"


class SyncRunOut(BaseModel):
    id: int
    channel_id: str | None = None
    tier: str
    provider: str
    status: str
    videos_updated: int = 0
    snapshots_recorded: int = 0
    message: str | None = None
    started_at: str
    finished_at: str | None = None


class SyncStatusOut(BaseModel):
    is_syncing: bool = False
    last_synced_at: str | None = None
    has_expired_sessions: bool = False
    expired_channels: list[str] = Field(default_factory=list)
    active_tier_intervals: dict[str, Any] = Field(default_factory=dict)
    recent_runs: list[SyncRunOut] = Field(default_factory=list)


class SettingsOut(BaseModel):
    youtube_api_key_configured: bool = False
    youtube_api_key_masked: str = ""
    youtube_oauth_configured: bool = False
    live_pulse_api_interval_sec: int = 60
    live_pulse_studio_interval_sec: int = 150
    deep_studio_interval_min: int = 30
    historical_interval_min: int = 360
    queue_feed_source: str = ""
    outlier_breakout_threshold: float = 1.8
    outlier_flatlined_threshold: float = 0.5
    min_views_for_rate_metrics: int = 100
    video_min_published_date: str = ""
    default_channel_id: str = ""


class SettingsUpdateRequest(BaseModel):
    youtube_api_key: str | None = None
    youtube_oauth_json: str | None = None
    live_pulse_api_interval_sec: int | None = Field(default=None, ge=30, le=3600)
    live_pulse_studio_interval_sec: int | None = Field(default=None, ge=60, le=3600)
    deep_studio_interval_min: int | None = Field(default=None, ge=5, le=720)
    historical_interval_min: int | None = Field(default=None, ge=30, le=2880)
    queue_feed_source: str | None = None
    outlier_breakout_threshold: float | None = Field(default=None, ge=1.1, le=10.0)
    outlier_flatlined_threshold: float | None = Field(default=None, ge=0.05, le=0.95)
    min_views_for_rate_metrics: int | None = Field(default=None, ge=0, le=100000)
    video_min_published_date: str | None = None
    default_channel_id: str | None = None


class QueueItemOut(BaseModel):
    id: str
    title: str
    platform: PlatformType = "youtube"
    channel_name: str | None = None
    channel_id: str | None = None
    thumbnail_url: str | None = None
    content_type: str = "short"
    status: str = "scheduled"
    scheduled_for: str | None = None
    video_id: str | None = None
    tags: dict[str, str] = Field(default_factory=dict)
    notes: str | None = None
    live_views: int | None = None
    live_outlier_score: float | None = None


class QueueFeedResponse(BaseModel):
    configured: bool = False
    source: str = ""
    status: Literal["unconfigured", "ok", "error"] = "unconfigured"
    error: str | None = None
    fetched_at: str | None = None
    summary: dict[str, Any] = Field(default_factory=dict)
    items: list[QueueItemOut] = Field(default_factory=list)


class CommentOut(BaseModel):
    comment_id: str
    channel_id: str
    platform: PlatformType = "youtube"
    video_id: str | None = None
    video_title: str | None = None
    author_name: str
    author_avatar_url: str | None = None
    text: str
    published_text: str | None = None
    like_count: int = 0
    is_hearted: bool = False
    author_is_owner: bool = False
    updated_at: str


class CommentSyncRequest(BaseModel):
    channel_id: str | None = None
    video_id: str | None = None


class CommentHeartRequest(BaseModel):
    heart: bool = True


WidgetSize = Literal["compact", "half", "full"]
WidgetHeight = Literal["sm", "md", "lg"]


class OverviewWidgetConfig(BaseModel):
    id: str
    size: WidgetSize = "compact"
    height: WidgetHeight | None = None
    visible: bool = True


class OverviewLayoutPayload(BaseModel):
    widgets: list[OverviewWidgetConfig] = Field(default_factory=list)


LiveSource = Literal["studio_http", "youtube_api", "db_fallback"]


class LiveVideoMetrics(BaseModel):
    video_id: str
    views: int | None = None
    likes: int | None = None
    comments: int | None = None


class LiveChannelMetricsResponse(BaseModel):
    channel_id: str
    source: LiveSource
    fetched_at: str
    recommended_interval_sec: int
    subscriber_count: int | None = None
    subscriber_count_exact: bool = False
    total_views: int | None = None
    videos: list[LiveVideoMetrics] = Field(default_factory=list)
