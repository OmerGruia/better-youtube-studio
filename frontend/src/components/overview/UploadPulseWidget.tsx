import React, { useCallback, useMemo, useState } from 'react';
import { BarChart2, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import {
  EmptyState,
  SectionHeader,
  SkeletonPanel,
  StatusBadge,
  SurfacePanel,
} from '@/components/ui';
import type { VideoRow } from '../../api/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { CHART_TOKENS } from '../../theme';
import { formatCompactNumber, formatOutlier } from '../../utils/format';

type ChartView = 'bar' | 'line';

const VIEW_STORAGE_KEY = 'bys_upload_pulse_view';

const FROSTED_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--lg-surface-elevated)',
  backdropFilter: 'blur(16px)',
  WebkitBackdropFilter: 'blur(16px)',
  border: '1px solid var(--lg-border)',
  borderRadius: '12px',
  color: 'var(--lg-text-primary)',
  fontSize: '12px',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.16)',
  padding: '10px 12px',
  maxWidth: 260,
};

function readStoredView(): ChartView {
  try {
    const val = window.localStorage.getItem(VIEW_STORAGE_KEY);
    if (val === 'bar' || val === 'line') {
      return val;
    }
  } catch {
    // ignore storage errors
  }
  return 'bar';
}

function getPointColor(point: ChartPoint): string {
  if (point.isThrottled) return '#ef4444';
  if (point.isBreakout) return '#10b981';
  return 'var(--lg-accent)';
}

interface UploadPulseWidgetProps {
  videos: VideoRow[];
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
  loading = false,
  onSelectVideo,
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [limit, setLimit] = useState<number>(30);
  const [chartView, setChartView] = useState<ChartView>(readStoredView);

  const handleChangeView = useCallback((next: ChartView) => {
    setChartView(next);
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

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

  const renderTooltip = useCallback(
    ({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: ChartPoint }> }) => {
      if (!active || !payload || payload.length === 0) return null;
      const p = payload[0]?.payload;
      if (!p) return null;
      return (
        <div style={FROSTED_TOOLTIP_STYLE}>
          <div className="mb-0.5 font-semibold text-[var(--lg-text-primary)]">{p.title}</div>
          <div className="mb-2 text-[11px] text-[var(--lg-text-secondary)]">
            {formatFullTimestamp(p.published_at)}
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--lg-text-secondary)]">Views</span>
            <span
              className={`tabular-nums font-semibold ${
                p.isThrottled ? 'text-rose-600 dark:text-rose-400' : ''
              }`}
            >
              {p.views.toLocaleString()} ({formatOutlier(p.outlier_score)})
            </span>
          </div>
        </div>
      );
    },
    [],
  );

  if (loading && videos.length === 0) {
    return <SkeletonPanel lines={5} />;
  }

  return (
    <SurfacePanel className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <SectionHeader title="Upload Pulse" />
            {throttleCliffKey && (
              <StatusBadge tone="danger">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-rose-500" />
                Throttle cliff ({throttledCount})
              </StatusBadge>
            )}
          </div>
          <p className="text-[12.5px] text-[var(--lg-text-secondary)]">
            Chronological views per upload · click any {chartView === 'bar' ? 'bar' : 'point'} to inspect
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--lg-text-secondary)]">
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-neutral-600 dark:bg-neutral-300" />
              Normal ({formatCompactNumber(normalAvg)} avg)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
              Breakout
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-rose-500" />
              Flatlined
            </span>
          </div>

          <div className="flex items-center gap-2">
            <GlassTabs
              aria-label="Chart type"
              size="sm"
              value={chartView}
              onValueChange={handleChangeView}
              options={[
                { value: 'bar', label: '', 'aria-label': 'Bar chart', icon: <BarChart2 size={14} strokeWidth={1.8} /> },
                { value: 'line', label: '', 'aria-label': 'Line chart', icon: <TrendingUp size={14} strokeWidth={1.8} /> },
              ]}
            />

            <GlassTabs
              aria-label="Number of recent uploads"
              size="sm"
              value={String(limit)}
              onValueChange={(val) => setLimit(Number(val))}
              options={[
                { value: '10', label: '10' },
                { value: '30', label: '30' },
                { value: '50', label: '50' },
              ]}
            />
          </div>
        </div>
      </div>

      {points.length === 0 ? (
        <EmptyState title="No uploads" />
      ) : (
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartView === 'bar' ? (
              <BarChart
                data={points}
                margin={{ top: 10, right: 8, left: 0, bottom: 0 }}
                onClick={(state) => {
                  const vid = state?.activePayload?.[0]?.payload?.video_id as string | undefined;
                  if (vid) onSelectVideo(vid);
                }}
              >
                <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                <XAxis
                  dataKey="video_id"
                  tickFormatter={(vid) => points.find((p) => p.video_id === vid)?.label ?? ''}
                  tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                  axisLine={{ stroke: 'var(--lg-border)' }}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                  tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <Tooltip
                  cursor={{ fill: CHART_TOKENS.cursorFill }}
                  content={renderTooltip}
                />
                {throttleCliffKey && (
                  <ReferenceLine
                    x={throttleCliffKey}
                    stroke="#ef4444"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    label={{
                      value: 'Throttle cliff',
                      fill: '#ef4444',
                      fontSize: 10,
                      position: 'insideTopRight',
                    }}
                  />
                )}
                <Bar
                  dataKey="views"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={26}
                  isAnimationActive={!prefersReducedMotion}
                  animationDuration={320}
                  animationEasing="ease-out"
                  style={{ cursor: 'pointer' }}
                >
                  {points.map((entry) => (
                    <Cell
                      key={entry.video_id}
                      fill={getPointColor(entry)}
                      fillOpacity={entry.isThrottled || entry.isBreakout ? 0.92 : 0.78}
                    />
                  ))}
                </Bar>
              </BarChart>
            ) : (
              <LineChart
                data={points}
                margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                onClick={(state) => {
                  const vid = state?.activePayload?.[0]?.payload?.video_id as string | undefined;
                  if (vid) onSelectVideo(vid);
                }}
              >
                <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                <XAxis
                  dataKey="video_id"
                  tickFormatter={(vid) => points.find((p) => p.video_id === vid)?.label ?? ''}
                  tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                  axisLine={{ stroke: 'var(--lg-border)' }}
                  tickLine={false}
                  minTickGap={18}
                />
                <YAxis
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                  tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--lg-border)', strokeDasharray: '3 3' }}
                  content={renderTooltip}
                />
                {throttleCliffKey && (
                  <ReferenceLine
                    x={throttleCliffKey}
                    stroke="#ef4444"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    label={{
                      value: 'Throttle cliff',
                      fill: '#ef4444',
                      fontSize: 10,
                      position: 'insideTopRight',
                    }}
                  />
                )}
                <Line
                  type="linear"
                  dataKey="views"
                  stroke="var(--lg-accent)"
                  strokeWidth={2}
                  isAnimationActive={false}
                  style={{ cursor: 'pointer' }}
                  dot={(dotProps) => {
                    const { cx, cy, payload } = dotProps as {
                      cx?: number;
                      cy?: number;
                      payload?: ChartPoint;
                    };
                    if (cx == null || cy == null || !payload) {
                      return <g key={dotProps.key} />;
                    }
                    const color = getPointColor(payload);
                    const isSignal = payload.isThrottled || payload.isBreakout;
                    return (
                      <circle
                        key={payload.video_id}
                        cx={cx}
                        cy={cy}
                        r={isSignal ? 4.5 : 3.5}
                        fill={color}
                        fillOpacity={isSignal ? 0.95 : 0.9}
                        style={{ cursor: 'pointer' }}
                        onClick={() => onSelectVideo(payload.video_id)}
                      />
                    );
                  }}
                  activeDot={(dotProps: {
                    cx?: number;
                    cy?: number;
                    payload?: ChartPoint;
                  }) => {
                    const { cx, cy, payload } = dotProps;
                    if (cx == null || cy == null || !payload) {
                      return <g />;
                    }
                    return (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={6}
                        fill={getPointColor(payload)}
                        stroke="var(--lg-text-primary)"
                        strokeWidth={1.5}
                        style={{ cursor: 'pointer' }}
                        onClick={() => onSelectVideo(payload.video_id)}
                      />
                    );
                  }}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </SurfacePanel>
  );
};
