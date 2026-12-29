import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Banner, Button, Skeleton, useToast, VStack } from './ui';
import type { ThemeMode } from './theme';
import { api } from './api/client';
import type {
  Channel,
  CommentItem,
  ContentFilter,
  DateRangeFilter,
  NavView,
  PlatformFilter,
  VideoRow,
} from './api/types';
import { useIsMobile } from './hooks/useIsMobile';
import { useLiveMetrics } from './hooks/useLiveMetrics';
import {
  invalidateDashboardDataQueries,
  useChannels,
  useComments,
  useCrossPlatform,
  useExperiments,
  useMonetization,
  useOverview,
  useQueueFeed,
  useSettings,
  useSyncStatus,
  useTriggerSync,
  useVideos,
} from './hooks/useDashboardData';
import { AppShell } from './components/layout/AppShell';
import { MobileBottomDock } from './components/layout/MobileBottomDock';
import { TopBar } from './components/layout/TopBar';
import { OverviewView } from './components/overview/OverviewView';
import { LiveTickProvider, type LiveTickContextValue } from './contexts/LiveTickContext';

const loadVideosTableView = () =>
  import('./components/videos/VideosTableView').then((m) => ({ default: m.VideosTableView }));
const loadCommentsView = () =>
  import('./components/comments/CommentsView').then((m) => ({ default: m.CommentsView }));
const loadExperimentsView = () =>
  import('./components/experiments/ExperimentsView').then((m) => ({ default: m.ExperimentsView }));
const loadQueueView = () =>
  import('./components/queue/QueueView').then((m) => ({ default: m.QueueView }));
const loadCrossPlatformView = () =>
  import('./components/crossplatform/CrossPlatformView').then((m) => ({
    default: m.CrossPlatformView,
  }));
const loadSettingsView = () =>
  import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView }));
const loadConnectOnboarding = () =>
  import('./components/onboarding/ConnectOnboarding').then((m) => ({
    default: m.ConnectOnboarding,
  }));
const loadVideoDetailDrawer = () =>
  import('./components/videos/VideoDetailDrawer').then((m) => ({
    default: m.VideoDetailDrawer,
  }));
const loadCommandPalette = () =>
  import('./components/layout/CommandPalette').then((m) => ({ default: m.CommandPalette }));

const VideosTableView = lazy(loadVideosTableView);
const CommentsView = lazy(loadCommentsView);
const ExperimentsView = lazy(loadExperimentsView);
const QueueView = lazy(loadQueueView);
const CrossPlatformView = lazy(loadCrossPlatformView);
const SettingsView = lazy(loadSettingsView);
const ConnectOnboarding = lazy(loadConnectOnboarding);
const VideoDetailDrawer = lazy(loadVideoDetailDrawer);
const CommandPalette = lazy(loadCommandPalette);

const VIEW_PREFETCHERS: Partial<Record<NavView, () => Promise<unknown>>> = {
  videos: loadVideosTableView,
  comments: loadCommentsView,
  experiments: loadExperimentsView,
  queue: loadQueueView,
  cross_platform: loadCrossPlatformView,
  settings: loadSettingsView,
};

const LAST_CHANNEL_STORAGE_KEY = 'bys_last_channel_id';
const LIVE_ENABLED_STORAGE_KEY = 'bys_live_metrics_enabled';
const EMPTY_CHANNELS: Channel[] = [];
const EMPTY_VIDEOS: VideoRow[] = [];
const EMPTY_COMMENTS: CommentItem[] = [];

const ViewLoadingFallback: React.FC = () => (
  <VStack gap={4}>
    <Skeleton height={44} />
    <Skeleton height={280} />
  </VStack>
);

interface AppProps {
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
}

interface ViewState {
  view: NavView;
  direction: 'forward' | 'backward' | null;
}

const VIEW_ORDER: NavView[] = [
  'overview',
  'videos',
  'comments',
  'queue',
  'experiments',
  'cross_platform',
  'settings',
];

export const App: React.FC<AppProps> = ({ themeMode, onChangeThemeMode }) => {
  const showToast = useToast();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const [viewState, setViewState] = useState<ViewState>({
    view: 'overview',
    direction: null,
  });
  const activeView = viewState.view;
  const [mobileSearchQuery, setMobileSearchQuery] = useState('');
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const navigateView = useCallback(
    (next: NavView, options?: { preserveMobileSearch?: boolean }) => {
      if (!options?.preserveMobileSearch) {
        setMobileSearchQuery('');
        setMobileSearchOpen(false);
      }
      setViewState((prev) =>
        prev.view === next
          ? prev
          : {
              view: next,
              direction:
                VIEW_ORDER.indexOf(next) >= VIEW_ORDER.indexOf(prev.view)
                  ? 'forward'
                  : 'backward',
            },
      );
    },
    [],
  );
  const [platform, setPlatform] = useState<PlatformFilter>('all');
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [contentType, setContentType] = useState<ContentFilter>('all');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('28d');
  const [selectedTagKey, setSelectedTagKey] = useState<string | undefined>(undefined);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [hasOpenedDrawer, setHasOpenedDrawer] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [hasOpenedCmd, setHasOpenedCmd] = useState(false);
  const [cachedChannelId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(LAST_CHANNEL_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [liveEnabled, setLiveEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(LIVE_ENABLED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const handleToggleLive = useCallback(() => {
    setLiveEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(LIVE_ENABLED_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const prefetchTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setHasOpenedCmd(true);
        setCmdOpen((prev) => !prev);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (selectedVideoId !== null) {
      setHasOpenedDrawer(true);
    }
  }, [selectedVideoId]);

  useEffect(() => {
    if (cmdOpen) {
      setHasOpenedCmd(true);
    }
  }, [cmdOpen]);

  useEffect(() => {
    return () => {
      if (prefetchTimerRef.current !== null) {
        window.clearTimeout(prefetchTimerRef.current);
      }
    };
  }, []);

  const handlePrefetchView = useCallback((view: NavView) => {
    const loader = VIEW_PREFETCHERS[view];
    if (loader) {
      void loader();
    }
  }, []);

  const handlePrefetchVideo = useCallback(
    (videoId: string) => {
      setHasOpenedDrawer(true);
      void loadVideoDetailDrawer();
      if (prefetchTimerRef.current !== null) {
        window.clearTimeout(prefetchTimerRef.current);
      }
      prefetchTimerRef.current = window.setTimeout(() => {
        prefetchTimerRef.current = null;
        void queryClient.prefetchQuery({
          queryKey: ['video-detail', videoId],
          queryFn: () => api.getVideoDetail(videoId),
          staleTime: 60_000,
        });
      }, 150);
    },
    [queryClient],
  );

  const channelsQuery = useChannels();
  const settingsQuery = useSettings();
  const channels = channelsQuery.data ?? EMPTY_CHANNELS;
  const hasChannels = channels.length > 0;
  const connectedPlatforms = useMemo(
    () => new Set(channels.map((c) => c.platform ?? 'youtube')),
    [channels],
  );
  const platformChannels = useMemo(
    () =>
      platform === 'all'
        ? channels
        : channels.filter((c) => (c.platform ?? 'youtube') === platform),
    [channels, platform],
  );

  useEffect(() => {
    if (channelsQuery.isLoading || channelsQuery.isError) return;
    if (connectedPlatforms.size <= 1) {
      if (platform !== 'all') {
        setPlatform('all');
        setSelectedChannelId(null);
      }
      if (activeView === 'cross_platform') {
        navigateView('overview');
      }
    } else if (platform !== 'all' && !connectedPlatforms.has(platform)) {
      setPlatform('all');
      setSelectedChannelId(null);
    }
  }, [
    channelsQuery.isLoading,
    channelsQuery.isError,
    connectedPlatforms,
    platform,
    activeView,
    navigateView,
  ]);

  useEffect(() => {
    if (selectedVideoId !== null || cmdOpen) {
      if (cmdOpen || (activeView !== 'videos' && activeView !== 'comments')) {
        setMobileSearchOpen(false);
      }
      window.dispatchEvent(new CustomEvent('bys:dismiss-overlays'));
    }
  }, [selectedVideoId, cmdOpen, activeView]);

  const channelsReady =
    !channelsQuery.isLoading && !channelsQuery.isError && !settingsQuery.isLoading && hasChannels;
  const isBootingWithCache =
    (channelsQuery.isLoading || settingsQuery.isLoading) &&
    !channelsQuery.isError &&
    Boolean(cachedChannelId);
  const canBootQueries = channelsReady || isBootingWithCache;

  const configuredDefaultChannel = (settingsQuery.data?.default_channel_id ?? '').trim();
  const defaultChannelId =
    configuredDefaultChannel === 'all'
      ? 'all'
      : configuredDefaultChannel && platformChannels.some((c) => c.id === configuredDefaultChannel)
        ? configuredDefaultChannel
        : platformChannels.find((c) => /\b(main|default)\b/i.test(c.name) || /(main|default)/i.test(c.id))?.id ??
          platformChannels[0]?.id ??
          'all';
  const resolvedChannelId =
    selectedChannelId === 'all' ||
    (selectedChannelId !== null && platformChannels.some((c) => c.id === selectedChannelId))
      ? selectedChannelId
      : defaultChannelId;
  const effectiveChannelId = isBootingWithCache ? cachedChannelId! : resolvedChannelId;

  useEffect(() => {
    try {
      if (channelsReady) {
        window.localStorage.setItem(LAST_CHANNEL_STORAGE_KEY, effectiveChannelId);
      } else if (!channelsQuery.isLoading && !channelsQuery.isError && !hasChannels) {
        window.localStorage.removeItem(LAST_CHANNEL_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [
    channelsReady,
    channelsQuery.isLoading,
    channelsQuery.isError,
    hasChannels,
    effectiveChannelId,
  ]);

  const handleChangePlatform = useCallback((next: PlatformFilter) => {
    setPlatform(next);
    setSelectedChannelId(null);
    setSelectedTagKey(undefined);
  }, []);

  const handleSelectChannel = useCallback(
    (channelId: string) => {
      if (channelId !== 'all') {
        const ch = channels.find((c) => c.id === channelId);
        if (ch && platform !== 'all' && (ch.platform ?? 'youtube') !== platform) {
          setPlatform(ch.platform ?? 'youtube');
        }
      }
      setSelectedChannelId(channelId);
      setSelectedTagKey(undefined);
    },
    [channels, platform],
  );

  const hasYoutube = connectedPlatforms.size === 0 || connectedPlatforms.has('youtube');
  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === effectiveChannelId) ?? null,
    [channels, effectiveChannelId],
  );
  const activePlatform: PlatformFilter =
    effectiveChannelId !== 'all' && selectedChannel
      ? (selectedChannel.platform ?? 'youtube')
      : platform;
  const effectiveContentType: ContentFilter =
    activePlatform === 'tiktok'
      ? 'all'
      : activePlatform === 'instagram'
        ? contentType === 'long_form'
          ? 'all'
          : contentType
        : activePlatform === 'youtube'
          ? contentType === 'post'
            ? 'all'
            : contentType
          : contentType;

  const syncStatusQuery = useSyncStatus();
  const overviewQuery = useOverview(
    {
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    canBootQueries && activeView === 'overview',
    true,
  );
  const monetizationQuery = useMonetization(
    effectiveChannelId,
    canBootQueries &&
      activeView === 'overview' &&
      hasYoutube &&
      (activePlatform === 'all' || activePlatform === 'youtube'),
  );
  const crossPlatformQuery = useCrossPlatform(
    dateRange,
    canBootQueries && activeView === 'cross_platform',
  );
  const videosQuery = useVideos(
    {
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    canBootQueries && (activeView === 'videos' || cmdOpen || mobileSearchOpen),
  );
  const experimentsQuery = useExperiments(
    {
      tag_key: selectedTagKey,
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    canBootQueries && activeView === 'experiments',
  );
  const queueQuery = useQueueFeed(
    effectiveChannelId,
    platform,
    canBootQueries && (activeView === 'overview' || activeView === 'queue'),
  );
  const overviewCommentsQuery = useComments(
    {
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    canBootQueries && activeView === 'overview',
  );
  const syncMutation = useTriggerSync();
  const prevSyncTokenRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const data = syncStatusQuery.data;
    if (!data) return;
    const latestRun = data.recent_runs?.[0];
    const nextToken = `${data.last_synced_at ?? ''}|${latestRun?.id ?? ''}:${latestRun?.status ?? ''}:${latestRun?.finished_at ?? ''}`;
    const prevToken = prevSyncTokenRef.current;
    prevSyncTokenRef.current = nextToken;
    if (
      prevToken !== undefined &&
      nextToken !== prevToken &&
      latestRun?.status !== 'running' &&
      !syncMutation.isPending
    ) {
      void invalidateDashboardDataQueries(queryClient);
    }
  }, [syncStatusQuery.data, syncMutation.isPending, queryClient]);

  const handleSyncNow = useCallback(
    (channelIdOverride?: string) => {
      const targetId = channelIdOverride ?? effectiveChannelId;
      syncMutation.mutate(
        { channelId: targetId, tier: 'manual' },
        {
          onSuccess: (res) => {
            const expired = res.results.some((r) => r.status === 'session_expired');
            if (expired) {
              showToast({
                type: 'error',
                body: 'One or more Studio sessions expired. Refresh session in Settings.',
                autoHideDuration: 5000,
              });
            } else {
              showToast({
                type: 'info',
                body: `Sync complete (${res.results.length} channel${res.results.length === 1 ? '' : 's'} checked).`,
                autoHideDuration: 4000,
              });
            }
          },
          onError: (err) => {
            showToast({
              type: 'error',
              body: err instanceof Error ? err.message : 'Sync failed',
              autoHideDuration: 5000,
            });
          },
        },
      );
    },
    [effectiveChannelId, syncMutation, showToast],
  );

  const handleSyncTopBar = useCallback(() => {
    handleSyncNow();
  }, [handleSyncNow]);

  const handleQuickRefresh = useCallback(async () => {
    await queryClient.refetchQueries({ type: 'active' });
  }, [queryClient]);

  const handleCloseDrawer = useCallback(() => setSelectedVideoId(null), []);
  const handleNavigateComments = useCallback(() => navigateView('comments'), [navigateView]);
  const handleNavigateQueue = useCallback(() => navigateView('queue'), [navigateView]);
  const handleNavigateSettings = useCallback(() => navigateView('settings'), [navigateView]);
  const handleOpenCommandPalette = useCallback(() => {
    setHasOpenedCmd(true);
    setCmdOpen(true);
  }, []);
  const handleSubmitMobileSearch = useCallback(() => {
    if (activeView !== 'videos' && activeView !== 'comments') {
      navigateView('videos', { preserveMobileSearch: true });
    }
  }, [activeView, navigateView]);
  const handleSelectQuickSearchVideo = useCallback((videoId: string) => {
    setSelectedVideoId(videoId);
    setMobileSearchOpen(false);
  }, []);
  const handleOnConnected = useCallback(() => navigateView('overview'), [navigateView]);
  const handleDefaultChannelChanged = useCallback(() => setSelectedChannelId(null), []);

  const resolvedVideos = videosQuery.data ?? overviewQuery.data?.videos ?? EMPTY_VIDEOS;

  const liveMetrics = useLiveMetrics({
    channelId: effectiveChannelId,
    enabled: liveEnabled && channelsReady && activePlatform === 'youtube',
  });

  const liveVideoMap = useMemo(() => {
    if (
      !liveEnabled ||
      activePlatform !== 'youtube' ||
      !liveMetrics.data ||
      liveMetrics.data.channel_id !== effectiveChannelId
    ) {
      return null;
    }
    const map = new Map<string, (typeof liveMetrics.data.videos)[number]>();
    for (const v of liveMetrics.data.videos) {
      map.set(v.video_id, v);
    }
    return map;
  }, [liveEnabled, liveMetrics.data, effectiveChannelId]);

  const liveTickValue = useMemo<LiveTickContextValue>(() => {
    const activeData =
      liveEnabled && liveMetrics.data && liveMetrics.data.channel_id === effectiveChannelId
        ? liveMetrics.data
        : null;
    if (!liveEnabled || effectiveChannelId === 'all') {
      return {
        enabled: false,
        fetchedAt: null,
        channelId: effectiveChannelId,
        subscriberActive: false,
        totalViewsActive: false,
        liveVideoMap: null,
      };
    }
    return {
      enabled: true,
      fetchedAt: activeData?.fetched_at ?? null,
      channelId: effectiveChannelId,
      subscriberActive: activeData?.subscriber_count != null,
      totalViewsActive: Boolean(activeData),
      liveVideoMap,
    };
  }, [liveEnabled, effectiveChannelId, liveMetrics.data, liveVideoMap]);

  const liveOverlaidVideos = useMemo(() => {
    if (!liveVideoMap || liveVideoMap.size === 0) return resolvedVideos;
    let changed = false;
    const next = resolvedVideos.map((v) => {
      const lv = liveVideoMap.get(v.video_id);
      if (!lv) return v;
      const nextViews = lv.views != null ? Math.max(v.views, lv.views) : v.views;
      const nextLikes = lv.likes ?? v.likes;
      const nextComments = lv.comments ?? v.comments;
      if (nextViews === v.views && nextLikes === v.likes && nextComments === v.comments) {
        return v;
      }
      changed = true;
      return {
        ...v,
        views: nextViews,
        likes: nextLikes,
        comments: nextComments,
      };
    });
    return changed ? next : resolvedVideos;
  }, [resolvedVideos, liveVideoMap]);

  const liveOverlaidOverview = useMemo(() => {
    const base = overviewQuery.data;
    if (
      !base ||
      overviewQuery.isPlaceholderData ||
      !liveEnabled ||
      !liveMetrics.data ||
      liveMetrics.data.channel_id !== effectiveChannelId
    ) {
      return base;
    }
    let videoViewDelta = 0;
    let nextVideos = base.videos;
    if (liveVideoMap && liveVideoMap.size > 0) {
      if (base.videos) {
        let vidsChanged = false;
        const overlaid = base.videos.map((v) => {
          const lv = liveVideoMap.get(v.video_id);
          if (!lv) return v;
          const nextV = lv.views != null ? Math.max(v.views, lv.views) : v.views;
          const nextL = lv.likes ?? v.likes;
          const nextC = lv.comments ?? v.comments;
          if (nextV > v.views) {
            videoViewDelta += nextV - v.views;
          }
          if (nextV === v.views && nextL === v.likes && nextC === v.comments) {
            return v;
          }
          vidsChanged = true;
          return { ...v, views: nextV, likes: nextL, comments: nextC };
        });
        if (vidsChanged) nextVideos = overlaid;
      } else {
        for (const v of resolvedVideos) {
          const lv = liveVideoMap.get(v.video_id);
          if (lv && lv.views != null && lv.views > v.views) {
            videoViewDelta += lv.views - v.views;
          }
        }
      }
    }
    const nextSubs = liveMetrics.data.subscriber_count ?? base.kpis.total_subscribers;
    const nextViews = base.kpis.total_views + videoViewDelta;
    if (
      nextSubs === base.kpis.total_subscribers &&
      nextViews === base.kpis.total_views &&
      nextVideos === base.videos
    ) {
      return base;
    }
    return {
      ...base,
      kpis: {
        ...base.kpis,
        total_subscribers: nextSubs,
        total_views: nextViews,
        views_last_24h:
          base.kpis.views_last_24h != null
            ? base.kpis.views_last_24h + videoViewDelta
            : base.kpis.views_last_24h,
      },
      videos: nextVideos,
    };
  }, [
    overviewQuery.data,
    overviewQuery.isPlaceholderData,
    liveEnabled,
    liveMetrics.data,
    effectiveChannelId,
    liveVideoMap,
    resolvedVideos,
  ]);

  const renderMainContent = () => {
    if (channelsQuery.isError) {
      return (
        <Banner
          status="error"
          role="alert"
          title="Could not connect to the Better YouTube Studio backend"
          description={
            channelsQuery.error instanceof Error
              ? channelsQuery.error.message
              : 'The API server is unreachable or returned an unexpected error.'
          }
          endContent={
            <Button
              size="sm"
              variant="secondary"
              label="Retry"
              onClick={() => channelsQuery.refetch()}
            />
          }
        />
      );
    }

    if (!channelsQuery.isLoading && !hasChannels && activeView !== 'settings' && activeView !== 'queue') {
      return (
        <Suspense fallback={<ViewLoadingFallback />}>
          <ConnectOnboarding onConnected={handleOnConnected} />
        </Suspense>
      );
    }

    switch (activeView) {
      case 'overview':
        return (
          <OverviewView
            data={liveOverlaidOverview}
            monetizationData={monetizationQuery.data}
            queueData={queueQuery.data}
            videos={liveOverlaidVideos}
            comments={overviewCommentsQuery.data ?? EMPTY_COMMENTS}
            loading={overviewQuery.isLoading}
            videosLoading={overviewQuery.isLoading || videosQuery.isLoading}
            monetizationLoading={monetizationQuery.isLoading}
            platform={activePlatform}
            connectedPlatforms={connectedPlatforms}
            onChangePlatform={handleChangePlatform}
            contentType={effectiveContentType}
            dateRange={dateRange}
            onSelectVideo={setSelectedVideoId}
            onPrefetchVideo={handlePrefetchVideo}
            onNavigateComments={handleNavigateComments}
            onNavigateQueue={handleNavigateQueue}
          />
        );
      case 'cross_platform':
        return (
          <Suspense fallback={<ViewLoadingFallback />}>
            <CrossPlatformView
              data={crossPlatformQuery.data}
              loading={crossPlatformQuery.isLoading}
              onSelectVideo={setSelectedVideoId}
            />
          </Suspense>
        );
      case 'videos':
        return (
          <Suspense fallback={<ViewLoadingFallback />}>
            <VideosTableView
              videos={liveOverlaidVideos}
              loading={videosQuery.isLoading}
              channelId={effectiveChannelId}
              platform={activePlatform}
              contentType={effectiveContentType}
              dateRange={dateRange}
              minViewsForRates={settingsQuery.data?.min_views_for_rate_metrics}
              externalSearch={isMobile ? mobileSearchQuery : undefined}
              onChangeExternalSearch={isMobile ? setMobileSearchQuery : undefined}
              onSelectVideo={setSelectedVideoId}
              onPrefetchVideo={handlePrefetchVideo}
            />
          </Suspense>
        );
      case 'comments':
        return (
          <Suspense fallback={<ViewLoadingFallback />}>
            <CommentsView
              channelId={effectiveChannelId}
              platform={activePlatform}
              contentType={effectiveContentType}
              dateRange={dateRange}
              externalSearch={isMobile ? mobileSearchQuery : undefined}
              onChangeExternalSearch={isMobile ? setMobileSearchQuery : undefined}
              onSelectVideo={setSelectedVideoId}
            />
          </Suspense>
        );
      case 'experiments':
        return (
          <Suspense fallback={<ViewLoadingFallback />}>
            <ExperimentsView
              data={experimentsQuery.data}
              loading={experimentsQuery.isLoading}
              selectedKey={selectedTagKey}
              onSelectKey={setSelectedTagKey}
              contentType={effectiveContentType}
            />
          </Suspense>
        );
      case 'queue':
        return (
          <Suspense fallback={<ViewLoadingFallback />}>
            <QueueView
              data={queueQuery.data}
              loading={queueQuery.isLoading}
              onOpenSettings={handleNavigateSettings}
              onSelectVideo={setSelectedVideoId}
            />
          </Suspense>
        );
      case 'settings':
        return (
          <Suspense fallback={<ViewLoadingFallback />}>
            <SettingsView
              channels={channels}
              settings={settingsQuery.data}
              syncStatus={syncStatusQuery.data}
              onSyncChannel={handleSyncNow}
              onDefaultChannelChanged={handleDefaultChannelChanged}
            />
          </Suspense>
        );
    }
  };

  const expiredBanner =
    syncStatusQuery.data?.has_expired_sessions && activeView !== 'settings' ? (
      <Banner
        status="warning"
        container="section"
        title={`Studio session expired for ${syncStatusQuery.data.expired_channels.join(', ')}`}
        description="Re-run the local login CLI or import fresh cookies in Settings."
        endContent={
          <Button
            size="sm"
            variant="secondary"
            label="Fix in Settings"
            onClick={() => navigateView('settings')}
          />
        }
      />
    ) : undefined;

  return (
    <>
      <AppShell
        activeView={activeView}
        onSelectView={navigateView}
        onPrefetchView={handlePrefetchView}
        onPrefetchVideo={handlePrefetchVideo}
        channelCount={channels.length}
        hasExpiredSessions={Boolean(syncStatusQuery.data?.has_expired_sessions)}
        themeMode={themeMode}
        onChangeThemeMode={onChangeThemeMode}
        syncStatus={syncStatusQuery.data}
        isSyncing={syncMutation.isPending}
        onQuickRefresh={handleQuickRefresh}
        banner={expiredBanner}
        channels={platformChannels}
        allChannels={channels}
        connectedPlatforms={connectedPlatforms}
        platform={platform}
        onChangePlatform={handleChangePlatform}
        selectedChannelId={effectiveChannelId}
        onSelectChannel={handleSelectChannel}
        contentType={effectiveContentType}
        onChangeContentType={setContentType}
        dateRange={dateRange}
        onChangeDateRange={setDateRange}
        mobileSearchQuery={mobileSearchQuery}
        onChangeMobileSearchQuery={setMobileSearchQuery}
        mobileSearchOpen={mobileSearchOpen}
        onChangeMobileSearchOpen={setMobileSearchOpen}
        onSubmitMobileSearch={handleSubmitMobileSearch}
        quickSearchVideos={resolvedVideos}
        onSelectQuickSearchVideo={handleSelectQuickSearchVideo}
        externalMenuOpen={moreMenuOpen}
        liveEnabled={liveEnabled}
        onToggleLive={handleToggleLive}
        liveState={liveMetrics}
        topBar={
          <TopBar
            channels={platformChannels}
            connectedPlatforms={connectedPlatforms}
            platform={platform}
            onChangePlatform={handleChangePlatform}
            selectedChannelId={effectiveChannelId}
            onSelectChannel={handleSelectChannel}
            contentType={effectiveContentType}
            onChangeContentType={setContentType}
            dateRange={dateRange}
            onChangeDateRange={setDateRange}
            syncStatus={syncStatusQuery.data}
            isSyncing={syncMutation.isPending}
            onSyncNow={handleSyncTopBar}
            onOpenCommandPalette={handleOpenCommandPalette}
            onNavigateSettings={handleNavigateSettings}
            liveEnabled={liveEnabled}
            onToggleLive={handleToggleLive}
            liveState={liveMetrics}
          />
        }
        mobileDock={
          <MobileBottomDock
            activeView={activeView}
            onSelectView={navigateView}
            onPrefetchView={handlePrefetchView}
            hasExpiredSessions={Boolean(syncStatusQuery.data?.has_expired_sessions)}
            themeMode={themeMode}
            onChangeThemeMode={onChangeThemeMode}
            channels={platformChannels}
            connectedPlatforms={connectedPlatforms}
            syncStatus={syncStatusQuery.data}
            isSyncing={syncMutation.isPending}
            onSyncNow={handleSyncTopBar}
            mobileSearchOpen={mobileSearchOpen}
            onMoreMenuOpenChange={setMoreMenuOpen}
          />
        }
      >
        <LiveTickProvider value={liveTickValue}>
          <div
            key={activeView}
            className="bys-view-enter"
            data-direction={viewState.direction ?? undefined}
          >
            {renderMainContent()}
          </div>
        </LiveTickProvider>
      </AppShell>

      {hasOpenedDrawer && (
        <Suspense fallback={null}>
          <VideoDetailDrawer
            videoId={selectedVideoId}
            onClose={handleCloseDrawer}
          />
        </Suspense>
      )}

      {(hasOpenedCmd || cmdOpen) && (
        <Suspense fallback={null}>
          <CommandPalette
            open={cmdOpen}
            onOpenChange={setCmdOpen}
            channels={channels}
            connectedPlatforms={connectedPlatforms}
            videos={resolvedVideos}
            onSelectView={navigateView}
            onSelectChannel={handleSelectChannel}
            onSelectVideo={setSelectedVideoId}
            onSyncNow={handleSyncTopBar}
          />
        </Suspense>
      )}
    </>
  );
};

export default App;
