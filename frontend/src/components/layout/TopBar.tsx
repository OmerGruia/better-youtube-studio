import React, { useMemo } from 'react';
import { GlassSelect, type GlassSelectOption } from '@/components/liquid-glass/glass-select';
import { GlassTabs, type GlassTabOption } from '@/components/liquid-glass/glass-tabs';
import type {
  Channel,
  ContentFilter,
  DateRangeFilter,
  PlatformFilter,
  SyncStatus,
} from '../../api/types';
import { useSyncFeedback } from '../../hooks/useSyncFeedback';
import { formatRelativeTime } from '../../utils/format';
import { platformMeta } from '../common/PlatformBadge';

export interface TopBarProps {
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
  onNavigateSettings: () => void;
}

const PLATFORM_OPTIONS: readonly GlassTabOption<PlatformFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'instagram', label: 'Instagram' },
];

const CONTENT_OPTIONS: readonly GlassTabOption<ContentFilter>[] = [
  { value: 'all', label: 'All' },
  { value: 'long_form', label: 'Videos' },
  { value: 'short', label: 'Shorts' },
];

const DATE_OPTIONS: readonly GlassTabOption<DateRangeFilter>[] = [
  { value: '7d', label: '7d' },
  { value: '28d', label: '28d' },
  { value: '90d', label: '90d' },
  { value: 'all', label: 'All' },
];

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

  const channelOptions = useMemo<GlassSelectOption[]>(() => {
    const base: GlassSelectOption[] = [
      {
        value: 'all',
        label: `All (${channels.length})`,
      },
    ];
    for (const ch of channels) {
      const meta = platformMeta(ch.platform);
      base.push({
        value: ch.id,
        label: `${ch.name} (${meta.short})`,
      });
    }
    return base;
  }, [channels]);

  return (
    <div
      aria-label="Context filters and sync status"
      className="flex flex-wrap items-center justify-between gap-3 py-1"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <GlassTabs
          aria-label="Platform filter"
          size="sm"
          value={platform}
          onValueChange={onChangePlatform}
          options={PLATFORM_OPTIONS}
        />

        <GlassSelect
          label={<span className="sr-only">Channel</span>}
          options={channelOptions}
          value={selectedChannelId}
          onValueChange={(val) => {
            if (val) onSelectChannel(val);
          }}
          placeholder="Channel"
          tempo="quick"
          className="w-48! gap-0! [&_[data-glass-host]]:h-9! [&_[data-glass-host]]:gap-1.5 [&_[data-glass-host]]:px-3.5! [&_[data-glass-host]]:text-[13px]! [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
        />

        {(platform === 'all' || platform === 'youtube') && (
          <GlassTabs
            aria-label="Content type filter"
            size="sm"
            value={contentType}
            onValueChange={onChangeContentType}
            options={CONTENT_OPTIONS}
          />
        )}

        <GlassTabs
          aria-label="Date range filter"
          size="sm"
          value={dateRange}
          onValueChange={onChangeDateRange}
          options={DATE_OPTIONS}
        />
      </div>

      <div className="flex items-center gap-2">
        {expired && (
          <button
            type="button"
            onClick={onNavigateSettings}
            title={`Studio session expired for: ${syncStatus?.expired_channels.join(', ')}`}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/12 px-3 text-[12px] font-medium text-amber-700 transition-colors hover:bg-amber-500/18 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300"
          >
            <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
            Expired
          </button>
        )}

        <span
          title={syncTooltip}
          className={`tabular-nums inline-flex h-8 items-center gap-2 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 text-[12px] font-medium text-[var(--lg-text-secondary)] backdrop-blur-md transition-colors ${
            justSynced ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400' : ''
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              syncing
                ? 'animate-pulse bg-neutral-500 dark:bg-neutral-300'
                : expired
                  ? 'bg-amber-500'
                  : 'bg-emerald-500'
            }`}
          />
          <span className="bys-sync-label-clip">
            <span
              key={syncLabel}
              className={shouldAnimateLabel ? 'bys-sync-label-swap' : undefined}
            >
              {syncLabel}
            </span>
          </span>
        </span>
      </div>
    </div>
  );
};
