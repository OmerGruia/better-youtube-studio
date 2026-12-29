export type PlatformType = 'youtube' | 'tiktok' | 'instagram';
export type PlatformFilter = 'all' | PlatformType;
export type ContentFilter = 'all' | 'short' | 'long_form' | 'post';
export type DateRangeFilter = '7d' | '28d' | '90d' | 'all';
export type NavView =
  | 'overview'
  | 'cross_platform'
  | 'videos'
  | 'comments'
  | 'experiments'
  | 'queue'
  | 'settings';

export interface Channel {
  id: string;
  name: string;
  platform: PlatformType;
  handle: string | null;
  avatar_url: string | null;
  source_types: string[];
  studio_session_path: string | null;
  session_status: 'none' | 'active' | 'expired' | 'error' | string;
  session_message: string | null;
  session_expires_at?: string | null;
  session_expires_in_days?: number | null;
  session_refreshed_at?: string | null;
  youtube_channel_id: string | null;
  api_enabled: boolean;
  enabled: boolean;
  subscriber_count: number | null;
  total_views: number | null;
  video_count: number;
  shorts_count: number;
  long_form_count: number;
  posts_count?: number;
  last_synced_at: string | null;
  last_deep_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SessionRefreshResponse {
  ok: boolean;
  refreshed: boolean;
  message: string;
  channel: Channel;
}

export interface SparklinePoint {
  ts: string;
  views: number;
}

export interface VelocityCurvePoint {
  hours_since_publish: number;
  captured_at: string;
  views: number;
  delta_views: number;
  views_per_hour: number;
  window_label: string | null;
}

export interface VelocityMilestones {
  views_1h: number | null;
  views_6h: number | null;
  views_24h: number | null;
  views_48h: number | null;
  delta_1h: number | null;
  delta_24h: number | null;
  views_per_hour_recent: number | null;
}

export interface VideoRow {
  video_id: string;
  channel_id: string;
  channel_name: string;
  platform: PlatformType;
  canonical_clip_id?: string | null;
  title: string;
  thumbnail_url: string | null;
  published_at: string | null;
  age_hours: number | null;
  duration_seconds: number | null;
  content_type: 'short' | 'long_form' | 'post';
  views: number;
  realtime_views_48h: number | null;
  realtime_views_60m: number | null;
  likes: number;
  comments: number;
  shares: number;
  saves?: number;
  reach?: number | null;
  watch_time_hours: number;
  subs_gained: number;
  impressions: number | null;
  ctr_pct: number | null;
  avd_seconds: number | null;
  avg_pct_viewed: number | null;
  viewed_pct: number | null;
  swiped_away_pct: number | null;
  loop_pct: number | null;
  likes_per_view_pct: number | null;
  outlier_score: number | null;
  status_badge: 'breakout' | 'flatlined' | 'normal';
  views_per_hour: number | null;
  sparkline_24h: SparklinePoint[];
  tags: Record<string, string>;
  notes: string;
  source: string;
  last_synced_at: string | null;
  performance_score?: VideoPerformanceScore | null;
}

export interface VideoScorePillar {
  key: 'reach' | 'hook' | 'hold';
  label: string;
  score: number | null;
  value_display: string;
  target_display: string;
  weight_pct: number;
}

export interface VideoPerformanceScore {
  score: number | null;
  status: 'scored' | 'too_early' | 'not_seeded';
  verdict: string;
  diagnostic: string;
  cohort_size: number;
  age_weighted_early: boolean;
  pillars: VideoScorePillar[];
}

export interface VideoDetail extends VideoRow {
  description: string | null;
  velocity_curve: VelocityCurvePoint[];
  milestones: VelocityMilestones;
  channel_30d_median_views: number | null;
}

export interface PlatformSummary {
  platform: PlatformType;
  channel_count: number;
  subscribers: number;
  video_count: number;
  total_views: number;
  total_likes: number;
  total_comments: number;
  total_shares: number;
  total_saves: number;
  avg_pct_viewed: number | null;
}

export interface KpiSummary {
  total_views: number;
  views_last_24h?: number;
  total_watch_hours: number;
  total_subs_gained: number;
  total_subscribers: number | null;
  total_comments: number;
  total_shares?: number;
  total_saves?: number;
  avg_viewed_pct: number | null;
  avg_pct_viewed: number | null;
  avg_ctr_pct: number | null;
  avg_avd_seconds: number | null;
  video_count: number;
  shorts_count: number;
  long_form_count: number;
  posts_count?: number;
  breakout_count: number;
  rate_metrics_min_views?: number;
  rate_metrics_sample_count?: number;
  rate_metrics_excluded_count?: number;
  platform_breakdown?: PlatformSummary[];
}

export interface CrossPlatformEntry {
  platform: PlatformType;
  video_id: string;
  channel_id: string;
  channel_name: string;
  title: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  avg_pct_viewed: number | null;
  viewed_pct: number | null;
  outlier_score: number | null;
  published_at: string | null;
}

export interface CrossPlatformClip {
  clip_key: string;
  canonical_clip_id: string | null;
  title: string;
  thumbnail_url: string | null;
  total_views: number;
  total_likes: number;
  total_comments: number;
  total_shares: number;
  total_saves: number;
  platform_count: number;
  winning_platform: PlatformType | null;
  published_at: string | null;
  platforms: Partial<Record<PlatformType, CrossPlatformEntry>>;
}

export interface CrossPlatformResponse {
  platform_totals: PlatformSummary[];
  clips: CrossPlatformClip[];
  matched_multi_platform_count: number;
}

export interface DailyTrendPoint {
  date: string;
  views: number;
  watch_time_hours: number;
  subs_gained: number;
  impressions: number | null;
  ctr_pct: number | null;
  viewed_pct: number | null;
}

export interface Views24hBreakdownItem {
  video_id: string;
  title: string;
  thumbnail_url: string | null;
  published_at: string | null;
  content_type: string;
  platform: PlatformType;
  views_gained_24h: number;
  current_views: number;
  share_pct: number;
}

export interface ScoreboardStreak {
  current_streak: number;
  best_streak: number;
  threshold: number;
}

export interface OverviewResponse {
  kpis: KpiSummary;
  daily_trends: DailyTrendPoint[];
  live_watchlist: VideoRow[];
  top_performers: VideoRow[];
  views_24h_breakdown?: Views24hBreakdownItem[];
  videos?: VideoRow[] | null;
  scoreboard_streak?: ScoreboardStreak | null;
}

export interface ExperimentVariant {
  tag_value: string;
  video_count: number;
  qualified_video_count?: number;
  avg_views: number;
  median_views: number;
  total_views: number;
  avg_viewed_pct: number | null;
  avg_pct_viewed: number | null;
  avg_ctr_pct: number | null;
  avg_avd_seconds: number | null;
  avg_outlier_score: number | null;
  avg_likes_per_view_pct: number | null;
}

export interface ExperimentsResponse {
  available_keys: string[];
  selected_key: string | null;
  variants: ExperimentVariant[];
  tagged_video_count: number;
  min_views_for_rate_metrics?: number;
}

export interface YppChannelProgress {
  channel_id: string;
  channel_name: string;
  subscribers: number;
  subscribers_target: number;
  longform_watch_hours_365d: number;
  watch_hours_target: number;
  shorts_views_90d: number;
  shorts_views_target: number;
  longform_views_28d: number;
  shorts_views_28d: number;
  watch_hours_pace_28d_per_day: number;
  shorts_views_pace_28d_per_day: number;
  subs_pace_28d_per_day: number;
  est_days_to_1k_subs: number | null;
  est_days_to_ypp_watch_hours: number | null;
  est_days_to_ypp_shorts: number | null;
  ypp_eligible: boolean;
  est_monthly_revenue_low_usd: number;
  est_monthly_revenue_high_usd: number;
}

export interface MonetizationResponse {
  channels: YppChannelProgress[];
  combined_monthly_views_28d: number;
  sponsor_readiness_tier: string;
  sponsor_next_milestone_views: number;
}

export interface SyncRun {
  id: number;
  channel_id: string | null;
  tier: string;
  provider: string;
  status: string;
  videos_updated: number;
  snapshots_recorded: number;
  message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface SyncStatus {
  is_syncing: boolean;
  last_synced_at: string | null;
  has_expired_sessions: boolean;
  expired_channels: string[];
  active_tier_intervals: {
    live_pulse_mode?: string;
    live_pulse_interval_sec?: number;
    deep_studio_interval_min?: number;
    historical_interval_min?: number;
  };
  recent_runs: SyncRun[];
}

export interface AppSettings {
  youtube_api_key_configured: boolean;
  youtube_api_key_masked: string;
  youtube_oauth_configured: boolean;
  live_pulse_api_interval_sec: number;
  live_pulse_studio_interval_sec: number;
  deep_studio_interval_min: number;
  historical_interval_min: number;
  queue_feed_source: string;
  outlier_breakout_threshold: number;
  outlier_flatlined_threshold: number;
  min_views_for_rate_metrics: number;
  video_min_published_date: string;
  default_channel_id: string;
}

export interface QueueItem {
  id: string;
  title: string;
  platform?: PlatformType;
  channel_name: string | null;
  channel_id: string | null;
  thumbnail_url?: string | null;
  content_type: string;
  status: string;
  scheduled_for: string | null;
  video_id: string | null;
  tags: Record<string, string>;
  notes: string | null;
  live_views: number | null;
  live_outlier_score: number | null;
}

export interface QueueFeedResponse {
  configured: boolean;
  source: string;
  status: 'unconfigured' | 'ok' | 'error';
  error: string | null;
  fetched_at: string | null;
  summary: {
    total?: number;
    ready?: number;
    scheduled?: number;
    published?: number;
    failed?: number;
    runway_days?: number;
    next_scheduled_at?: string | null;
  };
  items: QueueItem[];
}

export interface CsvImportResult {
  channel_id: string;
  channel_name: string;
  files_processed: string[];
  videos_upserted: number;
  daily_rows_upserted: number;
  snapshots_recorded: number;
  warnings: string[];
}

export interface CommentItem {
  comment_id: string;
  channel_id: string;
  platform?: PlatformType;
  video_id: string | null;
  video_title: string | null;
  author_name: string;
  author_avatar_url: string | null;
  text: string;
  published_text: string | null;
  like_count: number;
  is_hearted: boolean;
  author_is_owner: boolean;
  updated_at: string;
}

export type WidgetSize = 'compact' | 'half' | 'full';
export type WidgetHeight = 'sm' | 'md' | 'lg';

export interface OverviewWidgetConfig {
  id: string;
  size: WidgetSize;
  height?: WidgetHeight;
  visible: boolean;
}

export interface OverviewLayoutPayload {
  widgets: OverviewWidgetConfig[];
}

export type LiveSource = 'studio_http' | 'youtube_api' | 'db_fallback';

export interface LiveVideoMetrics {
  video_id: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
}

export interface LiveChannelMetrics {
  channel_id: string;
  source: LiveSource;
  fetched_at: string;
  recommended_interval_sec: number;
  subscriber_count: number | null;
  subscriber_count_exact: boolean;
  total_views: number | null;
  videos: LiveVideoMetrics[];
}
