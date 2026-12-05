import React from 'react';
import { Trophy } from 'lucide-react';
import { EmptyState, SkeletonPanel, StatusBadge, SurfacePanel } from '@/components/ui';
import type { CrossPlatformClip, CrossPlatformResponse, PlatformType } from '../../api/types';
import { formatCompactNumber, formatPercent } from '../../utils/format';
import { PlatformBadge, platformMeta } from '../common/PlatformBadge';

interface CrossPlatformViewProps {
  data?: CrossPlatformResponse;
  loading: boolean;
  onSelectVideo: (videoId: string) => void;
}

const PLATFORMS: PlatformType[] = ['youtube', 'tiktok'];

export const CrossPlatformView: React.FC<CrossPlatformViewProps> = ({
  data,
  loading,
  onSelectVideo,
}) => {
  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <SkeletonPanel lines={2} />
          <SkeletonPanel lines={2} />
        </div>
        <SkeletonPanel lines={6} />
      </div>
    );
  }

  const totals = data?.platform_totals ?? [];
  const clips: CrossPlatformClip[] = data?.clips ?? [];
  const matched = data?.matched_multi_platform_count ?? 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="hidden md:block text-[22px] font-semibold tracking-[-0.025em] text-[var(--lg-text-primary)]">
          Cross-Platform
        </h1>
        <StatusBadge tone="neutral" className="tabular-nums">
          {matched} matched
        </StatusBadge>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {PLATFORMS.map((plat) => {
          const item = totals.find((t) => t.platform === plat);
          const meta = platformMeta(plat);
          return (
            <SurfacePanel key={plat} padding="md">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <PlatformBadge platform={plat} />
                  <span className="text-[12px] text-[var(--lg-text-secondary)] tabular-nums">
                    {item
                      ? `${item.channel_count} account${item.channel_count === 1 ? '' : 's'}`
                      : 'Not connected'}
                  </span>
                </div>
                <div className="text-[28px] font-semibold leading-tight tracking-[-0.03em] text-[var(--lg-text-primary)] tabular-nums">
                  {formatCompactNumber(item?.total_views ?? 0)}
                </div>
                <p className="text-[12px] text-[var(--lg-text-secondary)] tabular-nums">
                  {item
                    ? `${formatCompactNumber(item.subscribers)} followers · ${item.video_count} clips${
                        item.avg_pct_viewed != null ? ` · ${formatPercent(item.avg_pct_viewed)} ret` : ''
                      }`
                    : `Connect ${meta.label} in Settings or CLI to compare`}
                </p>
              </div>
            </SurfacePanel>
          );
        })}
      </div>

      <SurfacePanel padding="none" className="overflow-hidden">
        {clips.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No clips"
              description="Connect YouTube or TikTok channels to compare cross-platform clip performance."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--lg-border)] bg-black/[0.02] dark:bg-white/[0.02]">
                  <th className="px-4 py-3 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Clip
                  </th>
                  {PLATFORMS.map((plat) => (
                    <th
                      key={plat}
                      className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap"
                    >
                      {platformMeta(plat).label}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Total Views
                  </th>
                  <th className="px-4 py-3 text-center text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Winner
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--lg-border)]">
                {clips.map((clip) => (
                  <tr
                    key={clip.clip_key}
                    className="transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                  >
                    <td className="px-4 py-3 align-middle min-w-[220px]">
                      <div className="flex items-center gap-3 min-w-0">
                        {clip.thumbnail_url ? (
                          <img
                            src={clip.thumbnail_url}
                            alt=""
                            loading="lazy"
                            className="h-9 w-16 shrink-0 rounded-lg object-cover border border-[var(--lg-border)]"
                          />
                        ) : null}
                        <span className="truncate text-[13px] font-medium text-[var(--lg-text-primary)]">
                          {clip.title}
                        </span>
                      </div>
                    </td>

                    {PLATFORMS.map((plat) => {
                      const entry = clip.platforms[plat];
                      if (!entry) {
                        return (
                          <td
                            key={plat}
                            className="px-4 py-3 text-right align-middle text-[13px] text-[var(--lg-text-muted)]"
                          >
                            —
                          </td>
                        );
                      }
                      const sub =
                        entry.avg_pct_viewed != null
                          ? `${Math.round(entry.avg_pct_viewed)}% ret`
                          : entry.shares > 0
                            ? `${entry.shares} shares`
                            : `${entry.likes} likes`;
                      return (
                        <td key={plat} className="px-4 py-3 text-right align-middle">
                          <button
                            type="button"
                            onClick={() => onSelectVideo(entry.video_id)}
                            className="inline-flex flex-col items-end gap-0.5 rounded-lg px-2 py-1 text-right transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                          >
                            <span className="text-[13.5px] font-semibold text-[var(--lg-text-primary)] tabular-nums">
                              {formatCompactNumber(entry.views)}
                            </span>
                            <span className="text-[11.5px] text-[var(--lg-text-secondary)] tabular-nums">
                              {sub}
                            </span>
                          </button>
                        </td>
                      );
                    })}

                    <td className="px-4 py-3 text-right align-middle text-[13px] font-semibold text-[var(--lg-text-primary)] tabular-nums whitespace-nowrap">
                      {formatCompactNumber(clip.total_views)}
                    </td>

                    <td className="px-4 py-3 text-center align-middle">
                      {clip.winning_platform ? (
                        <div className="inline-flex items-center justify-center gap-1.5">
                          {clip.platform_count > 1 ? (
                            <Trophy size={13} className="text-amber-500 dark:text-amber-400 shrink-0" />
                          ) : null}
                          <PlatformBadge platform={clip.winning_platform} compact />
                        </div>
                      ) : (
                        <span className="text-[13px] text-[var(--lg-text-muted)]">—</span>
                      )}
                    </td>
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
