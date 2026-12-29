import type {
  AppSettings,
  Channel,
  CommentItem,
  ContentFilter,
  CrossPlatformResponse,
  CsvImportResult,
  DateRangeFilter,
  ExperimentsResponse,
  LiveChannelMetrics,
  MonetizationResponse,
  OverviewLayoutPayload,
  OverviewResponse,
  PlatformFilter,
  PlatformType,
  QueueFeedResponse,
  SessionRefreshResponse,
  SyncStatus,
  VideoDetail,
  VideoRow,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) {
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      }
    } catch {
      // ignore non-JSON body
    }
    throw new ApiError(detail, res.status);
  }
  return res.json() as Promise<T>;
}

function qs(params: Record<string, string | undefined | null>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      search.set(k, v);
    }
  });
  const str = search.toString();
  return str ? `?${str}` : '';
}

export const api = {
  listChannels: () => requestJson<Channel[]>('/api/channels'),

  importCookies: (payload: {
    account_name: string;
    platform?: PlatformType;
    handle?: string;
    channel_id?: string;
    youtube_channel_id?: string;
    cookies_json: unknown;
  }) =>
    requestJson<Channel>('/api/channels/import-cookies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  connectApiChannel: (payload: {
    youtube_channel_id: string;
    name?: string;
    api_key?: string;
  }) =>
    requestJson<Channel>('/api/channels/connect-api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteChannel: (channelId: string) =>
    requestJson<{ deleted: boolean }>(`/api/channels/${encodeURIComponent(channelId)}`, {
      method: 'DELETE',
    }),

  setChannelEnabled: (channelId: string, enabled: boolean) =>
    requestJson<Channel>(`/api/channels/${encodeURIComponent(channelId)}/enabled`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    }),

  refreshChannelSession: (channelId: string) =>
    requestJson<SessionRefreshResponse>(
      `/api/channels/${encodeURIComponent(channelId)}/refresh-session`,
      { method: 'POST' },
    ),

  getChannelLiveMetrics: (channelId: string, signal?: AbortSignal) =>
    requestJson<LiveChannelMetrics>(
      `/api/channels/${encodeURIComponent(channelId)}/live`,
      { signal },
    ),

  uploadCsv: async (files: File[], channelName?: string, channelId?: string): Promise<CsvImportResult> => {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    if (channelName) form.append('channel_name', channelName);
    if (channelId) form.append('channel_id', channelId);
    return requestJson<CsvImportResult>('/api/imports/csv', {
      method: 'POST',
      body: form,
    });
  },

  getOverview: (filters: {
    channel_id: string;
    platform?: PlatformFilter;
    content_type: ContentFilter;
    date_range: DateRangeFilter;
    include_videos?: boolean;
  }) =>
    requestJson<OverviewResponse>(
      `/api/analytics/overview${qs({
        channel_id: filters.channel_id === 'all' ? undefined : filters.channel_id,
        platform: filters.platform && filters.platform !== 'all' ? filters.platform : undefined,
        content_type: filters.content_type,
        date_range: filters.date_range,
        include_videos: filters.include_videos ? 'true' : undefined,
      })}`,
    ),

  getCrossPlatform: (date_range: DateRangeFilter) =>
    requestJson<CrossPlatformResponse>(
      `/api/analytics/cross-platform${qs({ date_range })}`,
    ),

  getMonetization: (channelId?: string) =>
    requestJson<MonetizationResponse>(
      `/api/analytics/monetization${qs({
        channel_id: channelId && channelId !== 'all' ? channelId : undefined,
      })}`,
    ),

  listVideos: (filters: {
    channel_id: string;
    platform?: PlatformFilter;
    content_type: ContentFilter;
    date_range: DateRangeFilter;
    search?: string;
  }) =>
    requestJson<VideoRow[]>(
      `/api/videos${qs({
        channel_id: filters.channel_id === 'all' ? undefined : filters.channel_id,
        platform: filters.platform && filters.platform !== 'all' ? filters.platform : undefined,
        content_type: filters.content_type,
        date_range: filters.date_range,
        search: filters.search,
      })}`,
    ),

  getVideoDetail: (videoId: string) =>
    requestJson<VideoDetail>(`/api/videos/${encodeURIComponent(videoId)}`),

  refreshVideoStudio: (videoId: string) =>
    requestJson<{ ok: boolean; video_id: string; snapshots_recorded: number; warnings: string[] }>(
      `/api/videos/${encodeURIComponent(videoId)}/refresh-studio`,
      { method: 'POST' },
    ),

  updateVideoNotes: (videoId: string, notes: string) =>
    requestJson<{ video_id: string; notes: string }>(
      `/api/videos/${encodeURIComponent(videoId)}/notes`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes }),
      },
    ),

  updateVideoTags: (videoId: string, tags: Record<string, string>, replace = false) =>
    requestJson<{ video_id: string; tags: Record<string, string> }>(
      `/api/videos/${encodeURIComponent(videoId)}/tags`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags, replace }),
      },
    ),

  deleteVideoTag: (videoId: string, tagKey: string) =>
    requestJson<{ video_id: string; deleted_key: string }>(
      `/api/videos/${encodeURIComponent(videoId)}/tags/${encodeURIComponent(tagKey)}`,
      { method: 'DELETE' },
    ),

  ingestBulkMetadata: (items: Array<{ video_id: string; tags: Record<string, string>; notes?: string }>) =>
    requestJson<{ updated: number; skipped: string[]; total_received: number }>('/api/metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items, replace_tags: false }),
    }),

  getExperiments: (filters: {
    tag_key?: string;
    channel_id: string;
    platform?: PlatformFilter;
    content_type: ContentFilter;
    date_range: DateRangeFilter;
  }) =>
    requestJson<ExperimentsResponse>(
      `/api/analytics/experiments${qs({
        tag_key: filters.tag_key,
        channel_id: filters.channel_id === 'all' ? undefined : filters.channel_id,
        platform: filters.platform && filters.platform !== 'all' ? filters.platform : undefined,
        content_type: filters.content_type,
        date_range: filters.date_range,
      })}`,
    ),

  getSyncStatus: () => requestJson<SyncStatus>('/api/sync/status'),

  triggerSync: (channelId?: string, tier: 'manual' | 'live_pulse' | 'deep_studio' = 'manual') =>
    requestJson<{ ok: boolean; results: Array<{ channel_id: string; status: string; message: string }> }>(
      '/api/sync',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel_id: channelId && channelId !== 'all' ? channelId : null,
          tier,
        }),
      },
    ),

  getQueueFeed: (channelId?: string, platform?: PlatformFilter) =>
    requestJson<QueueFeedResponse>(
      `/api/queue${qs({
        channel_id: channelId && channelId !== 'all' ? channelId : undefined,
        platform: platform && platform !== 'all' ? platform : undefined,
      })}`,
    ),

  listComments: (filters: {
    channel_id?: string;
    platform?: PlatformFilter;
    video_id?: string;
    hearted?: boolean;
    content_type?: ContentFilter;
    date_range?: string;
  }) =>
    requestJson<CommentItem[]>(
      `/api/comments${qs({
        channel_id: filters.channel_id === 'all' ? undefined : filters.channel_id,
        platform: filters.platform && filters.platform !== 'all' ? filters.platform : undefined,
        video_id: filters.video_id,
        hearted: filters.hearted === undefined ? undefined : String(filters.hearted),
        content_type: filters.content_type,
        date_range: filters.date_range,
      })}`,
    ),

  syncComments: (payload: { channel_id?: string; video_id?: string }) =>
    requestJson<CommentItem[]>('/api/comments/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel_id: payload.channel_id === 'all' ? undefined : payload.channel_id,
        video_id: payload.video_id,
      }),
    }),

  heartComment: (commentId: string, heart: boolean) =>
    requestJson<{ comment_id: string; is_hearted: boolean }>(
      `/api/comments/${encodeURIComponent(commentId)}/heart`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ heart }),
      },
    ),

  getSettings: () => requestJson<AppSettings>('/api/settings'),

  updateSettings: (updates: Partial<{
    youtube_api_key: string;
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
  }>) =>
    requestJson<AppSettings>('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    }),

  getOverviewLayout: () => requestJson<OverviewLayoutPayload>('/api/settings/overview-layout'),

  saveOverviewLayout: (payload: OverviewLayoutPayload) =>
    requestJson<OverviewLayoutPayload>('/api/settings/overview-layout', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
};
