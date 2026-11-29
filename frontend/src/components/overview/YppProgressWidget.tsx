import React, { useState } from 'react';
import {
  Box,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  Skeleton,
  Typography,
} from '@mui/material';
import { DollarSign, ShieldCheck, TrendingUp } from 'lucide-react';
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
  const [selectedIdx, setSelectedIdx] = useState(0);

  if (loading && !data) {
    return (
      <Card sx={{ height: '100%' }}>
        <CardContent sx={{ p: 2 }}>
          <Skeleton variant="text" width={180} height={22} />
          <Skeleton variant="rounded" height={120} sx={{ mt: 1.5 }} />
        </CardContent>
      </Card>
    );
  }

  const active: YppChannelProgress | undefined = channels[selectedIdx] ?? channels[0];

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent
        sx={{
          p: 2,
          height: '100%',
          '&:last-child': { pb: 2 },
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <DollarSign size={15} color="#4ADE80" aria-hidden="true" />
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
              YPP &amp; Monetization Tracker
            </Typography>
          </Box>
          {data && (
            <Chip
              size="small"
              icon={<TrendingUp size={12} />}
              label={data.sponsor_readiness_tier}
              sx={{
                height: 22,
                fontSize: '0.68rem',
                backgroundColor: 'rgba(94, 106, 210, 0.14)',
                color: '#C7D2FE',
                border: '1px solid rgba(94, 106, 210, 0.35)',
                '& .MuiChip-icon': { color: '#818CF8', ml: 0.5 },
              }}
            />
          )}
        </Box>

        {channels.length > 1 && (
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
            {channels.map((ch, idx) => (
              <Chip
                key={ch.channel_id}
                size="small"
                label={ch.channel_name}
                onClick={() => setSelectedIdx(idx)}
                sx={{
                  height: 22,
                  fontSize: '0.7rem',
                  cursor: 'pointer',
                  backgroundColor: idx === selectedIdx ? '#5E6AD2' : '#141418',
                  color: idx === selectedIdx ? '#FAFAFA' : '#A1A1AA',
                  border: `1px solid ${idx === selectedIdx ? '#7C86E3' : 'rgba(255,255,255,0.08)'}`,
                }}
              />
            ))}
          </Box>
        )}

        {!active ? (
          <Typography variant="body2" sx={{ color: '#71717A' }}>
            Connect a YouTube channel to track YPP eligibility and RPM projections.
          </Typography>
        ) : (
          <>
            {/* Subscribers */}
            <Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.4 }}>
                <Typography variant="caption" sx={{ color: '#D4D4D8', fontWeight: 500 }}>
                  Subscribers ({active.channel_name})
                </Typography>
                <Typography variant="caption" className="tabular-nums" sx={{ color: '#FAFAFA', fontWeight: 600 }}>
                  {active.subscribers.toLocaleString()} / {active.subscribers_target.toLocaleString()}
                </Typography>
              </Box>
              <LinearProgress
                variant="determinate"
                value={pct(active.subscribers, active.subscribers_target)}
                sx={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  '& .MuiLinearProgress-bar': { backgroundColor: '#5E6AD2', borderRadius: 3 },
                }}
              />
              <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.67rem' }}>
                {active.subs_pace_28d_per_day}/day (28d) • {formatEta(active.est_days_to_1k_subs)}
              </Typography>
            </Box>

            {/* Long-Form Watch Hours (365d) */}
            <Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.4 }}>
                <Typography variant="caption" sx={{ color: '#D4D4D8', fontWeight: 500 }}>
                  Long-Form Watch Hours (365d)
                </Typography>
                <Typography variant="caption" className="tabular-nums" sx={{ color: '#38BDF8', fontWeight: 600 }}>
                  {active.longform_watch_hours_365d.toLocaleString()}h / {active.watch_hours_target.toLocaleString()}h
                </Typography>
              </Box>
              <LinearProgress
                variant="determinate"
                value={pct(active.longform_watch_hours_365d, active.watch_hours_target)}
                sx={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  '& .MuiLinearProgress-bar': { backgroundColor: '#38BDF8', borderRadius: 3 },
                }}
              />
              <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.67rem' }}>
                {active.watch_hours_pace_28d_per_day}h/day (28d) • {formatEta(active.est_days_to_ypp_watch_hours)}
              </Typography>
            </Box>

            {/* Shorts Views (90d) */}
            <Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.4 }}>
                <Typography variant="caption" sx={{ color: '#D4D4D8', fontWeight: 500 }}>
                  Shorts Views (90d — Alt Path)
                </Typography>
                <Typography variant="caption" className="tabular-nums" sx={{ color: '#A78BFA', fontWeight: 600 }}>
                  {formatCompactNumber(active.shorts_views_90d)} / {formatCompactNumber(active.shorts_views_target)}
                </Typography>
              </Box>
              <LinearProgress
                variant="determinate"
                value={pct(active.shorts_views_90d, active.shorts_views_target)}
                sx={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  '& .MuiLinearProgress-bar': { backgroundColor: '#A78BFA', borderRadius: 3 },
                }}
              />
              <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.67rem' }}>
                {formatCompactNumber(active.shorts_views_pace_28d_per_day)}/day (28d) • {formatEta(active.est_days_to_ypp_shorts)}
              </Typography>
            </Box>

            {/* Footer Run-Rate Summary */}
            <Box
              sx={{
                mt: 'auto',
                pt: 1,
                borderTop: '1px solid rgba(255,255,255,0.07)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 1,
              }}
            >
              <Box>
                <Typography variant="caption" sx={{ color: '#71717A', display: 'block', fontSize: '0.66rem' }}>
                  Post-YPP AdSense Run-Rate
                </Typography>
                <Typography variant="body2" className="tabular-nums" sx={{ color: '#4ADE80', fontWeight: 600 }}>
                  {formatUsd(active.est_monthly_revenue_low_usd)} – {formatUsd(active.est_monthly_revenue_high_usd)}/mo
                </Typography>
              </Box>
              <Box sx={{ textAlign: 'right' }}>
                <Typography variant="caption" sx={{ color: '#71717A', display: 'block', fontSize: '0.66rem' }}>
                  All-Platform 28d Reach
                </Typography>
                <Typography variant="body2" className="tabular-nums" sx={{ color: '#FAFAFA', fontWeight: 600 }}>
                  {formatCompactNumber(data?.combined_monthly_views_28d ?? 0)} / {formatCompactNumber(data?.sponsor_next_milestone_views ?? 500_000)}
                </Typography>
              </Box>
              {active.ypp_eligible && (
                <Chip
                  size="small"
                  icon={<ShieldCheck size={13} />}
                  label="YPP Ready"
                  sx={{
                    height: 22,
                    fontSize: '0.68rem',
                    backgroundColor: 'rgba(34, 197, 94, 0.16)',
                    color: '#4ADE80',
                  }}
                />
              )}
            </Box>
          </>
        )}
      </CardContent>
    </Card>
  );
};
