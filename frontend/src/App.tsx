import React, { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { useAppToast } from '@/components/ui';
import type { ContentFilter, DateRangeFilter, NavView, PlatformFilter } from './api/types';
import type { ThemeMode } from './theme';
import {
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
  const { notify } = useAppToast();
  const queryClient = useQueryClient();
  const [viewState, setViewState] = useState<ViewState>({
    view: 'overview',
    direction: null,
  });
  const activeView = viewState.view;
  const navigateView = useCallback((next: NavView) => {
    setViewState((prev) =>
      prev.view === next
        ? prev
        : {
            view: next,
            direction: VIEW_ORDER.indexOf(next) >= VIEW_ORDER.indexOf(prev.view) ? 'forward' : 'backward',
          },
    );
  }, []);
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
  const platformChannels =
    platform === 'all' ? channels : channels.filter((c) => (c.platform ?? 'youtube') === platform);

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
  const effectiveContentType: ContentFilter =
    platform === 'tiktok' || platform === 'instagram' ? 'short' : contentType;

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
    channelsReady && activeView === 'overview' && platform !== 'tiktok' && platform !== 'instagram',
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
    channelsReady && (activeView === 'overview' || activeView === 'videos' || cmdOpen),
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

  const handleSyncNow = (channelIdOverride?: string) => {
    const targetId = channelIdOverride ?? effectiveChannelId;
    syncMutation.mutate(
      { channelId: targetId, tier: 'manual' },
      {
        onSuccess: (res) => {
          const expired = res.results.some((r) => r.status === 'session_expired');
          if (expired) {
            notify({
              tone: 'error',
              title: 'Session expired',
              description: 'One or more Studio sessions expired. Refresh session in Settings.',
            });
          } else {
            notify({
              tone: 'info',
              title: 'Sync complete',
              description: `${res.results.length} channel${res.results.length === 1 ? '' : 's'} checked.`,
            });
          }
        },
        onError: (err) => {
          notify({
            tone: 'error',
            title: 'Sync failed',
            description: err instanceof Error ? err.message : 'Sync failed',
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
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3.5 text-[var(--lg-text-primary)] backdrop-blur-xl dark:border-rose-400/25 dark:bg-rose-400/12"
        >
          <div className="flex min-w-0 items-start gap-3">
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-rose-600 dark:text-rose-400"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-[14px] font-semibold">
                Could not connect to the Better YouTube Studio backend
              </div>
              <p className="mt-0.5 text-[13px] text-[var(--lg-text-secondary)]">
                {channelsQuery.error instanceof Error
                  ? channelsQuery.error.message
                  : 'The API server is unreachable or returned an unexpected error.'}
              </p>
            </div>
          </div>
          <GlassButton size="sm" onClick={() => channelsQuery.refetch()}>
            Retry
          </GlassButton>
        </div>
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
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/12 px-4 py-3 text-[var(--lg-text-primary)] backdrop-blur-xl dark:border-amber-400/25 dark:bg-amber-400/12">
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertTriangle
            size={17}
            className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold">
              Studio session expired for {syncStatusQuery.data.expired_channels.join(', ')}
            </div>
            <p className="text-[12.5px] text-[var(--lg-text-secondary)]">
              Re-run the local login CLI or import fresh cookies in Settings.
            </p>
          </div>
        </div>
        <GlassButton size="sm" onClick={() => navigateView('settings')}>
          Fix in Settings
        </GlassButton>
      </div>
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
        onSyncNow={() => handleSyncNow()}
        onOpenCommandPalette={() => setCmdOpen(true)}
        onQuickRefresh={handleQuickRefresh}
        banner={expiredBanner}
        topBar={
          <TopBar
            channels={platformChannels}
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
            onNavigateSettings={() => navigateView('settings')}
          />
        }
        mobileDock={
          <MobileBottomDock
            activeView={activeView}
            onSelectView={navigateView}
            hasExpiredSessions={Boolean(syncStatusQuery.data?.has_expired_sessions)}
            themeMode={themeMode}
            onChangeThemeMode={onChangeThemeMode}
            channels={platformChannels}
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
        videos={videosQuery.data ?? []}
        onSelectView={navigateView}
        onSelectChannel={handleSelectChannel}
        onSelectVideo={setSelectedVideoId}
        onSyncNow={handleSyncNow}
      />
    </>
  );
};

export default App;
