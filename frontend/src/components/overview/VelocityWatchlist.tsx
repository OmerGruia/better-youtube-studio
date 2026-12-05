import React from 'react';
import { EmptyState, SurfacePanel } from '@/components/ui';
import type { VideoRow } from '../../api/types';
import {
  formatCompactNumber,
  formatOutlier,
  formatPercent,
  formatRelativeTime,
  formatShortTime,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';
import { InlineSparkline } from '../videos/InlineSparkline';

interface VelocityWatchlistProps {
  videos: VideoRow[];
  onSelectVideo: (videoId: string) => void;
}

export const VelocityWatchlist: React.FC<VelocityWatchlistProps> = ({
  videos,
  onSelectVideo,
}) => {
  const visibleVideos = videos.slice(0, 6);

  return (
    <SurfacePanel className="flex h-full flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              videos.length > 0 ? 'animate-pulse bg-emerald-500' : 'bg-neutral-400'
            }`}
          />
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--lg-text-primary)]">
            Live Watchlist (&lt;24h)
          </h2>
        </div>
        <span className="tabular-nums text-[12px] font-medium text-[var(--lg-text-secondary)]">
          {videos.length} active
        </span>
      </div>

      {visibleVideos.length === 0 ? (
        <EmptyState title="No recent uploads" />
      ) : (
        <div className="flex flex-col divide-y divide-[var(--lg-border)]">
          {visibleVideos.map((v) => {
            const showCtr =
              v.ctr_pct !== null && (v.content_type === 'long_form' || v.ctr_pct > 0);
            return (
              <button
                key={v.video_id}
                type="button"
                onClick={() => onSelectVideo(v.video_id)}
                className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center justify-between gap-3.5 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)]"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium text-[var(--lg-text-primary)]">
                    {v.title}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[var(--lg-text-secondary)] tabular-nums">
                    <span>
                      {formatRelativeTime(v.published_at)}
                      {formatShortTime(v.published_at) ? ` (${formatShortTime(v.published_at)})` : ''}
                    </span>
                    {v.viewed_pct !== null && (
                      <span title={METRIC_TOOLTIPS.vvsa}>
                        · VVSA {formatPercent(v.viewed_pct)}
                      </span>
                    )}
                    {showCtr && (
                      <span title={METRIC_TOOLTIPS.ctr}>
                        · CTR {formatPercent(v.ctr_pct)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <InlineSparkline
                    points={v.sparkline_24h}
                    status={v.status_badge}
                    width={64}
                    height={24}
                  />

                  <div className="min-w-[64px] text-right">
                    <div className="tabular-nums text-[13.5px] font-semibold text-[var(--lg-text-primary)]">
                      {formatCompactNumber(v.views)}
                    </div>
                    <div className="tabular-nums text-[11.5px] text-[var(--lg-text-secondary)]">
                      {v.views_per_hour !== null ? `${formatCompactNumber(v.views_per_hour)}/h` : '—'}
                    </div>
                  </div>

                  <div className="flex min-w-[52px] items-center justify-end gap-1.5">
                    {v.status_badge === 'breakout' && (
                      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
                    )}
                    {v.status_badge === 'flatlined' && (
                      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-rose-500" />
                    )}
                    <span
                      className={`tabular-nums text-[12px] font-semibold ${
                        v.status_badge === 'breakout'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : v.status_badge === 'flatlined'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[var(--lg-text-secondary)]'
                      }`}
                    >
                      {formatOutlier(v.outlier_score)}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </SurfacePanel>
  );
};
