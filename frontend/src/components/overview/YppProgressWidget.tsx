import React, { useState } from 'react';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { SectionHeader, SkeletonPanel, StatusBadge, SurfacePanel } from '@/components/ui';
import type { MonetizationResponse, YppChannelProgress } from '../../api/types';
import { formatCompactNumber } from '../../utils/format';

interface YppProgressWidgetProps {
  data?: MonetizationResponse;
  loading?: boolean;
}

function pct(value: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(100, (value / target) * 100));
}

function formatEta(days: number | null): string {
  if (days === null) return 'No pace yet';
  if (days === 0) return 'Unlocked';
  if (days <= 90) return `~${days}d at current pace`;
  if (days <= 365) return `~${Math.round(days / 30)}mo at current pace`;
  return '>1yr at current pace';
}

function formatUsd(val: number): string {
  if (val >= 1000) return `$${(val / 1000).toFixed(1)}k`;
  if (val >= 10) return `$${Math.round(val)}`;
  return `$${val.toFixed(2)}`;
}

export const YppProgressWidget: React.FC<YppProgressWidgetProps> = ({ data, loading }) => {
  const channels = data?.channels ?? [];
  const [selectedId, setSelectedId] = useState<string>('');

  if (loading && !data) {
    return <SkeletonPanel lines={4} className="h-full" />;
  }

  const active: YppChannelProgress | undefined =
    channels.find((ch) => ch.channel_id === selectedId) ?? channels[0];

  const rows = active
    ? [
        {
          label: `Subscribers (${active.channel_name})`,
          currentText: `${active.subscribers.toLocaleString()} / ${active.subscribers_target.toLocaleString()}`,
          valuePct: pct(active.subscribers, active.subscribers_target),
          done: active.subscribers >= active.subscribers_target,
          pace: `${active.subs_pace_28d_per_day}/day (28d) · ${formatEta(active.est_days_to_1k_subs)}`,
          ariaLabel: 'Subscribers toward YPP target',
        },
        {
          label: 'Long-Form Watch Hours (365d)',
          currentText: `${active.longform_watch_hours_365d.toLocaleString()}h / ${active.watch_hours_target.toLocaleString()}h`,
          valuePct: pct(active.longform_watch_hours_365d, active.watch_hours_target),
          done: active.longform_watch_hours_365d >= active.watch_hours_target,
          pace: `${active.watch_hours_pace_28d_per_day}h/day (28d) · ${formatEta(active.est_days_to_ypp_watch_hours)}`,
          ariaLabel: 'Long-form watch hours toward YPP target',
        },
        {
          label: 'Shorts Views (90d · Alt Path)',
          currentText: `${formatCompactNumber(active.shorts_views_90d)} / ${formatCompactNumber(active.shorts_views_target)}`,
          valuePct: pct(active.shorts_views_90d, active.shorts_views_target),
          done: active.shorts_views_90d >= active.shorts_views_target,
          pace: `${formatCompactNumber(active.shorts_views_pace_28d_per_day)}/day (28d) · ${formatEta(active.est_days_to_ypp_shorts)}`,
          ariaLabel: 'Shorts views toward YPP target',
        },
      ]
    : [];

  return (
    <SurfacePanel className="flex h-full flex-col justify-between gap-5">
      <div className="flex flex-col gap-4">
        <SectionHeader
          title="YPP & Monetization"
          action={
            <div className="flex items-center gap-2">
              {active?.ypp_eligible && (
                <StatusBadge tone="success">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  YPP Ready
                </StatusBadge>
              )}
              {data && <StatusBadge tone="neutral">{data.sponsor_readiness_tier}</StatusBadge>}
            </div>
          }
        />

        {channels.length > 1 && active && (
          <div className="max-w-full overflow-x-auto pb-0.5">
            <GlassTabs
              aria-label="Select channel for YPP tracker"
              size="sm"
              value={active.channel_id}
              onValueChange={setSelectedId}
              options={channels.map((ch) => ({
                value: ch.channel_id,
                label: ch.channel_name,
              }))}
              className="self-start"
            />
          </div>
        )}

        {!active ? (
          <p className="text-[13px] text-[var(--lg-text-secondary)]">
            Connect a YouTube channel to track YPP eligibility and RPM projections.
          </p>
        ) : (
          <div className="flex flex-col gap-3.5">
            {rows.map((row) => (
              <div key={row.label} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="font-medium text-[var(--lg-text-primary)]">{row.label}</span>
                  <span className="tabular-nums font-semibold text-[var(--lg-text-primary)]">
                    {row.currentText}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={row.ariaLabel}
                  aria-valuenow={Math.round(row.valuePct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]"
                >
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ${
                      row.done ? 'bg-emerald-500' : 'bg-neutral-700 dark:bg-neutral-300'
                    }`}
                    style={{ width: `${row.valuePct}%` }}
                  />
                </div>
                <span className="tabular-nums text-[11.5px] text-[var(--lg-text-secondary)]">
                  {row.pace}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {active && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--lg-border)] pt-3.5">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11.5px] text-[var(--lg-text-secondary)]">
              Post-YPP AdSense Run-Rate
            </span>
            <span className="tabular-nums text-[13.5px] font-semibold text-emerald-600 dark:text-emerald-400">
              {formatUsd(active.est_monthly_revenue_low_usd)} –{' '}
              {formatUsd(active.est_monthly_revenue_high_usd)}/mo
            </span>
          </div>
          <div className="flex flex-col items-end gap-0.5">
            <span className="text-[11.5px] text-[var(--lg-text-secondary)]">
              All-Platform 28d Reach
            </span>
            <span className="tabular-nums text-[13.5px] font-semibold text-[var(--lg-text-primary)]">
              {formatCompactNumber(data?.combined_monthly_views_28d ?? 0)} /{' '}
              {formatCompactNumber(data?.sponsor_next_milestone_views ?? 500_000)}
            </span>
          </div>
        </div>
      )}
    </SurfacePanel>
  );
};
