import React, { useMemo } from 'react';
import { CalendarClock, Settings } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  EmptyState,
  SkeletonPanel,
  StatusBadge,
  SurfacePanel,
  type StatusBadgeTone,
} from '@/components/ui';
import type { QueueFeedResponse, QueueItem } from '../../api/types';
import { QueueTimeline } from './QueueTimeline';
import {
  formatCompactNumber,
  formatCountdown,
  formatOutlier,
  formatReleaseDateTime,
} from '../../utils/format';

interface QueueViewProps {
  data?: QueueFeedResponse;
  loading: boolean;
  onOpenSettings: () => void;
  onSelectVideo: (videoId: string) => void;
}

type ColumnKey = 'title' | 'channel_name' | 'content_type' | 'status' | 'scheduled_for' | 'tags' | 'live_views';

function statusBadgeTone(status: string): StatusBadgeTone {
  switch (status) {
    case 'published':
    case 'uploaded':
    case 'live':
      return 'success';
    case 'scheduled':
    case 'upcoming':
      return 'warning';
    case 'failed':
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

export const QueueView: React.FC<QueueViewProps> = ({
  data,
  loading,
  onOpenSettings,
  onSelectVideo,
}) => {
  const items = data?.items ?? [];

  const visibleColumns = useMemo<ColumnKey[]>(() => {
    const mixedStatus = new Set(items.map((i) => i.status)).size > 1;
    const hasTags = items.some((i) => Object.keys(i.tags ?? {}).length > 0);
    const hasLive = items.some((i) => i.live_views !== null);

    const cols: ColumnKey[] = ['title', 'channel_name', 'content_type'];
    if (mixedStatus) cols.push('status');
    cols.push('scheduled_for');
    if (hasTags) cols.push('tags');
    if (hasLive) cols.push('live_views');
    return cols;
  }, [items]);

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-5">
        <SkeletonPanel lines={1} />
        <SkeletonPanel lines={2} />
        <SkeletonPanel lines={6} />
      </div>
    );
  }

  if (!data || data.status === 'unconfigured') {
    return (
      <SurfacePanel padding="lg" className="mx-auto my-4 max-w-2xl">
        <EmptyState
          icon={<CalendarClock size={22} />}
          title="No queue feed"
          description="Point to a local JSON file or URL in Settings."
          action={
            <GlassButton
              material="tinted"
              size="sm"
              icon={<Settings size={14} />}
              iconPosition="start"
              onClick={onOpenSettings}
              className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
            >
              Configure in Settings
            </GlassButton>
          }
        />
      </SurfacePanel>
    );
  }

  const summary = data.summary ?? {};

  const kpis = [
    { label: 'Total Items', value: String(summary.total ?? 0) },
    { label: 'Scheduled', value: String(summary.scheduled ?? 0) },
    { label: 'Ready / Queued', value: String(summary.ready ?? 0) },
    { label: 'Published', value: String(summary.published ?? 0) },
    { label: 'Failed', value: String(summary.failed ?? 0) },
    { label: 'Runway', value: `${summary.runway_days ?? 0}d` },
  ];

  const renderCell = (item: QueueItem, col: ColumnKey) => {
    switch (col) {
      case 'title': {
        const thumbSrc =
          item.thumbnail_url ||
          (item.video_id && (item.platform ?? 'youtube') === 'youtube'
            ? `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`
            : null);
        const thumb = thumbSrc ? (
          <img
            src={thumbSrc}
            alt=""
            loading="lazy"
            className="h-9 w-16 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] object-cover dark:bg-white/[0.06]"
          />
        ) : null;
        const textBlock = (
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13.5px] font-medium text-[var(--lg-text-primary)]">
              {item.title}
            </div>
            {item.notes && (
              <div className="truncate text-[12px] text-[var(--lg-text-secondary)]">
                {item.notes}
              </div>
            )}
          </div>
        );

        if (item.video_id && item.live_views !== null) {
          return (
            <button
              type="button"
              onClick={() => onSelectVideo(item.video_id!)}
              className="flex w-full min-w-[240px] cursor-pointer items-center gap-3 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)] rounded-lg"
            >
              {thumb}
              {textBlock}
            </button>
          );
        }

        return (
          <div className="flex min-w-[240px] items-center gap-3">
            {thumb}
            {textBlock}
          </div>
        );
      }

      case 'channel_name':
        return (
          <span className="block max-w-[140px] truncate text-[13px] text-[var(--lg-text-secondary)]">
            {item.channel_name || '—'}
          </span>
        );

      case 'content_type':
        return (
          <span className="text-[13px] text-[var(--lg-text-secondary)]">
            {item.content_type === 'short' ? 'Short' : 'Long'}
          </span>
        );

      case 'status':
        return (
          <StatusBadge tone={statusBadgeTone(item.status)} className="capitalize">
            {item.status}
          </StatusBadge>
        );

      case 'scheduled_for':
        return item.scheduled_for ? (
          <div className="flex flex-col">
            <span className="tabular-nums text-[13px] font-semibold text-[var(--lg-text-primary)]">
              {formatCountdown(item.scheduled_for)}
            </span>
            <span className="tabular-nums text-[11.5px] text-[var(--lg-text-secondary)]">
              {formatReleaseDateTime(item.scheduled_for)}
            </span>
          </div>
        ) : (
          <span className="text-[13px] text-[var(--lg-text-muted)]">—</span>
        );

      case 'tags': {
        const entries = Object.entries(item.tags ?? {});
        if (entries.length === 0) {
          return <span className="text-[12px] text-[var(--lg-text-muted)]">—</span>;
        }
        return (
          <span className="block max-w-[170px] truncate text-[12px] text-[var(--lg-text-secondary)]">
            {entries
              .slice(0, 3)
              .map(([k, v]) => `${k}:${v}`)
              .join(' · ')}
          </span>
        );
      }

      case 'live_views':
        return item.live_views !== null ? (
          <span className="tabular-nums text-[13px] text-[var(--lg-text-primary)]">
            {formatCompactNumber(item.live_views)} views
            {item.live_outlier_score !== null && (
              <span className="ml-1 font-medium text-emerald-600 dark:text-emerald-400">
                ({formatOutlier(item.live_outlier_score)})
              </span>
            )}
          </span>
        ) : (
          <span className="text-[13px] text-[var(--lg-text-muted)]">—</span>
        );
    }
  };

  const columnHeaders: Record<ColumnKey, { label: string; alignRight?: boolean }> = {
    title: { label: 'Title' },
    channel_name: { label: 'Channel' },
    content_type: { label: 'Format' },
    status: { label: 'Status' },
    scheduled_for: { label: 'Scheduled' },
    tags: { label: 'Tags' },
    live_views: { label: 'Live Performance', alignRight: true },
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="hidden text-2xl font-semibold tracking-[-0.02em] text-[var(--lg-text-primary)] md:block">
            Queue
          </h1>
          {data.source && (
            <code className="mt-0.5 inline-block max-w-full truncate rounded-md bg-black/[0.05] px-2 py-0.5 font-mono text-[12px] text-[var(--lg-text-secondary)] dark:bg-white/[0.07]">
              {data.source}
            </code>
          )}
        </div>

        <GlassButton size="sm" onClick={onOpenSettings}>
          Source
        </GlassButton>
      </div>

      {data.status === 'error' && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-[13px] font-medium text-rose-700 dark:border-rose-400/25 dark:bg-rose-400/12 dark:text-rose-300"
        >
          {data.error || 'Failed to read queue feed.'}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {kpis.map((kpi) => (
          <SurfacePanel key={kpi.label} padding="sm" className="flex flex-col gap-1">
            <span className="text-[11.5px] font-medium text-[var(--lg-text-secondary)]">
              {kpi.label}
            </span>
            <span className="tabular-nums text-[18px] font-semibold tracking-[-0.02em] text-[var(--lg-text-primary)]">
              {kpi.value}
            </span>
          </SurfacePanel>
        ))}
      </div>

      <QueueTimeline items={data.items} />

      <SurfacePanel padding="none" className="overflow-hidden">
        {items.length === 0 ? (
          <div className="p-6">
            <EmptyState title="Queue is empty" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--lg-border)] bg-black/[0.02] dark:bg-white/[0.02]">
                  {visibleColumns.map((col) => {
                    const hdr = columnHeaders[col];
                    return (
                      <th
                        key={col}
                        className={`px-4 py-3 text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap ${
                          hdr.alignRight ? 'text-right' : 'text-left'
                        }`}
                      >
                        {hdr.label}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--lg-border)]">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                  >
                    {visibleColumns.map((col) => {
                      const hdr = columnHeaders[col];
                      return (
                        <td
                          key={col}
                          className={`px-4 py-3 align-middle ${
                            hdr.alignRight ? 'text-right' : 'text-left'
                          }`}
                        >
                          {renderCell(item, col)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SurfacePanel>
    </div>
  );
};
