import React, { useMemo, useState } from 'react';
import {
  Box,
  Card,
  CardContent,
  Chip,
  Skeleton,
  Typography,
} from '@mui/material';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, AlertTriangle } from 'lucide-react';
import type { VideoRow, WidgetHeight } from '../../api/types';
import { formatCompactNumber, formatOutlier } from '../../utils/format';

interface UploadPulseWidgetProps {
  videos: VideoRow[];
  height?: WidgetHeight;
  loading?: boolean;
  onSelectVideo: (videoId: string) => void;
}

interface ChartPoint {
  video_id: string;
  label: string;
  title: string;
  published_at: string | null;
  views: number;
  outlier_score: number | null;
  isThrottled: boolean;
  isBreakout: boolean;
}

function formatShortTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(5, 10);
  const day = String(d.getDate()).padStart(2, '0');
  const hr = String(d.getHours()).padStart(2, '0');
  return `${day} ${hr}h`;
}

function formatFullTimestamp(iso: string | null): string {
  if (!iso) return 'Unknown time';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const UploadPulseWidget: React.FC<UploadPulseWidgetProps> = ({
  videos,
  height = 'md',
  loading = false,
  onSelectVideo,
}) => {
  const [limit, setLimit] = useState<number>(20);

  const { points, throttleCliffKey, throttledCount, normalAvg } = useMemo(() => {
    const dated = videos
      .filter((v) => Boolean(v.published_at))
      .sort((a, b) => new Date(a.published_at!).getTime() - new Date(b.published_at!).getTime());

    const recent = dated.slice(-limit);
    const nonZeroViews = recent.map((v) => v.views).filter((v) => v > 0);
    const medianViews =
      nonZeroViews.length > 0
        ? [...nonZeroViews].sort((a, b) => a - b)[Math.floor(nonZeroViews.length / 2)]
        : 0;

    const built: ChartPoint[] = recent.map((v) => {
      const age = v.age_hours ?? null;
      const isThrottled =
        v.status_badge === 'flatlined' ||
        (age !== null && age >= 4 && v.views < 100 && medianViews >= 250);
      const isBreakout = v.status_badge === 'breakout';

      return {
        video_id: v.video_id,
        label: formatShortTimestamp(v.published_at),
        title: v.title,
        published_at: v.published_at,
        views: v.views,
        outlier_score: v.outlier_score,
        isThrottled,
        isBreakout,
      };
    });

    let cliffKey: string | null = null;
    let tailThrottled = 0;
    for (let i = built.length - 1; i >= 0; i -= 1) {
      if (built[i].isThrottled) {
        tailThrottled += 1;
      } else {
        break;
      }
    }
    if (tailThrottled >= 2 && tailThrottled < built.length) {
      cliffKey = built[built.length - tailThrottled].video_id;
    }

    const normalItems = built.filter((p) => !p.isThrottled);
    const avgNormal =
      normalItems.length > 0
        ? Math.round(normalItems.reduce((acc, p) => acc + p.views, 0) / normalItems.length)
        : 0;

    return {
      points: built,
      throttleCliffKey: cliffKey,
      throttledCount: tailThrottled,
      normalAvg: avgNormal,
    };
  }, [videos, limit]);

  if (loading && videos.length === 0) {
    return (
      <Card sx={{ height: '100%' }}>
        <CardContent sx={{ p: 2 }}>
          <Skeleton variant="text" width={200} height={22} />
          <Skeleton variant="rounded" height={220} sx={{ mt: 1.5 }} />
        </CardContent>
      </Card>
    );
  }

  const chartMinHeight = height === 'lg' ? 320 : height === 'md' ? 230 : 170;

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent
        sx={{
          p: 2,
          height: '100%',
          '&:last-child': { pb: 2 },
          display: 'flex',
          flexDirection: 'column',
          gap: 1.25,
        }}
      >
        {/* Header */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
            <Activity size={15} color="#5E6AD2" aria-hidden="true" />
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
              Upload Views (Chronological)
            </Typography>
            {throttleCliffKey && (
              <Chip
                size="small"
                icon={<AlertTriangle size={11} />}
                label={`Throttle cliff (${throttledCount})`}
                sx={{
                  height: 20,
                  fontSize: '0.65rem',
                  fontWeight: 600,
                  backgroundColor: 'rgba(239, 68, 68, 0.14)',
                  color: '#FCA5A5',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  '& .MuiChip-icon': { color: '#EF4444', ml: 0.5 },
                }}
              />
            )}
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            {[16, 20, 30].map((n) => {
              const active = limit === n;
              return (
                <Chip
                  key={n}
                  size="small"
                  label={`Last ${n}`}
                  onClick={() => setLimit(n)}
                  sx={{
                    height: 21,
                    fontSize: '0.65rem',
                    cursor: 'pointer',
                    backgroundColor: active ? 'rgba(94, 106, 210, 0.22)' : '#141418',
                    color: active ? '#C7D2FE' : '#71717A',
                    border: `1px solid ${active ? 'rgba(94, 106, 210, 0.45)' : 'rgba(255,255,255,0.06)'}`,
                  }}
                />
              );
            })}
          </Box>
        </Box>

        {/* Simple Legend */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
            <Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: '#5E6AD2' }} />
            <Typography variant="caption" sx={{ color: '#A1A1AA', fontSize: '0.7rem' }}>
              Normal ({formatCompactNumber(normalAvg)} avg)
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
            <Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: '#22C55E' }} />
            <Typography variant="caption" sx={{ color: '#A1A1AA', fontSize: '0.7rem' }}>
              Breakout
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6 }}>
            <Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: '#EF4444' }} />
            <Typography variant="caption" sx={{ color: '#A1A1AA', fontSize: '0.7rem' }}>
              Flatlined
            </Typography>
          </Box>
        </Box>

        {/* Views Bar Chart */}
        {points.length === 0 ? (
          <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 160 }}>
            <Typography variant="body2" sx={{ color: '#71717A' }}>
              No published uploads in the selected filter window.
            </Typography>
          </Box>
        ) : (
          <Box sx={{ flex: 1, minHeight: chartMinHeight, width: '100%' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={points}
                margin={{ top: 10, right: 12, left: 0, bottom: 2 }}
                onClick={(state) => {
                  const vid = state?.activePayload?.[0]?.payload?.video_id as string | undefined;
                  if (vid) onSelectVideo(vid);
                }}
              >
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="video_id"
                  tickFormatter={(vid) => points.find((p) => p.video_id === vid)?.label ?? ''}
                  tick={{ fill: '#A1A1AA', fontSize: 10 }}
                  axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                  tickLine={false}
                  minTickGap={16}
                />
                <YAxis
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                  tick={{ fill: '#A1A1AA', fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const p = payload[0].payload as ChartPoint;
                    return (
                      <Box
                        sx={{
                          backgroundColor: '#18181D',
                          border: '1px solid rgba(255,255,255,0.14)',
                          borderRadius: 1.5,
                          p: 1.25,
                          maxWidth: 260,
                          boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                        }}
                      >
                        <Typography variant="caption" sx={{ color: '#FAFAFA', fontWeight: 600, display: 'block', mb: 0.35 }}>
                          {p.title}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 0.6, fontSize: '0.67rem' }}>
                          {formatFullTimestamp(p.published_at)}
                        </Typography>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, fontSize: '0.75rem' }}>
                          <span style={{ color: '#A1A1AA' }}>Views</span>
                          <span className="tabular-nums" style={{ color: p.isThrottled ? '#FCA5A5' : '#FAFAFA', fontWeight: 600 }}>
                            {p.views.toLocaleString()} ({formatOutlier(p.outlier_score)})
                          </span>
                        </Box>
                      </Box>
                    );
                  }}
                />
                {throttleCliffKey && (
                  <ReferenceLine
                    x={throttleCliffKey}
                    stroke="#EF4444"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    label={{
                      value: 'Throttle cliff',
                      fill: '#F87171',
                      fontSize: 10,
                      position: 'insideTopRight',
                    }}
                  />
                )}
                <Bar
                  dataKey="views"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                  style={{ cursor: 'pointer' }}
                >
                  {points.map((entry) => (
                    <Cell
                      key={entry.video_id}
                      fill={
                        entry.isThrottled
                          ? '#EF4444'
                          : entry.isBreakout
                            ? '#22C55E'
                            : '#5E6AD2'
                      }
                      fillOpacity={entry.isThrottled ? 0.95 : 0.86}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Box>
        )}
      </CardContent>
    </Card>
  );
};
