import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { useToast } from '@astryxdesign/core/Toast';
import type { ThemeMode } from '@astryxdesign/core/theme';
import type { ContentFilter, DateRangeFilter, NavView, PlatformFilter } from './api/types';
import { useIsMobile } from './hooks/useIsMobile';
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
import { CommandPalette } from './components/layout/CommandPalette';
import { MobileBottomDock } from './components/layout/MobileBottomDock';
import { TopBar } from './components/layout/TopBar';
import { ConnectOnboarding } from './components/onboarding/ConnectOnboarding';
import { OverviewView } from './components/overview/OverviewView';
import { CrossPlatformView } from './components/crossplatform/CrossPlatformView';
import { VideosTableView } from './components/videos/VideosTableView';
import { VideoDetailDrawer } from './components/videos/VideoDetailDrawer';
import { CommentsView } from './components/comments/CommentsView';
import { ExperimentsView } from './components/experiments/ExperimentsView';
import { QueueView } from './components/queue/QueueView';
import { SettingsView } from './components/settings/SettingsView';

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
  const [cmdOpen, setCmdOpen] = useState(false);

  const channelsQuery = useChannels();
  const settingsQuery = useSettings();
  const channels = channelsQuery.data ?? [];
  const hasChannels = channels.length > 0;
  const connectedPlatforms = useMemo(
    () => new Set(channels.map((c) => c.platform ?? 'youtube')),
    [channels],
  );
  const platformChannels =
    platform === 'all' ? channels : channels.filter((c) => (c.platform ?? 'youtube') === platform);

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

  const configuredDefaultChannel = (settingsQuery.data?.default_channel_id ?? '').trim();
  const defaultChannelId =
    configuredDefaultChannel === 'all'
      ? 'all'
      : configuredDefaultChannel && platformChannels.some((c) => c.id === configuredDefaultChannel)
        ? configuredDefaultChannel
        : platformChannels.find((c) => /\b(main|default)\b/i.test(c.name) || /(main|default)/i.test(c.id))?.id ??
          platformChannels[0]?.id ??
          'all';
  const effectiveChannelId =
    selectedChannelId === 'all' ||
    (selectedChannelId !== null && platformChannels.some((c) => c.id === selectedChannelId))
      ? selectedChannelId
      : defaultChannelId;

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

  const channelsReady = !channelsQuery.isLoading && !channelsQuery.isError && !settingsQuery.isLoading && hasChannels;
  const hasYoutube = connectedPlatforms.size === 0 || connectedPlatforms.has('youtube');
  const effectiveContentType: ContentFilter =
    platform === 'tiktok' || platform === 'instagram' || !hasYoutube ? 'short' : contentType;

  const syncStatusQuery = useSyncStatus();
  const overviewQuery = useOverview(
    {
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    channelsReady && activeView === 'overview',
  );
  const monetizationQuery = useMonetization(
    effectiveChannelId,
    channelsReady &&
      activeView === 'overview' &&
      hasYoutube &&
      platform !== 'tiktok' &&
      platform !== 'instagram',
  );
  const crossPlatformQuery = useCrossPlatform(
    dateRange,
    channelsReady && activeView === 'cross_platform',
  );
  const videosQuery = useVideos(
    {
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    channelsReady && (activeView === 'overview' || activeView === 'videos' || cmdOpen || mobileSearchOpen),
  );
  const experimentsQuery = useExperiments(
    {
      tag_key: selectedTagKey,
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    channelsReady && activeView === 'experiments',
  );
  const queueQuery = useQueueFeed(
    effectiveChannelId,
    platform,
    channelsReady && (activeView === 'overview' || activeView === 'queue'),
  );
  const overviewCommentsQuery = useComments(
    {
      channel_id: effectiveChannelId,
      platform,
      content_type: effectiveContentType,
      date_range: dateRange,
    },
    channelsReady && activeView === 'overview',
  );
  const syncMutation = useTriggerSync();
  const prevSyncedAtRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const latest = syncStatusQuery.data?.last_synced_at;
    const prev = prevSyncedAtRef.current;
    prevSyncedAtRef.current = latest;
    if (prev && latest && latest !== prev && !syncMutation.isPending) {
      void invalidateDashboardDataQueries(queryClient);
    }
  }, [syncStatusQuery.data?.last_synced_at, syncMutation.isPending, queryClient]);

  const handleSyncNow = (channelIdOverride?: string) => {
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
  };

  const handleQuickRefresh = useCallback(async () => {
    await queryClient.refetchQueries({ type: 'active' });
  }, [queryClient]);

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
      return <ConnectOnboarding onConnected={() => navigateView('overview')} />;
    }

    switch (activeView) {
      case 'overview':
        return (
          <OverviewView
            data={overviewQuery.data}
            monetizationData={monetizationQuery.data}
            queueData={queueQuery.data}
            videos={videosQuery.data ?? []}
            comments={overviewCommentsQuery.data ?? []}
            loading={overviewQuery.isLoading}
            videosLoading={videosQuery.isLoading}
            monetizationLoading={monetizationQuery.isLoading}
            contentType={effectiveContentType}
            dateRange={dateRange}
            onSelectVideo={setSelectedVideoId}
            onNavigateComments={() => navigateView('comments')}
            onNavigateQueue={() => navigateView('queue')}
          />
        );
      case 'cross_platform':
        return (
          <CrossPlatformView
            data={crossPlatformQuery.data}
            loading={crossPlatformQuery.isLoading}
            onSelectVideo={setSelectedVideoId}
          />
        );
      case 'videos':
        return (
          <VideosTableView
            videos={videosQuery.data ?? []}
            loading={videosQuery.isLoading}
            channelId={effectiveChannelId}
            platform={platform}
            contentType={effectiveContentType}
            dateRange={dateRange}
            minViewsForRates={settingsQuery.data?.min_views_for_rate_metrics}
            externalSearch={isMobile ? mobileSearchQuery : undefined}
            onChangeExternalSearch={isMobile ? setMobileSearchQuery : undefined}
            onSelectVideo={setSelectedVideoId}
          />
        );
      case 'comments':
        return (
          <CommentsView
            channelId={effectiveChannelId}
            platform={platform}
            contentType={effectiveContentType}
            dateRange={dateRange}
            externalSearch={isMobile ? mobileSearchQuery : undefined}
            onChangeExternalSearch={isMobile ? setMobileSearchQuery : undefined}
            onSelectVideo={setSelectedVideoId}
          />
        );
      case 'experiments':
        return (
          <ExperimentsView
            data={experimentsQuery.data}
            loading={experimentsQuery.isLoading}
            selectedKey={selectedTagKey}
            onSelectKey={setSelectedTagKey}
            contentType={effectiveContentType}
          />
        );
      case 'queue':
        return (
          <QueueView
            data={queueQuery.data}
            loading={queueQuery.isLoading}
            onOpenSettings={() => navigateView('settings')}
            onSelectVideo={setSelectedVideoId}
          />
        );
      case 'settings':
        return (
          <SettingsView
            channels={channels}
            settings={settingsQuery.data}
            syncStatus={syncStatusQuery.data}
            onSyncChannel={(cid) => handleSyncNow(cid)}
            onDefaultChannelChanged={() => setSelectedChannelId(null)}
          />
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
        onSubmitMobileSearch={() => {
          if (activeView !== 'videos' && activeView !== 'comments') {
            navigateView('videos', { preserveMobileSearch: true });
          }
        }}
        quickSearchVideos={videosQuery.data ?? []}
        onSelectQuickSearchVideo={(videoId) => {
          setSelectedVideoId(videoId);
          setMobileSearchOpen(false);
        }}
        externalMenuOpen={moreMenuOpen}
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
            onSyncNow={() => handleSyncNow()}
            onOpenCommandPalette={() => setCmdOpen(true)}
            onNavigateSettings={() => navigateView('settings')}
          />
        }
        mobileDock={
          <MobileBottomDock
            activeView={activeView}
            onSelectView={(view) => navigateView(view)}
            hasExpiredSessions={Boolean(syncStatusQuery.data?.has_expired_sessions)}
            themeMode={themeMode}
            onChangeThemeMode={onChangeThemeMode}
            channels={platformChannels}
            connectedPlatforms={connectedPlatforms}
            syncStatus={syncStatusQuery.data}
            isSyncing={syncMutation.isPending}
            onSyncNow={() => handleSyncNow()}
            mobileSearchOpen={mobileSearchOpen}
            onMoreMenuOpenChange={setMoreMenuOpen}
          />
        }
      >
        <div
          key={activeView}
          className="bys-view-enter"
          data-direction={viewState.direction ?? undefined}
        >
          {renderMainContent()}
        </div>
      </AppShell>

      <VideoDetailDrawer
        videoId={selectedVideoId}
        onClose={() => setSelectedVideoId(null)}
      />

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        channels={channels}
        connectedPlatforms={connectedPlatforms}
        videos={videosQuery.data ?? []}
        onSelectView={(view) => navigateView(view)}
        onSelectChannel={handleSelectChannel}
        onSelectVideo={setSelectedVideoId}
        onSyncNow={handleSyncNow}
      />
    </>
  );
};

export default App;
