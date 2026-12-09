import React, { useMemo } from 'react';
import {
  Button,
  HStack,
  SegmentedControl,
  SegmentedControlItem,
  StatusDot,
  Text,
  Tooltip,
  TopNav,
} from '../../ui';
import { RefreshCw, Search } from 'lucide-react';
import type {
  Channel,
  ContentFilter,
  DateRangeFilter,
  PlatformFilter,
  SyncStatus,
} from '../../api/types';
import type { LiveMetricsState } from '../../hooks/useLiveMetrics';
import { formatRelativeTime } from '../../utils/format';
import { useSyncFeedback } from '../../hooks/useSyncFeedback';
import { GlassMenu, type GlassMenuOption } from '../common/GlassMenu';
import { platformMeta } from '../common/PlatformBadge';

interface TopBarProps {
  channels: Channel[];
  connectedPlatforms: Set<string>;
  platform: PlatformFilter;
  onChangePlatform: (p: PlatformFilter) => void;
  selectedChannelId: string;
  onSelectChannel: (id: string) => void;
  contentType: ContentFilter;
  onChangeContentType: (ct: ContentFilter) => void;
  dateRange: DateRangeFilter;
  onChangeDateRange: (dr: DateRangeFilter) => void;
  syncStatus?: SyncStatus;
  isSyncing: boolean;
  onSyncNow: () => void;
  onOpenCommandPalette: () => void;
  onNavigateSettings: () => void;
  liveEnabled?: boolean;
  onToggleLive?: () => void;
  liveState?: LiveMetricsState;
}

export const TopBar: React.FC<TopBarProps> = React.memo(({
  channels,
  connectedPlatforms,
  platform,
  onChangePlatform,
  selectedChannelId,
  onSelectChannel,
  contentType,
  onChangeContentType,
  dateRange,
  onChangeDateRange,
  syncStatus,
  isSyncing,
  onSyncNow,
  onOpenCommandPalette,
  onNavigateSettings,
  liveEnabled = false,
  onToggleLive,
  liveState,
}) => {
  const syncing = isSyncing || Boolean(syncStatus?.is_syncing);
  const expired = Boolean(syncStatus?.has_expired_sessions);

  const syncLabel = (() => {
    if (syncing) return 'Syncing…';
    if (!syncStatus?.last_synced_at) return 'Idle';
    const rel = formatRelativeTime(syncStatus.last_synced_at);
    return rel === 'Just now' ? 'Just now' : rel;
  })();

  const { justSynced, shouldAnimateLabel } = useSyncFeedback({
    syncing,
    expired,
    lastSyncedAt: syncStatus?.last_synced_at,
    label: syncLabel,
  });

  const syncTooltip = syncStatus?.last_synced_at
    ? `Last synced ${new Date(syncStatus.last_synced_at).toLocaleString()} · Live pulse: ${
        syncStatus.active_tier_intervals.live_pulse_mode === 'youtube_api' ? 'API' : 'Studio'
      } (${syncStatus.active_tier_intervals.live_pulse_interval_sec ?? 150}s)`
    : 'No sync recorded yet';

  const channelOptions = useMemo<GlassMenuOption[]>(() => {
    const base: GlassMenuOption[] = [
      {
        value: 'all',
        label: `All (${channels.length})`,
      },
    ];
    for (const ch of channels) {
      const meta = platformMeta(ch.platform);
      const dotVariant =
        ch.session_status === 'expired'
          ? 'warning'
          : ch.session_status === 'active' || ch.api_enabled
            ? 'success'
            : 'neutral';
      base.push({
        value: ch.id,
        label: ch.name,
        description: `${meta.label} · ${ch.video_count} videos`,
        dotVariant,
        badge: (
          <Text type="supporting" color="secondary" size="xsm">
            {meta.short}
          </Text>
        ),
      });
    }
    return base;
  }, [channels]);

  const showPlatformFilter = connectedPlatforms.size >= 2;
  const effectivePlatformValue =
    platform !== 'all' && connectedPlatforms.has(platform) ? platform : 'all';

  const showLiveToggle = selectedChannelId !== 'all' && channels.length > 0 && Boolean(onToggleLive);
  const liveTooltip = (() => {
    if (!liveEnabled) return 'Enable 5s live metrics polling';
    if (liveState?.error) {
      return `Live error: ${liveState.error} · Retrying every ${Math.round(liveState.intervalMs / 1000)}s`;
    }
    if (liveState?.isPaused) return 'Live paused (tab inactive)';
    if (liveState?.data) {
      const src =
        liveState.data.source === 'studio_http'
          ? 'Studio HTTP'
          : liveState.data.source === 'youtube_api'
            ? 'YouTube API'
            : 'DB fallback';
      const updated = new Date(liveState.data.fetched_at).toLocaleTimeString();
      return `Live · ${src} (${Math.round(liveState.intervalMs / 1000)}s) · Updated ${updated}`;
    }
    return 'Connecting live metrics…';
  })();

  return (
    <TopNav
      label="Workspace filters and sync controls"
      startContent={
        <div className="bys-topbar-controls">
          <GlassMenu
            label="Channel"
            value={selectedChannelId}
            options={channelOptions}
            onSelect={onSelectChannel}
            triggerClassName="bys-topbar-channel-trigger bys-glass-trigger-desktop"
          />

          <Tooltip content="Search (⌘K)" placement="below">
            <button
              type="button"
              className="bys-search-trigger is-inline"
              aria-label="Search"
              onClick={onOpenCommandPalette}
            >
              <Search size={14} strokeWidth={1.85} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      }
      centerContent={
        <div className="bys-topbar-controls">
          {showPlatformFilter && (
            <SegmentedControl
              label="Platform filter"
              size="sm"
              value={effectivePlatformValue}
              onChange={(val) => onChangePlatform(val as PlatformFilter)}
            >
              <SegmentedControlItem value="all" label="All" />
              {connectedPlatforms.has('youtube') && (
                <SegmentedControlItem value="youtube" label="YT" />
              )}
              {connectedPlatforms.has('tiktok') && (
                <SegmentedControlItem value="tiktok" label="TikTok" />
              )}
              {connectedPlatforms.has('instagram') && (
                <SegmentedControlItem value="instagram" label="IG" />
              )}
            </SegmentedControl>
          )}

          {(platform === 'all' || platform === 'youtube') &&
            (connectedPlatforms.size === 0 || connectedPlatforms.has('youtube')) && (
            <SegmentedControl
              label="Content type filter"
              size="sm"
              value={contentType}
              onChange={(val) => onChangeContentType(val as ContentFilter)}
            >
              <SegmentedControlItem value="all" label="All" />
              <SegmentedControlItem value="short" label="Shorts" />
              <SegmentedControlItem value="long_form" label="Long" />
            </SegmentedControl>
          )}

          <SegmentedControl
            label="Date range filter"
            size="sm"
            value={dateRange}
            onChange={(val) => onChangeDateRange(val as DateRangeFilter)}
          >
            <SegmentedControlItem value="7d" label="7d" />
            <SegmentedControlItem value="28d" label="28d" />
            <SegmentedControlItem value="90d" label="90d" />
            <SegmentedControlItem value="all" label="All" />
          </SegmentedControl>
        </div>
      }
      endContent={
        <div className="bys-topbar-controls">
          {expired && (
            <Button
              variant="ghost"
              size="sm"
              label="Session expired"
              tooltip={`Studio session expired for: ${syncStatus?.expired_channels.join(', ')}`}
              onClick={onNavigateSettings}
            >
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="warning" label="Session expired" />
                <Text size="xsm" color="primary">
                  Expired
                </Text>
              </HStack>
            </Button>
          )}

          {showLiveToggle && (
            <Tooltip content={liveTooltip} placement="below">
              <button
                type="button"
                className={`bys-live-pill tabular-nums ${
                  liveEnabled ? (liveState?.isPaused ? 'is-paused' : 'is-live') : ''
                }`}
                aria-pressed={liveEnabled}
                aria-label={liveEnabled ? 'Disable live metrics' : 'Enable live metrics'}
                onClick={onToggleLive}
              >
                <span className="bys-live-dot" aria-hidden="true" />
                <span>Live</span>
              </button>
            </Tooltip>
          )}

          <Tooltip content={syncTooltip} placement="below">
            <span
              className={`bys-sync-pill tabular-nums ${syncing ? 'is-syncing' : ''} ${justSynced ? 'is-just-synced' : ''}`}
            >
              <StatusDot
                variant={syncing ? 'accent' : expired ? 'warning' : 'success'}
                isPulsing={syncing}
                label={syncLabel}
              />
              <span className="bys-sync-label-clip">
                <span key={syncLabel} className={shouldAnimateLabel ? 'bys-sync-label-swap' : undefined}>
                  {syncLabel}
                </span>
              </span>
            </span>
          </Tooltip>

          <Button
            variant="primary"
            size="sm"
            label="Sync"
            isLoading={syncing}
            isDisabled={channels.length === 0}
            icon={<RefreshCw size={13} strokeWidth={2} />}
            onClick={onSyncNow}
          />
        </div>
      }
    />
  );
});
