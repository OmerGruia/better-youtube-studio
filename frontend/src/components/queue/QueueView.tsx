import React, { useMemo } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { CalendarClock, Settings } from 'lucide-react';
import type { QueueFeedResponse, QueueItem } from '../../api/types';
import {
  formatCompactNumber,
  formatCountdown,
  formatOutlier,
  formatReleaseDateTime,
} from '../../utils/format';

interface QueueViewProps {
  data?: QueueFeedResponse;
  loading: boolean;
  onOpenSettings: () => void;
  onSelectVideo: (videoId: string) => void;
}

type QueueRow = QueueItem & Record<string, unknown>;

function statusDotVariant(status: string): 'success' | 'accent' | 'error' | 'neutral' {
  switch (status) {
    case 'published':
    case 'uploaded':
    case 'live':
      return 'success';
    case 'scheduled':
    case 'upcoming':
      return 'accent';
    case 'failed':
    case 'error':
      return 'error';
    default:
      return 'neutral';
  }
}

export const QueueView: React.FC<QueueViewProps> = ({
  data,
  onOpenSettings,
  onSelectVideo,
}) => {
  const columns = useMemo<TableColumn<QueueRow>[]>(
    () => [
      {
        key: 'title',
        header: 'Title',
        width: proportional(2.2, { minWidth: 220 }),
        renderCell: (item) => (
          <VStack gap={0.5} style={{ minWidth: 0 }}>
            {item.video_id && item.live_views !== null ? (
              <button
                type="button"
                className="bys-table-video-btn"
                onClick={() => onSelectVideo(item.video_id!)}
              >
                <span className="bys-video-title bys-truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>
                  {item.title}
                </span>
              </button>
            ) : (
              <Text size="sm" weight="medium" maxLines={1}>
                {item.title}
              </Text>
            )}
            {item.notes && (
              <Text type="supporting" color="secondary" size="xsm" maxLines={1}>
                {item.notes}
              </Text>
            )}
          </VStack>
        ),
      },
      {
        key: 'channel_name',
        header: 'Channel',
        width: pixel(140),
        renderCell: (item) => (
          <Text size="sm" color="secondary" maxLines={1}>
            {item.channel_name || '—'}
          </Text>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        width: pixel(120),
        renderCell: (item) => (
          <HStack gap={1.5} vAlign="center">
            <StatusDot variant={statusDotVariant(item.status)} label={item.status} />
            <Text size="sm" style={{ textTransform: 'capitalize' }}>
              {item.status}
            </Text>
          </HStack>
        ),
      },
      {
        key: 'scheduled_for',
        header: 'Scheduled',
        width: pixel(156),
        renderCell: (item) =>
          item.scheduled_for ? (
            <VStack gap={0.5}>
              <Text size="sm" weight="semibold" hasTabularNumbers>
                {formatCountdown(item.scheduled_for)}
              </Text>
              <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                {formatReleaseDateTime(item.scheduled_for)}
              </Text>
            </VStack>
          ) : (
            <Text size="sm" color="disabled">
              —
            </Text>
          ),
      },
      {
        key: 'tags',
        header: 'Tags',
        width: pixel(170),
        renderCell: (item) => {
          const entries = Object.entries(item.tags);
          if (entries.length === 0) {
            return (
              <Text type="supporting" color="disabled" size="xsm">
                —
              </Text>
            );
          }
          return (
            <Text type="supporting" color="secondary" size="xsm" maxLines={1}>
              {entries.slice(0, 3).map(([k, v]) => `${k}:${v}`).join(' · ')}
            </Text>
          );
        },
      },
      {
        key: 'live_views',
        header: 'Live Performance',
        align: 'end',
        width: pixel(150),
        renderCell: (item) =>
          item.live_views !== null ? (
            <Text size="sm" hasTabularNumbers>
              {formatCompactNumber(item.live_views)} views
              {item.live_outlier_score !== null && (
                <span className="bys-text-success" style={{ marginLeft: 4 }}>
                  ({formatOutlier(item.live_outlier_score)})
                </span>
              )}
            </Text>
          ) : (
            <Text size="sm" color="disabled">
              —
            </Text>
          ),
      },
    ],
    [onSelectVideo],
  );

  if (!data || data.status === 'unconfigured') {
    return (
      <Card padding={6} maxWidth={720} style={{ margin: '16px auto' }}>
        <EmptyState
          icon={<CalendarClock size={26} />}
          title="External Queue Feed (Optional, Read-Only)"
          description="Point Better YouTube Studio to a local JSON file (e.g. queue/feed.json inside ./data/) or an HTTP JSON endpoint to monitor upcoming scheduled uploads and queue runway alongside live performance."
          actions={
            <Button
              variant="primary"
              size="sm"
              icon={<Settings size={14} />}
              label="Configure Queue Feed in Settings"
              onClick={onOpenSettings}
            />
          }
        />
      </Card>
    );
  }

  const summary = data.summary ?? {};
  const rows = data.items as QueueRow[];

  const kpis = [
    { label: 'Total Items', value: String(summary.total ?? 0) },
    { label: 'Scheduled', value: String(summary.scheduled ?? 0) },
    { label: 'Ready / Queued', value: String(summary.ready ?? 0) },
    { label: 'Published', value: String(summary.published ?? 0) },
    { label: 'Failed', value: String(summary.failed ?? 0) },
    { label: 'Runway', value: `${summary.runway_days ?? 0}d` },
  ];

  return (
    <VStack gap={5}>
      <div className="bys-page-header">
        <VStack gap={0.5}>
          <Heading level={1}>Queue Feed</Heading>
          <HStack gap={1.5} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary" size="xsm">
              Read-only source:
            </Text>
            <Code>{data.source}</Code>
          </HStack>
        </VStack>

        <Button variant="secondary" size="sm" label="Change Source" onClick={onOpenSettings} />
      </div>

      {data.status === 'error' && (
        <Banner status="error" title={data.error || 'Failed to read queue feed.'} />
      )}

      <div className="bys-stat-strip">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="bys-stat-cell">
            <div className="bys-stat-label">{kpi.label}</div>
            <div className="bys-stat-value">{kpi.value}</div>
          </div>
        ))}
      </div>

      <Card padding={0}>
        <Table<QueueRow>
          data={rows}
          columns={columns}
          idKey="id"
          density="balanced"
          dividers="rows"
          hasHover
          emptyState={<EmptyState isCompact title="Queue feed is empty" />}
        />
      </Card>
    </VStack>
  );
};
