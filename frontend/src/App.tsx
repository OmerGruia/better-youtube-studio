import React, { useState } from 'react';
import { Alert, Box, Snackbar } from '@mui/material';
import type { ContentFilter, DateRangeFilter, NavView } from './api/types';
import {
  useChannels,
  useComments,
  useExperiments,
  useOverview,
  useQueueFeed,
  useSettings,
  useSyncStatus,
  useTriggerSync,
  useVideos,
} from './hooks/useDashboardData';
import { AppShell } from './components/layout/AppShell';
import { CommandPalette } from './components/layout/CommandPalette';
import { TopBar } from './components/layout/TopBar';
import { ConnectOnboarding } from './components/onboarding/ConnectOnboarding';
import { OverviewView } from './components/overview/OverviewView';
import { VideosTableView } from './components/videos/VideosTableView';
import { VideoDetailDrawer } from './components/videos/VideoDetailDrawer';
import { CommentsView } from './components/comments/CommentsView';
import { ExperimentsView } from './components/experiments/ExperimentsView';
import { QueueView } from './components/queue/QueueView';
import { SettingsView } from './components/settings/SettingsView';

export const App: React.FC = () => {
  const [activeView, setActiveView] = useState<NavView>('overview');
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [contentType, setContentType] = useState<ContentFilter>('all');
  const [dateRange, setDateRange] = useState<DateRangeFilter>('28d');
  const [selectedTagKey, setSelectedTagKey] = useState<string | undefined>(undefined);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ severity: 'success' | 'warning' | 'error'; message: string } | null>(null);

  const channelsQuery = useChannels();
  const channels = channelsQuery.data ?? [];
  const hasChannels = channels.length > 0;

  const defaultChannelId =
    channels.find((c) => /\b(main|default)\b/i.test(c.name) || /(main|default)/i.test(c.id))?.id ??
    channels[0]?.id ??
    'all';
  const effectiveChannelId =
    selectedChannelId === 'all' ||
    (selectedChannelId !== null && channels.some((c) => c.id === selectedChannelId))
      ? selectedChannelId
      : defaultChannelId;

  const channelsReady = !channelsQuery.isLoading && hasChannels;

  const syncStatusQuery = useSyncStatus();
  const overviewQuery = useOverview(
    {
      channel_id: effectiveChannelId,
      content_type: contentType,
      date_range: dateRange,
    },
    channelsReady && activeView === 'overview',
  );
  const videosQuery = useVideos(
    {
      channel_id: effectiveChannelId,
      content_type: contentType,
      date_range: dateRange,
    },
    channelsReady && (activeView === 'overview' || activeView === 'videos' || cmdOpen),
  );
  const experimentsQuery = useExperiments(
    {
      tag_key: selectedTagKey,
      channel_id: effectiveChannelId,
      content_type: contentType,
      date_range: dateRange,
    },
    channelsReady && activeView === 'experiments',
  );
  const queueQuery = useQueueFeed(
    effectiveChannelId,
    channelsReady && (activeView === 'overview' || activeView === 'queue'),
  );
  const overviewCommentsQuery = useComments(
    {
      channel_id: effectiveChannelId,
      content_type: contentType,
      date_range: dateRange,
    },
    channelsReady && activeView === 'overview',
  );
  const settingsQuery = useSettings();
  const syncMutation = useTriggerSync();

  const handleSyncNow = (channelIdOverride?: string) => {
    const targetId = channelIdOverride ?? effectiveChannelId;
    syncMutation.mutate(
      { channelId: targetId, tier: 'manual' },
      {
        onSuccess: (res) => {
          const expired = res.results.some((r) => r.status === 'session_expired');
          if (expired) {
            setToast({
              severity: 'warning',
              message: 'One or more Studio sessions expired. Refresh session in Settings.',
            });
          } else {
            setToast({
              severity: 'success',
              message: `Sync complete (${res.results.length} channel${res.results.length === 1 ? '' : 's'} checked).`,
            });
          }
        },
        onError: (err) => {
          setToast({
            severity: 'error',
            message: err instanceof Error ? err.message : 'Sync failed',
          });
        },
      },
    );
  };

  const renderMainContent = () => {
    // Zero-demo-data first-run onboarding when no channels exist (except Settings/Queue which remain accessible)
    if (!channelsQuery.isLoading && !hasChannels && activeView !== 'settings' && activeView !== 'queue') {
      return <ConnectOnboarding onConnected={() => setActiveView('overview')} />;
    }

    switch (activeView) {
      case 'overview':
        return (
          <OverviewView
            data={overviewQuery.data}
            queueData={queueQuery.data}
            videos={videosQuery.data ?? []}
            comments={overviewCommentsQuery.data ?? []}
            loading={overviewQuery.isLoading}
            contentType={contentType}
            dateRange={dateRange}
            onSelectVideo={setSelectedVideoId}
            onNavigateComments={() => setActiveView('comments')}
          />
        );
      case 'videos':
        return (
          <VideosTableView
            videos={videosQuery.data ?? []}
            loading={videosQuery.isLoading}
            contentType={contentType}
            onSelectVideo={setSelectedVideoId}
          />
        );
      case 'comments':
        return (
          <CommentsView
            channelId={effectiveChannelId}
            contentType={contentType}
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
            contentType={contentType}
          />
        );
      case 'queue':
        return (
          <QueueView
            data={queueQuery.data}
            loading={queueQuery.isLoading}
            onOpenSettings={() => setActiveView('settings')}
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
          />
        );
    }
  };

  return (
    <>
      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
      <AppShell
        activeView={activeView}
        onSelectView={setActiveView}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        channelCount={channels.length}
        hasExpiredSessions={Boolean(syncStatusQuery.data?.has_expired_sessions)}
        topBar={
          <TopBar
            channels={channels}
            selectedChannelId={effectiveChannelId}
            onSelectChannel={setSelectedChannelId}
            contentType={contentType}
            onChangeContentType={setContentType}
            dateRange={dateRange}
            onChangeDateRange={setDateRange}
            syncStatus={syncStatusQuery.data}
            isSyncing={syncMutation.isPending}
            onSyncNow={() => handleSyncNow()}
            onOpenCommandPalette={() => setCmdOpen(true)}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onNavigateSettings={() => setActiveView('settings')}
          />
        }
      >
        {syncStatusQuery.data?.has_expired_sessions && activeView !== 'settings' && (
          <Box sx={{ mb: 2 }}>
            <Alert
              severity="warning"
              action={
                <Box
                  component="button"
                  onClick={() => setActiveView('settings')}
                  sx={{
                    background: 'none',
                    border: 'none',
                    color: '#FBBF24',
                    fontWeight: 600,
                    cursor: 'pointer',
                    fontSize: '0.8rem',
                  }}
                >
                  Fix in Settings
                </Box>
              }
            >
              YouTube Studio session expired for{' '}
              <strong>{syncStatusQuery.data.expired_channels.join(', ')}</strong>. Re-run the local
              login CLI or import fresh cookies.
            </Alert>
          </Box>
        )}

        {renderMainContent()}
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
        onSelectView={setActiveView}
        onSelectChannel={setSelectedChannelId}
        onSelectVideo={(vid) => setSelectedVideoId(vid)}
        onSyncNow={() => handleSyncNow()}
      />

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={4500}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        {toast ? (
          <Alert severity={toast.severity} onClose={() => setToast(null)} variant="filled">
            {toast.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </>
  );
};

export default App;
