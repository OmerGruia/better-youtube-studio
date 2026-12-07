import React, { useEffect, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import type { DailyTrendPoint, DateRangeFilter } from '../../api/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import {
  CHART_TOKENS,
  RECHARTS_TOOLTIP_ITEM_STYLE,
  RECHARTS_TOOLTIP_LABEL_STYLE,
  RECHARTS_TOOLTIP_STYLE,
} from '../../theme';
import { formatCompactNumber, formatExactNumber, formatSignedCompact } from '../../utils/format';
import { RollingNumber } from '../common/RollingNumber';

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

export const SubscriberWidget: React.FC<SubscriberWidgetProps> = React.memo(({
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
  const [hasMountedChart, setHasMountedChart] = useState(false);

  useEffect(() => {
    if (hasMountedChart || !hasTrendBars) return;
    const timer = window.setTimeout(() => setHasMountedChart(true), 360);
    return () => window.clearTimeout(timer);
  }, [hasMountedChart, hasTrendBars]);

  return (
    <Card padding={5} height="100%">
      <VStack gap={4} height="100%" justify="between">
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
            <Heading level={3} weight="semibold">
              Subscribers
            </Heading>
            <HStack gap={1.5} vAlign="center">
              <StatusDot
                variant={subsGained >= 0 ? 'success' : 'error'}
                label={subsGained >= 0 ? 'Subscriber gain' : 'Subscriber loss'}
              />
              <Text
                size="sm"
                weight="medium"
                hasTabularNumbers
                className={subsGained >= 0 ? 'bys-text-success' : 'bys-text-error'}
              >
                <RollingNumber
                  value={formatSignedCompact(subsGained)}
                  numericValue={subsGained}
                  resetKey={dateRange}
                />{' '}
                ({rangeLabel})
              </Text>
            </HStack>
          </HStack>

          <HStack hAlign="between" vAlign="end" gap={2} wrap="wrap">
            <span
              className="tabular-nums"
              style={{
                fontSize: 32,
                fontWeight: 500,
                letterSpacing: '-0.03em',
                lineHeight: 1.1,
                color: 'var(--color-text-primary)',
              }}
            >
              {hasCount ? (
                <RollingNumber value={formatExactNumber(totalSubscribers)} numericValue={totalSubscribers} />
              ) : (
                '—'
              )}
            </span>
            {avgPerDay !== null && hasCount && (
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {avgPerDay >= 0 ? '+' : ''}
                {avgPerDay.toFixed(1)} / day
              </Text>
            )}
            {!hasCount && (
              <Text type="supporting" color="secondary">
                Run Sync to fetch live subscriber count
              </Text>
            )}
          </HStack>

          {milestone && (
            <VStack gap={1.5}>
              <HStack hAlign="between" vAlign="center" gap={2}>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  Next milestone: <strong style={{ color: 'var(--color-text-primary)' }}>{formatCompactNumber(milestone.next)}</strong>
                </Text>
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  <RollingNumber value={formatExactNumber(milestone.remaining)} numericValue={milestone.remaining} />{' '}
                  left ({milestone.pct.toFixed(0)}%)
                </Text>
              </HStack>
              <ProgressBar
                label={`Progress toward ${formatCompactNumber(milestone.next)} subscribers`}
                isLabelHidden
                value={milestone.pct}
                max={100}
                variant="neutral"
              />
            </VStack>
          )}
        </VStack>

        {hasTrendBars && (
          <VStack gap={1.5}>
            <Text type="supporting" color="secondary" size="xsm">
              Daily net subscribers (last 28 points)
            </Text>
            <div style={{ width: '100%', height: 64 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trends.slice(-28)} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                  <XAxis dataKey="date" hide />
                  <Tooltip
                    contentStyle={RECHARTS_TOOLTIP_STYLE}
                    itemStyle={RECHARTS_TOOLTIP_ITEM_STYLE}
                    labelStyle={RECHARTS_TOOLTIP_LABEL_STYLE}
                    cursor={{ fill: CHART_TOKENS.cursorFill }}
                    formatter={(val: number) => [val >= 0 ? `+${val}` : String(val), 'Subs']}
                  />
                  <Bar
                    dataKey="subs_gained"
                    fill={CHART_TOKENS.mutedBar}
                    radius={[2, 2, 0, 0]}
                    isAnimationActive={!prefersReducedMotion && !hasMountedChart}
                    animationDuration={320}
                    animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </VStack>
        )}
      </VStack>
    </Card>
  );
});
