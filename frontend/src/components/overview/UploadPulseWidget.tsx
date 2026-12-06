import React, { useCallback, useMemo, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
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
import type { VideoRow } from '../../api/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { CHART_TOKENS, RECHARTS_TOOLTIP_STYLE } from '../../theme';
import { formatCompactNumber, formatOutlier } from '../../utils/format';

type ChartView = 'bar' | 'line';

const VIEW_STORAGE_KEY = 'bys_upload_pulse_view';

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
  if (point.isThrottled) return CHART_TOKENS.error;
  if (point.isBreakout) return CHART_TOKENS.success;
  return CHART_TOKENS.mutedBar;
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
        <div
          style={{
            ...RECHARTS_TOOLTIP_STYLE,
            padding: '10px 12px',
            maxWidth: 260,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 2 }}>{p.title}</div>
          <div
            style={{
              color: 'var(--color-text-secondary)',
              fontSize: 11,
              marginBottom: 8,
            }}
          >
            {formatFullTimestamp(p.published_at)}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
            <span style={{ color: 'var(--color-text-secondary)' }}>Views</span>
            <span
              className={`tabular-nums ${p.isThrottled ? 'bys-text-error' : ''}`}
              style={{ fontWeight: 600 }}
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
    return (
      <Card padding={5}>
        <VStack gap={3}>
          <Skeleton width={220} height={20} />
          <Skeleton height={220} />
        </VStack>
      </Card>
    );
  }

  return (
    <Card padding={5}>
      <VStack gap={4}>
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <VStack gap={0.5}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Heading level={3} weight="semibold">
                Upload Pulse
              </Heading>
              {throttleCliffKey && (
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="error" label="Throttle cliff detected" />
                  <Text size="xsm" weight="medium" className="bys-text-error">
                    Throttle cliff ({throttledCount})
                  </Text>
                </HStack>
              )}
            </HStack>
            <Text type="supporting" color="secondary" size="xsm">
              Chronological views per upload · click any {chartView === 'bar' ? 'bar' : 'point'} to
              inspect
            </Text>
          </VStack>

          <HStack gap={4} vAlign="center" wrap="wrap">
            <HStack gap={3} vAlign="center">
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="neutral" label="Normal" />
                <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                  Normal ({formatCompactNumber(normalAvg)} avg)
                </Text>
              </HStack>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="success" label="Breakout" />
                <Text type="supporting" color="secondary" size="xsm">
                  Breakout
                </Text>
              </HStack>
              <HStack gap={1.5} vAlign="center">
                <StatusDot variant="error" label="Flatlined" />
                <Text type="supporting" color="secondary" size="xsm">
                  Flatlined
                </Text>
              </HStack>
            </HStack>

            <HStack gap={2} vAlign="center">
              <SegmentedControl
                label="Chart type"
                size="sm"
                value={chartView}
                onChange={(val) => handleChangeView(val as ChartView)}
              >
                <SegmentedControlItem
                  value="bar"
                  label="Bar"
                  isLabelHidden
                  icon={<BarChart2 size={14} strokeWidth={1.75} />}
                />
                <SegmentedControlItem
                  value="line"
                  label="Line"
                  isLabelHidden
                  icon={<TrendingUp size={14} strokeWidth={1.75} />}
                />
              </SegmentedControl>

              <SegmentedControl
                label="Number of recent uploads"
                size="sm"
                value={String(limit)}
                onChange={(val) => setLimit(Number(val))}
              >
                <SegmentedControlItem value="10" label="10" />
                <SegmentedControlItem value="30" label="30" />
                <SegmentedControlItem value="50" label="50" />
              </SegmentedControl>
            </HStack>
          </HStack>
        </HStack>

        {points.length === 0 ? (
          <EmptyState
            isCompact
            title="No uploads"
          />
        ) : (
          <div style={{ width: '100%', height: 240 }}>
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
                    tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                    axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCompactNumber(Number(v))}
                    tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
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
                      stroke={CHART_TOKENS.error}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      label={{
                        value: 'Throttle cliff',
                        fill: CHART_TOKENS.errorText,
                        fontSize: 10,
                        position: 'insideTopRight',
                      }}
                    />
                  )}
                  <Bar
                    dataKey="views"
                    radius={[3, 3, 0, 0]}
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
                        fillOpacity={entry.isThrottled || entry.isBreakout ? 0.9 : 0.85}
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
                    tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                    axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                    tickLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCompactNumber(Number(v))}
                    tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                  />
                  <Tooltip
                    cursor={{ stroke: CHART_TOKENS.axisStroke, strokeDasharray: '3 3' }}
                    content={renderTooltip}
                  />
                  {throttleCliffKey && (
                    <ReferenceLine
                      x={throttleCliffKey}
                      stroke={CHART_TOKENS.error}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      label={{
                        value: 'Throttle cliff',
                        fill: CHART_TOKENS.errorText,
                        fontSize: 10,
                        position: 'insideTopRight',
                      }}
                    />
                  )}
                  <Line
                    type="linear"
                    dataKey="views"
                    stroke={CHART_TOKENS.primaryStroke}
                    strokeWidth={1.75}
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
                          stroke={CHART_TOKENS.primaryStroke}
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
      </VStack>
    </Card>
  );
};
