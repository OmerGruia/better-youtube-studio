import React, { useCallback, useMemo, useState } from 'react';
import {
  Card,
  EmptyState,
  Heading,
  HStack,
  SegmentedControl,
  SegmentedControlItem,
  Skeleton,
  StatusDot,
  Text,
  VStack,
} from '../../ui';
import type { VideoRow } from '../../api/types';
import { CHART_TOKENS } from '../../theme';
import { formatCompactNumber, formatOutlier } from '../../utils/format';
import { StudioBarChart, type ReferenceLineSpec } from '../charts/CanvasCharts';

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

export const UploadPulseWidget: React.FC<UploadPulseWidgetProps> = React.memo(({
  videos,
  loading = false,
  onSelectVideo,
}) => {
  const [limit, setLimit] = useState<number>(30);

  const { points, labelByVideoId, throttleCliffKey, throttledCount, normalAvg } = useMemo(() => {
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

    const labelsMap = new Map<string, string>();
    for (const pt of built) {
      labelsMap.set(pt.video_id, pt.label);
    }

    return {
      points: built,
      labelByVideoId: labelsMap,
      throttleCliffKey: cliffKey,
      throttledCount: tailThrottled,
      normalAvg: avgNormal,
    };
  }, [videos, limit]);

  const renderTooltip = useCallback(
    (p: ChartPoint) => (
      <div style={{ maxWidth: 260 }}>
        <div style={{ fontWeight: 500, marginBottom: 2 }}>{p.title}</div>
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
            style={{ fontWeight: 500 }}
          >
            {p.views.toLocaleString()} ({formatOutlier(p.outlier_score)})
          </span>
        </div>
      </div>
    ),
    [],
  );

  const referenceLines = useMemo<ReferenceLineSpec[]>(() => {
    const refs: ReferenceLineSpec[] = [];
    if (throttleCliffKey) {
      refs.push({
        axis: 'x',
        value: throttleCliffKey,
        stroke: CHART_TOKENS.error,
        strokeWidth: 1.5,
        dash: [4, 3],
        label: 'Throttle cliff',
        labelColor: CHART_TOKENS.errorText,
        labelPosition: 'topRight',
      });
    }
    if (normalAvg > 0) {
      refs.push({
        axis: 'y',
        value: normalAvg,
        stroke: CHART_TOKENS.baselineStroke,
        dash: [4, 3],
        label: `${formatCompactNumber(normalAvg)} avg`,
        labelColor: CHART_TOKENS.warningText,
        labelPosition: 'bottomLeft',
      });
    }
    return refs;
  }, [throttleCliffKey, normalAvg]);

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
              <SegmentedControlItem value="10" label="10" />
              <SegmentedControlItem value="30" label="30" />
              <SegmentedControlItem value="50" label="50" />
            </SegmentedControl>
          </HStack>
        </HStack>

        {points.length === 0 ? (
          <EmptyState
            isCompact
            title="No uploads"
          />
        ) : (
          <StudioBarChart<ChartPoint>
            data={points}
            height={240}
            xKey="video_id"
            barCategoryGap={0.22}
            xTickFormatter={(vid) => labelByVideoId.get(String(vid)) ?? ''}
            yTickFormatter={(v) => formatCompactNumber(v)}
            series={[
              {
                dataKey: 'views',
                radius: 3,
                getBarColor: getPointColor,
                getBarOpacity: (entry) => (entry.isThrottled || entry.isBreakout ? 0.95 : 1),
              },
            ]}
            referenceLines={referenceLines}
            onBarClick={(p) => onSelectVideo(p.video_id)}
            renderTooltip={renderTooltip}
            ariaLabel="Upload Pulse views per upload"
          />
        )}
      </VStack>
    </Card>
  );
});
