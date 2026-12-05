import React, { useMemo } from 'react';
import { TopNav } from '@astryxdesign/core/TopNav';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector, type SelectorOptionData } from '@astryxdesign/core/Selector';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { RefreshCw, Search } from 'lucide-react';
import type {
  Channel,
  ContentFilter,
  DateRangeFilter,
  PlatformFilter,
  SyncStatus,
} from '../../api/types';
import { formatRelativeTime } from '../../utils/format';
import { useSyncFeedback } from '../../hooks/useSyncFeedback';
import { platformMeta } from '../common/PlatformBadge';

interface TopBarProps {
  channels: Channel[];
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
}

export const TopBar: React.FC<TopBarProps> = ({
  channels,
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

  const channelOptions = useMemo<SelectorOptionData[]>(() => {
    const base: SelectorOptionData[] = [
      {
        value: 'all',
        label: `All (${channels.length})`,
      },
    ];
    for (const ch of channels) {
      const meta = platformMeta(ch.platform);
      base.push({
        value: ch.id,
        label: ch.name,
        description: `${meta.label} · ${ch.video_count} videos`,
      });
    }
    return base;
  }, [channels]);

  const channelById = useMemo(
    () => new Map(channels.map((c) => [c.id, c])),
    [channels],
  );

  return (
    <TopNav
      label="Workspace filters and sync controls"
      startContent={
        <div className="bys-topbar-controls">
          <Selector
            label="Channel filter"
            isLabelHidden
            size="sm"
            variant="secondary"
            width={200}
            value={selectedChannelId}
            onChange={(val) => {
              if (val) onSelectChannel(val);
            }}
            options={channelOptions}
            renderOption={(opt) => {
              const ch = channelById.get(opt.value);
              if (!ch) {
                return <Text size="sm">{opt.label}</Text>;
              }
              const dotVariant =
                ch.session_status === 'expired'
                  ? 'warning'
                  : ch.session_status === 'active' || ch.api_enabled
                    ? 'success'
                    : 'neutral';
              return (
                <HStack gap={2} vAlign="center">
                  <StatusDot variant={dotVariant} label={ch.session_status} />
                  <Text size="sm" maxLines={1}>
                    {ch.name}
                  </Text>
                  <Text type="supporting" color="secondary" size="xsm">
                    {platformMeta(ch.platform).short}
                  </Text>
                </HStack>
              );
            }}
          />

          <IconButton
            variant="ghost"
            size="sm"
            label="Search"
            tooltip="Search (⌘K)"
            icon={<Search size={15} strokeWidth={1.75} />}
            onClick={onOpenCommandPalette}
          />
        </div>
      }
      centerContent={
        <div className="bys-topbar-controls">
          <SegmentedControl
            label="Platform filter"
            size="sm"
            value={platform === 'instagram' ? 'all' : platform}
            onChange={(val) => onChangePlatform(val as PlatformFilter)}
          >
            <SegmentedControlItem value="all" label="All" />
            <SegmentedControlItem value="youtube" label="YT" />
            <SegmentedControlItem value="tiktok" label="TikTok" />
          </SegmentedControl>

          {(platform === 'all' || platform === 'youtube') && (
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
            label={syncing ? 'Syncing' : 'Sync'}
            isLoading={syncing}
            isDisabled={channels.length === 0}
            icon={<RefreshCw size={13} strokeWidth={2} />}
            onClick={onSyncNow}
          />
        </div>
      }
    />
  );
};
