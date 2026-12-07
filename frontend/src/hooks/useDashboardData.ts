import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type {
  CommentItem,
  ContentFilter,
  DateRangeFilter,
  OverviewLayoutPayload,
  PlatformFilter,
  VideoDetail,
  VideoRow,
} from '../api/types';

export function useChannels() {
  return useQuery({
    queryKey: ['channels'],
    queryFn: api.listChannels,
    staleTime: 60_000,
    refetchInterval: 300_000,
  });
}

export function useSyncStatus() {
  return useQuery({
    queryKey: ['sync-status'],
    queryFn: api.getSyncStatus,
    refetchInterval: 15_000,
  });
}

export function useOverview(
  filters: {
    channel_id: string;
    platform?: PlatformFilter;
    content_type: ContentFilter;
    date_range: DateRangeFilter;
  },
  enabled = true,
  includeVideos = false,
) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['overview', filters, includeVideos],
    queryFn: async () => {
      const data = await api.getOverview({
        ...filters,
        include_videos: includeVideos,
      });
      if (data.videos) {
        const videoFilters = {
          channel_id: filters.channel_id,
          platform: filters.platform,
          content_type: filters.content_type,
          date_range: filters.date_range,
        };
        qc.setQueryData(['videos', videoFilters], data.videos);
      }
      return data;
    },
    staleTime: 60_000,
    refetchInterval: 300_000,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useCrossPlatform(dateRange: DateRangeFilter, enabled = true) {
  return useQuery({
    queryKey: ['cross-platform', dateRange],
    queryFn: () => api.getCrossPlatform(dateRange),
    staleTime: 60_000,
    refetchInterval: 300_000,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMonetization(channelId?: string, enabled = true) {
  return useQuery({
    queryKey: ['monetization', channelId ?? 'all'],
    queryFn: () => api.getMonetization(channelId),
    staleTime: 60_000,
    refetchInterval: 300_000,
    enabled,
  });
}

export function useVideos(
  filters: {
    channel_id: string;
    platform?: PlatformFilter;
    content_type: ContentFilter;
    date_range: DateRangeFilter;
    search?: string;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: ['videos', filters],
    queryFn: () => api.listVideos(filters),
    staleTime: 60_000,
    refetchInterval: 300_000,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useVideoDetail(videoId: string | null) {
  return useQuery({
    queryKey: ['video-detail', videoId],
    queryFn: () => api.getVideoDetail(videoId!),
    staleTime: 60_000,
    enabled: Boolean(videoId),
  });
}

export function useExperiments(
  filters: {
    tag_key?: string;
    channel_id: string;
    platform?: PlatformFilter;
    content_type: ContentFilter;
    date_range: DateRangeFilter;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: ['experiments', filters],
    queryFn: () => api.getExperiments(filters),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useQueueFeed(channelId?: string, platform?: PlatformFilter, enabled = true) {
  return useQuery({
    queryKey: ['queue-feed', channelId ?? 'all', platform ?? 'all'],
    queryFn: () => api.getQueueFeed(channelId, platform),
    staleTime: 60_000,
    refetchInterval: 300_000,
    enabled,
  });
}

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: api.getSettings,
  });
}

export function useOverviewLayout() {
  return useQuery({
    queryKey: ['overview-layout'],
    queryFn: api.getOverviewLayout,
    staleTime: 60_000,
  });
}

export function useSaveOverviewLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['save-overview-layout'],
    mutationFn: (payload: OverviewLayoutPayload) => api.saveOverviewLayout(payload),
    onMutate: async (nextPayload) => {
      await qc.cancelQueries({ queryKey: ['overview-layout'] });
      const prev = qc.getQueryData<OverviewLayoutPayload>(['overview-layout']);
      qc.setQueryData(['overview-layout'], nextPayload);
      return { prev };
    },
    onSuccess: (saved) => {
      if (qc.isMutating({ mutationKey: ['save-overview-layout'] }) <= 1) {
        qc.setQueryData(['overview-layout'], saved);
      }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev && qc.isMutating({ mutationKey: ['save-overview-layout'] }) <= 1) {
        qc.setQueryData(['overview-layout'], ctx.prev);
      }
    },
  });
}

export function useComments(
  filters: {
    channel_id?: string;
    platform?: PlatformFilter;
    video_id?: string;
    hearted?: boolean;
    content_type?: ContentFilter;
    date_range?: DateRangeFilter;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: ['comments', filters],
    queryFn: () => api.listComments(filters),
    enabled,
  });
}

export function useSyncComments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { channel_id?: string; video_id?: string }) =>
      api.syncComments(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['comments'] });
    },
  });
}

export function useHeartComment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ commentId, heart }: { commentId: string; heart: boolean }) =>
      api.heartComment(commentId, heart),
    onMutate: async ({ commentId, heart }) => {
      await qc.cancelQueries({ queryKey: ['comments'] });
      const previous = qc.getQueriesData<CommentItem[]>({ queryKey: ['comments'] });
      qc.setQueriesData<CommentItem[]>({ queryKey: ['comments'] }, (rows) =>
        rows?.map((c) => (c.comment_id === commentId ? { ...c, is_hearted: heart } : c)),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        for (const [key, data] of ctx.previous) {
          qc.setQueryData(key, data);
        }
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['comments'] });
    },
  });
}

export function invalidateDashboardDataQueries(qc: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['channels'] }),
    qc.invalidateQueries({ queryKey: ['overview'] }),
    qc.invalidateQueries({ queryKey: ['cross-platform'] }),
    qc.invalidateQueries({ queryKey: ['monetization'] }),
    qc.invalidateQueries({ queryKey: ['experiments'] }),
    qc.invalidateQueries({ queryKey: ['videos'] }),
    qc.invalidateQueries({ queryKey: ['video-detail'] }),
    qc.invalidateQueries({ queryKey: ['queue-feed'] }),
  ]);
}

export function useTriggerSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ channelId, tier }: { channelId?: string; tier?: 'manual' | 'live_pulse' | 'deep_studio' }) =>
      api.triggerSync(channelId, tier ?? 'manual'),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['sync-status'] }),
        invalidateDashboardDataQueries(qc),
      ]);
    },
  });
}

export function useUpdateVideoNotes(videoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (notes: string) => api.updateVideoNotes(videoId, notes),
    onMutate: async (newNotes) => {
      await qc.cancelQueries({ queryKey: ['video-detail', videoId] });
      await qc.cancelQueries({ queryKey: ['videos'] });
      const prevDetail = qc.getQueryData<VideoDetail>(['video-detail', videoId]);
      const prevVideos = qc.getQueriesData<VideoRow[]>({ queryKey: ['videos'] });
      if (prevDetail) {
        qc.setQueryData<VideoDetail>(['video-detail', videoId], {
          ...prevDetail,
          notes: newNotes,
        });
      }
      qc.setQueriesData<VideoRow[]>({ queryKey: ['videos'] }, (rows) =>
        rows?.map((r) => (r.video_id === videoId ? { ...r, notes: newNotes } : r)),
      );
      return { prevDetail, prevVideos };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevDetail) {
        qc.setQueryData(['video-detail', videoId], ctx.prevDetail);
      }
      if (ctx?.prevVideos) {
        for (const [key, data] of ctx.prevVideos) {
          qc.setQueryData(key, data);
        }
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['video-detail', videoId] });
      qc.invalidateQueries({ queryKey: ['videos'] });
    },
  });
}

export function useUpdateVideoTags(videoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tags, replace = false }: { tags: Record<string, string>; replace?: boolean }) =>
      api.updateVideoTags(videoId, tags, replace),
    onMutate: async ({ tags, replace }) => {
      await qc.cancelQueries({ queryKey: ['video-detail', videoId] });
      const prevDetail = qc.getQueryData<VideoDetail>(['video-detail', videoId]);
      if (prevDetail) {
        const nextTags = replace ? { ...tags } : { ...prevDetail.tags, ...tags };
        Object.keys(nextTags).forEach((k) => {
          if (nextTags[k] === '') delete nextTags[k];
        });
        qc.setQueryData<VideoDetail>(['video-detail', videoId], {
          ...prevDetail,
          tags: nextTags,
        });
      }
      return { prevDetail };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevDetail) {
        qc.setQueryData(['video-detail', videoId], ctx.prevDetail);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['video-detail', videoId] });
      qc.invalidateQueries({ queryKey: ['videos'] });
      qc.invalidateQueries({ queryKey: ['experiments'] });
    },
  });
}

export function useDeleteVideoTag(videoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (tagKey: string) => api.deleteVideoTag(videoId, tagKey),
    onMutate: async (tagKey) => {
      await qc.cancelQueries({ queryKey: ['video-detail', videoId] });
      const prevDetail = qc.getQueryData<VideoDetail>(['video-detail', videoId]);
      if (prevDetail) {
        const nextTags = { ...prevDetail.tags };
        delete nextTags[tagKey];
        qc.setQueryData<VideoDetail>(['video-detail', videoId], {
          ...prevDetail,
          tags: nextTags,
        });
      }
      return { prevDetail };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prevDetail) {
        qc.setQueryData(['video-detail', videoId], ctx.prevDetail);
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['video-detail', videoId] });
      qc.invalidateQueries({ queryKey: ['videos'] });
      qc.invalidateQueries({ queryKey: ['experiments'] });
    },
  });
}
