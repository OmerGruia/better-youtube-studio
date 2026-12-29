import React, { useMemo } from 'react';
import {
  Banner,
  Button,
  Card,
  Code,
  EmptyState,
  Heading,
  HStack,
  pixel,
  proportional,
  Skeleton,
  StatusDot,
  Table,
  Text,
  VStack,
  type TableColumn,
} from '../../ui';
import { CalendarClock, Settings } from 'lucide-react';
import type { QueueFeedResponse, QueueItem } from '../../api/types';
import { QueueTimeline } from './QueueTimeline';
import {
  formatCompactNumber,
  formatCountdown,
  formatOutlier,
  formatReleaseDateTime,
  toCompactThumbnailUrl,
} from '../../utils/format';
import { getContentTypeLabel, getExternalVideoUrl, getPlatformOpenLabel } from '../../utils/studioLinks';
import { PlatformBadge } from '../common/PlatformBadge';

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
  loading,
  onOpenSettings,
  onSelectVideo,
}) => {
  const columns = useMemo<TableColumn<QueueRow>[]>(
    () => [
      {
        key: 'title',
        header: 'Title',
        width: proportional(2.4, { minWidth: 260 }),
        renderCell: (item) => {
          const thumbSrc = toCompactThumbnailUrl(
            item.thumbnail_url,
            item.video_id,
            item.platform,
          );
          const thumb = thumbSrc ? (
            <img
              src={thumbSrc}
              alt=""
              width={56}
              height={32}
              loading="lazy"
              decoding="async"
              className="bys-thumb"
            />
          ) : null;
          const textBlock = (
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                className="bys-video-title bys-truncate"
                style={{ fontSize: 13.5, fontWeight: 500 }}
              >
                {item.title}
              </div>
              {item.notes && (
                <Text type="supporting" color="secondary" size="xsm" maxLines={1}>
                  {item.notes}
                </Text>
              )}
            </div>
          );

          if (item.video_id && item.live_views !== null) {
            return (
              <button
                type="button"
                className="bys-table-video-btn"
                onClick={() => onSelectVideo(item.video_id!)}
              >
                {thumb}
                {textBlock}
              </button>
            );
          }

          if (item.video_id && item.platform === 'youtube') {
            return (
              <a
                href={`https://studio.youtube.com/video/${item.video_id}/edit`}
                target="_blank"
                rel="noopener noreferrer"
                className="bys-table-video-btn"
                style={{ textDecoration: 'none', color: 'inherit' }}
                title="Open in YouTube Studio"
              >
                {thumb}
                {textBlock}
              </a>
            );
          }

          if (item.video_id && (item.platform === 'tiktok' || item.platform === 'instagram')) {
            return (
              <a
                href={getExternalVideoUrl(item.video_id, item.platform, item.content_type)}
                target="_blank"
                rel="noopener noreferrer"
                className="bys-table-video-btn"
                style={{ textDecoration: 'none', color: 'inherit' }}
                title={`Open on ${getPlatformOpenLabel(item.platform)}`}
              >
                {thumb}
                {textBlock}
              </a>
            );
          }

          return (
            <HStack gap={3} vAlign="center" style={{ minWidth: 0, paddingBlock: 4 }}>
              {thumb}
              {textBlock}
            </HStack>
          );
        },
      },
      {
        key: 'channel_name',
        header: 'Channel',
        width: pixel(140),
        renderCell: (item) => (
          <HStack gap={1.5} vAlign="center" style={{ minWidth: 0 }}>
            {item.platform && item.platform !== 'youtube' && (
              <PlatformBadge platform={item.platform} compact />
            )}
            <Text size="sm" color="secondary" maxLines={1}>
              {item.channel_name || '—'}
            </Text>
          </HStack>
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

  const items = data?.items ?? [];
  const visibleColumns = useMemo(() => {
    const mixedStatus = new Set(items.map((i) => i.status)).size > 1;
    const hasTags = items.some((i) => Object.keys(i.tags ?? {}).length > 0);
    const hasLive = items.some((i) => i.live_views !== null);
    const formatCol: TableColumn<QueueRow> = {
      key: 'content_type',
      header: 'Format',
      width: pixel(100),
      renderCell: (item) => (
        <Text size="sm" color="secondary">
          {getContentTypeLabel(item.content_type, item.platform)}
        </Text>
      ),
    };
    const filtered = columns.filter(
      (c) =>
        (c.key !== 'status' || mixedStatus) &&
        (c.key !== 'tags' || hasTags) &&
        (c.key !== 'live_views' || hasLive),
    );
    const idx = filtered.findIndex((c) => c.key === 'channel_name');
    filtered.splice(idx + 1, 0, formatCol);
    return filtered;
  }, [columns, items]);

  if (loading && !data) {
    return (
      <VStack gap={5}>
        <Skeleton height={44} width={240} />
        <Skeleton height={84} />
        <Skeleton height={320} />
      </VStack>
    );
  }

  if (!data || data.status === 'unconfigured') {
    return (
      <Card padding={6} maxWidth={720} style={{ margin: '16px auto' }}>
        <EmptyState
          icon={<CalendarClock size={26} />}
          title="No queue feed"
          description="Point to a local JSON file or URL in Settings."
          actions={
            <Button
              variant="primary"
              size="sm"
              icon={<Settings size={14} />}
              label="Configure in Settings"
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
          <Heading level={1}>Queue</Heading>
          <Code>{data.source}</Code>
        </VStack>

        <Button variant="secondary" size="sm" label="Source" onClick={onOpenSettings} />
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

      <QueueTimeline items={data.items} />

      <Card padding={0}>
        <Table<QueueRow>
          data={rows}
          columns={visibleColumns}
          idKey="id"
          density="balanced"
          dividers="rows"
          hasHover
          emptyState={<EmptyState isCompact title="Queue is empty" />}
        />
      </Card>
    </VStack>
  );
};
