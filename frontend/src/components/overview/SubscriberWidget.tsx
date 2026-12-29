import React from 'react';
import { Card, Heading, HStack, ProgressBar, StatusDot, Text, VStack } from '../../ui';
import type { DailyTrendPoint, DateRangeFilter } from '../../api/types';
import { CHART_TOKENS } from '../../theme';
import { formatCompactNumber, formatExactNumber, formatSignedCompact } from '../../utils/format';
import { StudioBarChart } from '../charts/CanvasCharts';
import { RollingNumber } from '../common/RollingNumber';
import { LiveDeltaChip, LiveSweep, useLiveMetricTick } from '../common/LiveMetric';

interface SubscriberWidgetProps {
  totalSubscribers: number | null | undefined;
  subsGained: number;
  dateRange: DateRangeFilter;
  trends?: DailyTrendPoint[];
  audienceLabel?: string;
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
  audienceLabel = 'Subscribers',
}) => {
  const hasCount = totalSubscribers !== null && totalSubscribers !== undefined;
  const subsTick = useLiveMetricTick({ kind: 'subscribers' }, totalSubscribers);
  const milestone = hasCount ? getNextMilestone(totalSubscribers) : null;
  const rangeLabel = dateRange === 'all' ? 'all time' : dateRange;
  const daysInRange =
    dateRange === '7d' ? 7 : dateRange === '28d' ? 28 : dateRange === '90d' ? 90 : null;
  const avgPerDay = daysInRange !== null ? subsGained / daysInRange : null;
  const hasTrendBars = trends.some((t) => t.subs_gained !== 0);

  return (
    <Card padding={5} height="100%" className="bys-live-container">
      <VStack gap={4} height="100%" justify="between">
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
            <Heading level={3} weight="semibold">
              {audienceLabel}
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
                display: 'inline-flex',
                alignItems: 'baseline',
                gap: 8,
              }}
            >
              {hasCount ? (
                <>
                  <RollingNumber value={formatExactNumber(totalSubscribers)} numericValue={totalSubscribers} />
                  <LiveDeltaChip delta={subsTick.delta} deltaKey={subsTick.deltaKey} />
                </>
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
                Run Sync to fetch live {audienceLabel.toLowerCase()} count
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
            <StudioBarChart<DailyTrendPoint>
              data={trends.slice(-28)}
              height={64}
              xKey="date"
              showXAxis={false}
              showYAxis={false}
              showGrid={false}
              series={[
                {
                  dataKey: 'subs_gained',
                  color: CHART_TOKENS.mutedBar,
                  radius: 2,
                },
              ]}
              renderTooltip={(row) => (
                <div>
                  <div style={{ color: 'var(--color-text-secondary)', fontWeight: 500, marginBottom: 2 }}>
                    {row.date}
                  </div>
                  <div className="tabular-nums">
                    Subs: {row.subs_gained >= 0 ? `+${row.subs_gained}` : String(row.subs_gained)}
                  </div>
                </div>
              )}
              ariaLabel="Daily net subscribers"
            />
          </VStack>
        )}
      </VStack>
      <LiveSweep sweepKey={subsTick.sweepKey} />
    </Card>
  );
});
