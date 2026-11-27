import React from 'react';
import {
  Box,
  Card,
  CardContent,
  Grid,
  Skeleton,
  Tooltip as MuiTooltip,
  Typography,
} from '@mui/material';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Clock,
  Eye,
  Flame,
  MessageSquare,
  MousePointerClick,
  Percent,
  UserPlus,
} from 'lucide-react';
import type { ContentFilter, OverviewResponse } from '../../api/types';
import {
  formatCompactNumber,
  formatOutlier,
  formatPercent,
} from '../../utils/format';
import { VelocityWatchlist } from './VelocityWatchlist';
import { METRIC_TOOLTIPS } from '../../utils/metrics';

interface OverviewViewProps {
  data?: OverviewResponse;
  loading: boolean;
  contentType: ContentFilter;
  onSelectVideo: (videoId: string) => void;
}

interface KpiCardProps {
  label: string;
  tooltip?: string;
  value: string;
  sublabel?: string;
  icon: React.ReactNode;
}

const KpiCard: React.FC<KpiCardProps> = ({ label, tooltip, value, sublabel, icon }) => (
  <Card sx={{ height: '100%' }}>
    <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <MuiTooltip title={tooltip ?? ''} disableHoverListener={!tooltip} arrow placement="top">
          <Typography
            variant="caption"
            sx={{
              color: '#A1A1AA',
              fontWeight: 500,
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              fontSize: '0.68rem',
              cursor: tooltip ? 'help' : 'default',
              textDecoration: tooltip ? 'underline dotted rgba(161, 161, 170, 0.45)' : 'none',
              textUnderlineOffset: '3px',
            }}
          >
            {label}
          </Typography>
        </MuiTooltip>
        <Box sx={{ color: '#71717A', display: 'flex' }} aria-hidden="true">
          {icon}
        </Box>
      </Box>
      <Typography
        className="tabular-nums"
        sx={{ fontSize: '1.5rem', fontWeight: 600, letterSpacing: '-0.02em', color: '#FAFAFA' }}
      >
        {value}
      </Typography>
      {sublabel && (
        <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mt: 0.4 }}>
          {sublabel}
        </Typography>
      )}
    </CardContent>
  </Card>
);

export const OverviewView: React.FC<OverviewViewProps> = ({
  data,
  loading,
  contentType,
  onSelectVideo,
}) => {
  if (loading && !data) {
    return (
      <Grid container spacing={2}>
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <Grid item xs={6} sm={4} lg={2} key={i}>
            <Skeleton variant="rounded" height={104} sx={{ bgcolor: '#141418' }} />
          </Grid>
        ))}
        <Grid item xs={12}>
          <Skeleton variant="rounded" height={300} sx={{ bgcolor: '#141418' }} />
        </Grid>
      </Grid>
    );
  }

  const kpis = data?.kpis;
  const trends = data?.daily_trends ?? [];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {/* Multi-channel KPI Strip */}
      <Grid container spacing={1.75}>
        <Grid item xs={6} sm={4} lg={2}>
          <KpiCard
            label="Views"
            value={formatCompactNumber(kpis?.total_views ?? 0)}
            sublabel={`${kpis?.video_count ?? 0} videos in window`}
            icon={<Eye size={15} strokeWidth={1.75} />}
          />
        </Grid>
        <Grid item xs={6} sm={4} lg={2}>
          <KpiCard
            label="Watch Hours"
            tooltip={METRIC_TOOLTIPS.watchHours}
            value={formatCompactNumber(kpis?.total_watch_hours ?? 0)}
            sublabel="Total watch time"
            icon={<Clock size={15} strokeWidth={1.75} />}
          />
        </Grid>
        <Grid item xs={6} sm={4} lg={2}>
          <KpiCard
            label="Subs Gained"
            tooltip={METRIC_TOOLTIPS.subs}
            value={`+${formatCompactNumber(kpis?.total_subs_gained ?? 0)}`}
            sublabel="Net new subscribers"
            icon={<UserPlus size={15} strokeWidth={1.75} />}
          />
        </Grid>
        <Grid item xs={6} sm={4} lg={2}>
          <KpiCard
            label={contentType === 'long_form' ? 'Avg CTR' : 'Avg VVSA'}
            tooltip={contentType === 'long_form' ? METRIC_TOOLTIPS.ctr : METRIC_TOOLTIPS.vvsa}
            value={
              contentType === 'long_form'
                ? formatPercent(kpis?.avg_ctr_pct)
                : formatPercent(kpis?.avg_viewed_pct)
            }
            sublabel={contentType === 'long_form' ? 'Impressions CTR' : 'Viewed vs Swiped'}
            icon={<MousePointerClick size={15} strokeWidth={1.75} />}
          />
        </Grid>
        <Grid item xs={6} sm={4} lg={2}>
          <KpiCard
            label="Avg % Viewed"
            tooltip={METRIC_TOOLTIPS.avgPctViewed}
            value={formatPercent(kpis?.avg_pct_viewed)}
            sublabel={
              contentType === 'all' && kpis?.avg_ctr_pct != null
                ? `Long CTR ${formatPercent(kpis.avg_ctr_pct)}`
                : 'Retention average'
            }
            icon={<Percent size={15} strokeWidth={1.75} />}
          />
        </Grid>
        <Grid item xs={6} sm={4} lg={2}>
          <KpiCard
            label="Breakouts"
            tooltip={METRIC_TOOLTIPS.breakouts}
            value={String(kpis?.breakout_count ?? 0)}
            sublabel="Above outlier median"
            icon={<Flame size={15} strokeWidth={1.75} color="#22C55E" />}
          />
        </Grid>
        <Grid item xs={6} sm={4} lg={2}>
          <KpiCard
            label="Comments"
            tooltip={METRIC_TOOLTIPS.comments}
            value={formatCompactNumber(kpis?.total_comments ?? 0)}
            sublabel="Total viewer comments"
            icon={<MessageSquare size={15} strokeWidth={1.75} color="#38BDF8" />}
          />
        </Grid>
      </Grid>

      {/* Daily Trend Charts */}
      <Grid container spacing={2}>
        <Grid item xs={12} lg={8}>
          <Card>
            <CardContent sx={{ p: 2.25 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Box>
                  <Typography variant="h6">Daily Views Trend</Typography>
                  <Typography variant="caption" sx={{ color: '#71717A' }}>
                    Aggregated across selected channels and content filter
                  </Typography>
                </Box>
              </Box>
              {trends.length === 0 ? (
                <Box sx={{ py: 8, textAlign: 'center', color: '#71717A', fontSize: '0.82rem' }}>
                  No daily time-series rows yet. Upload YouTube Studio Totals/Chart CSV or sync a channel.
                </Box>
              ) : (
                <Box sx={{ width: '100%', height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trends} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="viewsFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#5E6AD2" stopOpacity={0.32} />
                          <stop offset="100%" stopColor="#5E6AD2" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val) => formatCompactNumber(Number(val))}
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={52}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181D',
                          border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                        formatter={(value: number) => [formatCompactNumber(value), 'Views']}
                      />
                      <Area
                        type="monotone"
                        dataKey="views"
                        stroke="#7C86E3"
                        strokeWidth={2}
                        fill="url(#viewsFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </Box>
              )}
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} lg={4}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25 }}>
              <Typography variant="h6" sx={{ mb: 0.25 }}>
                Watch Hours &amp; Subscribers
              </Typography>
              <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 2 }}>
                Daily watch-time distribution
              </Typography>
              {trends.length === 0 ? (
                <Box sx={{ py: 8, textAlign: 'center', color: '#71717A', fontSize: '0.82rem' }}>
                  No daily watch-time data available yet.
                </Box>
              ) : (
                <Box sx={{ width: '100%', height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trends} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val) => formatCompactNumber(Number(val))}
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181D',
                          border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      />
                      <Bar
                        dataKey="watch_time_hours"
                        name="Watch Hours"
                        fill="#38BDF8"
                        radius={[3, 3, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Bottom Row: <24h Live Velocity Watchlist + Top Outliers */}
      <Grid container spacing={2}>
        <Grid item xs={12} lg={7}>
          <VelocityWatchlist
            videos={data?.live_watchlist ?? []}
            onSelectVideo={onSelectVideo}
          />
        </Grid>
        <Grid item xs={12} lg={5}>
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25 }}>
              <Typography variant="h6" sx={{ mb: 1.75 }}>
                Top Outliers in Range
              </Typography>
              {(data?.top_performers ?? []).length === 0 ? (
                <Typography variant="body2" sx={{ color: '#71717A' }}>
                  No videos in this date range.
                </Typography>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {(data?.top_performers ?? []).map((v) => (
                    <Box
                      key={v.video_id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectVideo(v.video_id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') onSelectVideo(v.video_id);
                      }}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 1.5,
                        p: 1.25,
                        borderRadius: 1.5,
                        backgroundColor: '#0D0D10',
                        border: '1px solid rgba(255,255,255,0.06)',
                        cursor: 'pointer',
                        '&:hover': {
                          borderColor: 'rgba(255,255,255,0.16)',
                          backgroundColor: '#141418',
                        },
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
                          {v.title}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#71717A' }}>
                          {v.channel_name} • {v.content_type === 'short' ? 'Short' : 'Long-form'}
                        </Typography>
                      </Box>
                      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                        <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 600 }}>
                          {formatCompactNumber(v.views)}
                        </Typography>
                        <Typography
                          variant="caption"
                          className="tabular-nums"
                          sx={{
                            color: v.status_badge === 'breakout' ? '#4ADE80' : '#A1A1AA',
                            fontWeight: 600,
                          }}
                        >
                          {formatOutlier(v.outlier_score)}
                        </Typography>
                      </Box>
                    </Box>
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
};
