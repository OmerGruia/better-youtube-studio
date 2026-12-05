import React from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { SectionHeader, StatusBadge, SurfacePanel } from '@/components/ui';
import type { DailyTrendPoint, DateRangeFilter } from '../../api/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { CHART_TOKENS } from '../../theme';
import { formatCompactNumber, formatExactNumber, formatSignedCompact } from '../../utils/format';

interface SubscriberWidgetProps {
  totalSubscribers: number | null | undefined;
  subsGained: number;
  dateRange: DateRangeFilter;
  trends?: DailyTrendPoint[];
}

const MILESTONES = [
  100, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000,
  1_000_000, 2_500_000, 5_000_000, 10_000_000,
];

const FROSTED_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--lg-surface-elevated)',
  backdropFilter: 'blur(16px)',
  WebkitBackdropFilter: 'blur(16px)',
  border: '1px solid var(--lg-border)',
  borderRadius: '12px',
  color: 'var(--lg-text-primary)',
  fontSize: '12px',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.16)',
};

function getNextMilestone(count: number): { prev: number; next: number; pct: number; remaining: number } {
  let prev = 0;
  for (const m of MILESTONES) {
    if (count < m) {
      const span = Math.max(1, m - prev);
      const pct = Math.min(100, Math.max(0, ((count - prev) / span) * 100));
      return { prev, next: m, pct, remaining: m - count };
    }
    prev = m;
  }
  const step = 10_000_000;
  const next = Math.ceil((count + 1) / step) * step;
  const lower = next - step;
  const pct = Math.min(100, Math.max(0, ((count - lower) / step) * 100));
  return { prev: lower, next, pct, remaining: next - count };
}

export const SubscriberWidget: React.FC<SubscriberWidgetProps> = ({
  totalSubscribers,
  subsGained,
  dateRange,
  trends = [],
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const hasCount = totalSubscribers !== null && totalSubscribers !== undefined;
  const milestone = hasCount ? getNextMilestone(totalSubscribers) : null;
  const rangeLabel = dateRange === 'all' ? 'all time' : dateRange;
  const daysInRange =
    dateRange === '7d' ? 7 : dateRange === '28d' ? 28 : dateRange === '90d' ? 90 : null;
  const avgPerDay = daysInRange !== null ? subsGained / daysInRange : null;
  const hasTrendBars = trends.some((t) => t.subs_gained !== 0);

  return (
    <SurfacePanel className="flex h-full flex-col justify-between gap-5">
      <div className="flex flex-col gap-4">
        <SectionHeader
          title="Subscribers"
          action={
            <StatusBadge tone={subsGained >= 0 ? 'success' : 'danger'} className="tabular-nums">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  subsGained >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                }`}
              />
              {formatSignedCompact(subsGained)} ({rangeLabel})
            </StatusBadge>
          }
        />

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="tabular-nums text-[32px] font-semibold leading-none tracking-[-0.03em] text-[var(--lg-text-primary)]">
            {hasCount ? formatExactNumber(totalSubscribers) : '—'}
          </span>
          {avgPerDay !== null && hasCount && (
            <span className="tabular-nums text-[12.5px] font-medium text-[var(--lg-text-secondary)]">
              {avgPerDay >= 0 ? '+' : ''}
              {avgPerDay.toFixed(1)} / day
            </span>
          )}
          {!hasCount && (
            <span className="text-[12.5px] text-[var(--lg-text-secondary)]">
              Run Sync to fetch live subscriber count
            </span>
          )}
        </div>

        {milestone && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--lg-text-secondary)] tabular-nums">
              <span>
                Next milestone:{' '}
                <strong className="font-semibold text-[var(--lg-text-primary)]">
                  {formatCompactNumber(milestone.next)}
                </strong>
              </span>
              <span>
                {formatExactNumber(milestone.remaining)} left ({milestone.pct.toFixed(0)}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={`Progress toward ${formatCompactNumber(milestone.next)} subscribers`}
              aria-valuenow={Math.round(milestone.pct)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.1]"
            >
              <div
                className="h-full rounded-full bg-neutral-700 transition-[width] duration-300 dark:bg-neutral-300"
                style={{ width: `${milestone.pct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {hasTrendBars && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[11.5px] font-medium text-[var(--lg-text-muted)]">
            Daily net subscribers (last 28 points)
          </span>
          <div className="h-16 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trends.slice(-28)} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                <XAxis dataKey="date" hide />
                <Tooltip
                  contentStyle={FROSTED_TOOLTIP_STYLE}
                  itemStyle={{ color: 'var(--lg-text-primary)', fontSize: '12px' }}
                  labelStyle={{ color: 'var(--lg-text-secondary)', fontWeight: 600, marginBottom: '2px' }}
                  cursor={{ fill: CHART_TOKENS.cursorFill }}
                  formatter={(val: number) => [val >= 0 ? `+${val}` : String(val), 'Subs']}
                />
                <Bar
                  dataKey="subs_gained"
                  fill="var(--lg-accent)"
                  fillOpacity={0.78}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={!prefersReducedMotion}
                  animationDuration={320}
                  animationEasing="ease-out"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </SurfacePanel>
  );
};
