import React, { useMemo, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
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
import type { VideoRow } from '../../api/types';
import { CHART_TOKENS, RECHARTS_TOOLTIP_STYLE } from '../../theme';
import { formatCompactNumber, formatOutlier } from '../../utils/format';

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
              Chronological views per upload · click any bar to inspect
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

            <SegmentedControl
              label="Number of recent uploads"
              size="sm"
              value={String(limit)}
              onChange={(val) => setLimit(Number(val))}
            >
              <SegmentedControlItem value="16" label="16" />
              <SegmentedControlItem value="20" label="20" />
              <SegmentedControlItem value="30" label="30" />
            </SegmentedControl>
          </HStack>
        </HStack>

        {points.length === 0 ? (
          <EmptyState
            isCompact
            title="No published uploads in this window"
            description="Adjust your channel or date range filter to see chronological upload views."
          />
        ) : (
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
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
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const p = payload[0].payload as ChartPoint;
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
                  }}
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
                  style={{ cursor: 'pointer' }}
                >
                  {points.map((entry) => (
                    <Cell
                      key={entry.video_id}
                      fill={
                        entry.isThrottled
                          ? CHART_TOKENS.error
                          : entry.isBreakout
                            ? CHART_TOKENS.success
                            : CHART_TOKENS.mutedBar
                      }
                      fillOpacity={entry.isThrottled || entry.isBreakout ? 0.9 : 0.85}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </VStack>
    </Card>
  );
};
