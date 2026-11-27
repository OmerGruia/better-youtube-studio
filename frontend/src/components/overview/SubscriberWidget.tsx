import React from 'react';
import { Box, Card, CardContent, Chip, LinearProgress, Typography } from '@mui/material';
import { Bar, BarChart, ResponsiveContainer, Tooltip } from 'recharts';
import { TrendingUp, Users } from 'lucide-react';
import type { DailyTrendPoint, DateRangeFilter, WidgetHeight, WidgetSize } from '../../api/types';
import { formatCompactNumber, formatExactNumber } from '../../utils/format';

interface SubscriberWidgetProps {
  totalSubscribers: number | null | undefined;
  subsGained: number;
  dateRange: DateRangeFilter;
  trends?: DailyTrendPoint[];
  size?: WidgetSize;
  height?: WidgetHeight;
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

export const SubscriberWidget: React.FC<SubscriberWidgetProps> = ({
  totalSubscribers,
  subsGained,
  dateRange,
  trends = [],
  size = 'half',
  height = 'sm',
}) => {
  const hasCount = totalSubscribers !== null && totalSubscribers !== undefined;
  const milestone = hasCount ? getNextMilestone(totalSubscribers) : null;
  const rangeLabel = dateRange === 'all' ? 'all time' : `last ${dateRange}`;
  const isExpanded = height !== 'sm';
  const daysInRange: number | null =
    dateRange === '7d'
      ? 7
      : dateRange === '28d'
        ? 28
        : dateRange === '90d'
          ? 90
          : null;
  const avgPerDay = daysInRange !== null ? subsGained / daysInRange : null;

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent
        sx={{
          p: 2.25,
          height: '100%',
          '&:last-child': { pb: 2.25 },
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          gap: 1.25,
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Users size={15} color="#5E6AD2" strokeWidth={2} aria-hidden="true" />
              <Typography
                variant="caption"
                sx={{
                  color: '#A1A1AA',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  fontSize: '0.68rem',
                }}
              >
                Total Subscribers
              </Typography>
            </Box>
            <Chip
              size="small"
              icon={<TrendingUp size={11} color={subsGained >= 0 ? '#4ADE80' : '#FB7185'} />}
              label={`${subsGained >= 0 ? '+' : ''}${formatCompactNumber(subsGained)} (${rangeLabel})`}
              sx={{
                height: 22,
                fontSize: '0.7rem',
                fontFamily: 'JetBrains Mono, monospace',
                backgroundColor:
                  subsGained >= 0 ? 'rgba(34, 197, 94, 0.12)' : 'rgba(244, 63, 94, 0.12)',
                color: subsGained >= 0 ? '#4ADE80' : '#FB7185',
                border: `1px solid ${
                  subsGained >= 0 ? 'rgba(34, 197, 94, 0.28)' : 'rgba(244, 63, 94, 0.28)'
                }`,
              }}
            />
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <Typography
              className="tabular-nums"
              sx={{
                fontSize: { xs: '1.75rem', sm: size === 'compact' ? '1.65rem' : '2rem' },
                fontWeight: 700,
                letterSpacing: '-0.03em',
                color: '#FAFAFA',
                lineHeight: 1.1,
              }}
            >
              {hasCount ? formatExactNumber(totalSubscribers) : '—'}
            </Typography>
            {isExpanded && avgPerDay !== null && (
              <Typography variant="caption" className="tabular-nums" sx={{ color: '#A1A1AA' }}>
                {avgPerDay >= 0 ? '+' : ''}
                {avgPerDay.toFixed(1)}/day avg
              </Typography>
            )}
            {!hasCount && (
              <Typography variant="caption" sx={{ color: '#71717A' }}>
                Click Sync Now to pull live count
              </Typography>
            )}
          </Box>

          {milestone && (
            <Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.6 }}>
                <Typography variant="caption" sx={{ color: '#A1A1AA', fontSize: '0.72rem' }}>
                  Next milestone:{' '}
                  <strong className="tabular-nums" style={{ color: '#FAFAFA' }}>
                    {formatCompactNumber(milestone.next)}
                  </strong>
                </Typography>
                <Typography variant="caption" className="tabular-nums" sx={{ color: '#71717A', fontSize: '0.7rem' }}>
                  {formatExactNumber(milestone.remaining)} to go ({milestone.pct.toFixed(0)}%)
                </Typography>
              </Box>
              <LinearProgress
                variant="determinate"
                value={milestone.pct}
                aria-label={`Progress toward ${formatCompactNumber(milestone.next)} subscribers`}
                sx={{
                  height: 6,
                  borderRadius: 99,
                  backgroundColor: 'rgba(255, 255, 255, 0.08)',
                  '& .MuiLinearProgress-bar': {
                    borderRadius: 99,
                    background: 'linear-gradient(90deg, #5E6AD2 0%, #38BDF8 100%)',
                  },
                }}
              />
            </Box>
          )}
        </Box>

        {isExpanded && trends.some((t) => t.subs_gained !== 0) && (
          <Box sx={{ mt: 'auto', pt: 1 }}>
            <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 0.5, fontSize: '0.68rem' }}>
              Daily subscriber gains
            </Typography>
            <Box sx={{ width: '100%', height: height === 'lg' ? 140 : 72 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trends.slice(-28)} margin={{ top: 2, right: 2, left: 2, bottom: 0 }}>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181D',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: 6,
                      fontSize: 11,
                    }}
                    formatter={(val: number) => [val >= 0 ? `+${val}` : String(val), 'Subs']}
                  />
                  <Bar dataKey="subs_gained" fill="#5E6AD2" radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </Box>
        )}
      </CardContent>
    </Card>
  );
};
