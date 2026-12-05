import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { EmptyState, SectionHeader, SurfacePanel } from '@/components/ui';
import type { QueueFeedResponse } from '../../api/types';
import { formatCountdown, formatReleaseDateTime } from '../../utils/format';
import { platformMeta } from '../common/PlatformBadge';

interface QueuedVideosWidgetProps {
  queueData?: QueueFeedResponse;
  onNavigateQueue?: () => void;
}

const PAGE_SIZE = 6;

export const QueuedVideosWidget: React.FC<QueuedVideosWidgetProps> = ({
  queueData,
  onNavigateQueue,
}) => {
  const [page, setPage] = useState(1);

  const upcoming = useMemo(
    () =>
      (queueData?.items ?? []).filter(
        (item) =>
          item.status !== 'published' &&
          item.status !== 'uploaded' &&
          item.status !== 'live',
      ),
    [queueData?.items],
  );

  const totalPages = Math.max(1, Math.ceil(upcoming.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return upcoming.slice(start, start + PAGE_SIZE);
  }, [upcoming, safePage]);

  const totalScheduled = queueData?.summary?.scheduled ?? upcoming.length;
  const runwayDays = queueData?.summary?.runway_days ?? 0;

  return (
    <SurfacePanel className="flex h-full flex-col gap-3.5">
      <SectionHeader
        title="Queued Videos"
        subtitle={`${totalScheduled} scheduled${runwayDays > 0 ? ` · ${runwayDays}d runway` : ''}`}
        action={
          onNavigateQueue ? (
            <GlassButton size="sm" onClick={onNavigateQueue}>
              View all
            </GlassButton>
          ) : undefined
        }
      />

      {upcoming.length === 0 ? (
        <EmptyState title="No queued videos" />
      ) : (
        <>
          <div className="flex flex-col divide-y divide-[var(--lg-border)]">
            {pageItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3.5 py-2.5 first:pt-0.5 last:pb-0"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {item.thumbnail_url && (
                    <img
                      src={item.thumbnail_url}
                      alt=""
                      loading="lazy"
                      className="h-8 w-14 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] object-cover dark:bg-white/[0.06]"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium text-[var(--lg-text-primary)]">
                      {item.title}
                    </div>
                    <div className="text-[11.5px] text-[var(--lg-text-secondary)]">
                      {platformMeta(item.platform).short} ·{' '}
                      {item.content_type === 'short' ? 'Short' : 'Long'}
                      {item.channel_name ? ` · ${item.channel_name}` : ''}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div className="tabular-nums text-[13px] font-semibold text-[var(--lg-text-primary)]">
                    {formatCountdown(item.scheduled_for)}
                  </div>
                  <div className="tabular-nums text-[11.5px] text-[var(--lg-text-secondary)]">
                    {formatReleaseDateTime(item.scheduled_for)}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="mt-auto flex items-center justify-end gap-2 border-t border-[var(--lg-border)] pt-3">
              <span className="tabular-nums text-[12px] text-[var(--lg-text-secondary)]">
                Page {safePage} of {totalPages}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Previous queued videos page"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--lg-text-primary)] transition-colors hover:bg-black/[0.05] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/[0.08]"
                >
                  <ChevronLeft size={14} />
                </button>
                <button
                  type="button"
                  aria-label="Next queued videos page"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--lg-text-primary)] transition-colors hover:bg-black/[0.05] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/[0.08]"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </SurfacePanel>
  );
};
