import React, { useEffect, useMemo, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import {
  Table,
  pixel,
  proportional,
  useTablePagination,
  useTableSortable,
  useTableSortableState,
  type TableColumn,
  type TableSortState,
} from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Search } from 'lucide-react';
import type { ContentFilter, DateRangeFilter, PlatformFilter, VideoRow } from '../../api/types';
import {
  formatCompactNumber,
  formatDuration,
  formatOutlier,
  formatPercent,
  formatShortDate,
  formatShortTime,
  formatSignedCompact,
} from '../../utils/format';
import { InlineSparkline } from './InlineSparkline';

interface VideosTableViewProps {
  videos: VideoRow[];
  loading: boolean;
  channelId: string;
  platform: PlatformFilter;
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  minViewsForRates?: number;
  onSelectVideo: (videoId: string) => void;
}

type VideoTableRow = VideoRow & Record<string, unknown>;

function numCompare(a: number | null | undefined, b: number | null | undefined): number {
  const va = a ?? -Infinity;
  const vb = b ?? -Infinity;
  return va - vb;
}

export const VideosTableView: React.FC<VideosTableViewProps> = ({
  videos,
  loading,
  channelId,
  platform,
  contentType,
  dateRange,
  minViewsForRates = 100,
  onSelectVideo,
}) => {
  const [searchText, setSearchText] = useState('');
  const [badgeFilter, setBadgeFilter] = useState<'all' | 'breakout' | 'flatlined'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sortState, setSortState] = useState<TableSortState<string>>([
    { sortKey: 'views', direction: 'descending' },
  ]);

  const filteredVideos = useMemo<VideoTableRow[]>(() => {
    const q = searchText.trim().toLowerCase();
    return videos.filter((v) => {
      if (badgeFilter !== 'all' && v.status_badge !== badgeFilter) return false;
      if (!q) return true;
      const tagStr = Object.entries(v.tags)
        .map(([k, val]) => `${k}:${val}`)
        .join(' ')
        .toLowerCase();
      return (
        v.title.toLowerCase().includes(q) ||
        v.video_id.toLowerCase().includes(q) ||
        v.channel_name.toLowerCase().includes(q) ||
        tagStr.includes(q)
      );
    }) as VideoTableRow[];
  }, [videos, searchText, badgeFilter]);

  const { sortedData, sortConfig } = useTableSortableState<VideoTableRow>({
    data: filteredVideos,
    sort: sortState,
    onSortChange: (nextSort) => {
      setSortState(nextSort);
      setPage(1);
    },
    comparators: {
      title: (a, b) => a.title.localeCompare(b.title),
      published_at: (a, b) =>
        (a.published_at ? new Date(a.published_at).getTime() : 0) -
        (b.published_at ? new Date(b.published_at).getTime() : 0),
      views: (a, b) => a.views - b.views,
      outlier_score: (a, b) => numCompare(a.outlier_score, b.outlier_score),
      viewed_pct: (a, b) => numCompare(a.viewed_pct, b.viewed_pct),
      avg_pct_viewed: (a, b) => numCompare(a.avg_pct_viewed, b.avg_pct_viewed),
      loop_pct: (a, b) => numCompare(a.loop_pct, b.loop_pct),
      likes_per_view_pct: (a, b) => numCompare(a.likes_per_view_pct, b.likes_per_view_pct),
      impressions: (a, b) => numCompare(a.impressions, b.impressions),
      ctr_pct: (a, b) => numCompare(a.ctr_pct, b.ctr_pct),
      avd_seconds: (a, b) => numCompare(a.avd_seconds, b.avd_seconds),
      comments: (a, b) => a.comments - b.comments,
      subs_gained: (a, b) => a.subs_gained - b.subs_gained,
    },
  });

  useEffect(() => {
    setPage(1);
  }, [channelId, platform, contentType, dateRange]);

  const safePage = Math.min(page, Math.max(1, Math.ceil(sortedData.length / pageSize)));
  const pageRows = useMemo(
    () => sortedData.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedData, safePage, pageSize],
  );

  const sortPlugin = useTableSortable<VideoTableRow>(sortConfig);
  const paginationPlugin = useTablePagination<VideoTableRow>({
    page: safePage,
    onPageChange: setPage,
    totalItems: sortedData.length,
    pageSize,
    onPageSizeChange: (nextSize) => {
      setPageSize(nextSize);
      setPage(1);
    },
    pageSizeOptions: [25, 50, 100],
  });

  const columns = useMemo<TableColumn<VideoTableRow>[]>(() => {
    const isLowSample = (views: number) => minViewsForRates > 0 && views < minViewsForRates;
    const lowSampleTitle = (views: number) =>
      isLowSample(views)
        ? `Low sample (${views} views < ${minViewsForRates}) — excluded from channel averages`
        : undefined;

    const baseStart: TableColumn<VideoTableRow>[] = [
      {
        key: 'title',
        header: 'Video',
        sortable: true,
        width: proportional(2.4, { minWidth: 260 }),
        renderCell: (row) => {
          const thumbSrc =
            row.thumbnail_url ||
            ((row.platform ?? 'youtube') === 'youtube'
              ? `https://i.ytimg.com/vi/${row.video_id}/hqdefault.jpg`
              : '');
          return (
            <button
              type="button"
              className="bys-table-video-btn"
              onClick={() => onSelectVideo(row.video_id)}
            >
              {thumbSrc ? (
                <img src={thumbSrc} alt="" loading="lazy" className="bys-thumb" />
              ) : (
                <div className="bys-thumb" aria-hidden="true" />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="bys-video-title bys-truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>
                  {row.title}
                </div>
                <Text type="supporting" color="secondary" size="xsm">
                  {row.channel_name} · {row.content_type === 'short' ? 'Short' : 'Long'}
                </Text>
              </div>
            </button>
          );
        },
      },
      {
        key: 'published_at',
        header: 'Published',
        sortable: true,
        width: pixel(168),
        renderCell: (row) => {
          const time = formatShortTime(row.published_at);
          return (
            <span
              className="tabular-nums"
              title={row.published_at ? new Date(row.published_at).toLocaleString() : undefined}
              style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}
            >
              <span className="bys-text-secondary">{formatShortDate(row.published_at)}</span>
              {time && (
                <span className="bys-text-disabled" style={{ marginLeft: 6 }}>
                  {time}
                </span>
              )}
            </span>
          );
        },
      },
      {
        key: 'views',
        header: 'Views',
        sortable: true,
        align: 'end',
        width: pixel(96),
        renderCell: (row) => (
          <Text size="sm" weight="semibold" hasTabularNumbers>
            {formatCompactNumber(row.views)}
          </Text>
        ),
      },
      {
        key: 'sparkline_24h',
        header: '24h Velocity',
        width: pixel(104),
        renderCell: (row) => (
          <InlineSparkline points={row.sparkline_24h} status={row.status_badge} width={76} height={24} />
        ),
      },
      {
        key: 'outlier_score',
        header: 'Outlier',
        sortable: true,
        align: 'end',
        width: pixel(124),
        renderCell: (row) => {
          if (row.status_badge === 'breakout') {
            return (
              <HStack gap={1.5} vAlign="center" hAlign="end">
                <StatusDot variant="success" label="Breakout" />
                <Text size="sm" weight="semibold" hasTabularNumbers className="bys-text-success">
                  {formatOutlier(row.outlier_score)}
                </Text>
              </HStack>
            );
          }
          if (row.status_badge === 'flatlined') {
            return (
              <HStack gap={1.5} vAlign="center" hAlign="end">
                <StatusDot variant="error" label="Flatlined" />
                <Text size="sm" weight="semibold" hasTabularNumbers className="bys-text-error">
                  {formatOutlier(row.outlier_score)}
                </Text>
              </HStack>
            );
          }
          return (
            <Text size="sm" color="secondary" hasTabularNumbers>
              {formatOutlier(row.outlier_score)}
            </Text>
          );
        },
      },
    ];

    const shortsCols: TableColumn<VideoTableRow>[] = [
      {
        key: 'viewed_pct',
        header: 'VVSA',
        sortable: true,
        align: 'end',
        width: pixel(86),
        renderCell: (row) => {
          const low = isLowSample(row.views);
          return (
            <span
              className={`tabular-nums ${
                low
                  ? 'bys-text-disabled'
                  : row.viewed_pct !== null && row.viewed_pct >= 75
                    ? 'bys-text-success'
                    : ''
              }`}
              title={lowSampleTitle(row.views)}
              style={{ fontSize: 13 }}
            >
              {formatPercent(row.viewed_pct)}
            </span>
          );
        },
      },
      {
        key: 'avg_pct_viewed',
        header: 'Retention',
        sortable: true,
        align: 'end',
        width: pixel(96),
        renderCell: (row) => (
          <span
            className={`tabular-nums ${isLowSample(row.views) ? 'bys-text-disabled' : ''}`}
            title={lowSampleTitle(row.views)}
            style={{ fontSize: 13 }}
          >
            {formatPercent(row.avg_pct_viewed)}
          </span>
        ),
      },
      {
        key: 'loop_pct',
        header: 'Loop %',
        sortable: true,
        align: 'end',
        width: pixel(84),
        renderCell: (row) => (
          <span
            className={`tabular-nums ${isLowSample(row.views) ? 'bys-text-disabled' : 'bys-text-secondary'}`}
            title={lowSampleTitle(row.views)}
            style={{ fontSize: 13 }}
          >
            {formatPercent(row.loop_pct)}
          </span>
        ),
      },
      {
        key: 'likes_per_view_pct',
        header: 'Likes/View',
        sortable: true,
        align: 'end',
        width: pixel(96),
        renderCell: (row) => (
          <span
            className={`tabular-nums ${isLowSample(row.views) ? 'bys-text-disabled' : 'bys-text-secondary'}`}
            title={lowSampleTitle(row.views)}
            style={{ fontSize: 13 }}
          >
            {formatPercent(row.likes_per_view_pct)}
          </span>
        ),
      },
    ];

    const longFormCols: TableColumn<VideoTableRow>[] = [
      {
        key: 'impressions',
        header: 'Impressions',
        sortable: true,
        align: 'end',
        width: pixel(104),
        renderCell: (row) => (
          <Text size="sm" hasTabularNumbers>
            {formatCompactNumber(row.impressions)}
          </Text>
        ),
      },
      {
        key: 'ctr_pct',
        header: 'CTR',
        sortable: true,
        align: 'end',
        width: pixel(80),
        renderCell: (row) => (
          <span
            className={`tabular-nums ${isLowSample(row.views) ? 'bys-text-disabled' : ''}`}
            title={lowSampleTitle(row.views)}
            style={{ fontSize: 13 }}
          >
            {formatPercent(row.ctr_pct)}
          </span>
        ),
      },
      {
        key: 'avd_seconds',
        header: 'AVD',
        sortable: true,
        align: 'end',
        width: pixel(80),
        renderCell: (row) => (
          <span
            className={`tabular-nums ${isLowSample(row.views) ? 'bys-text-disabled' : ''}`}
            title={lowSampleTitle(row.views)}
            style={{ fontSize: 13 }}
          >
            {formatDuration(row.avd_seconds)}
          </span>
        ),
      },
      {
        key: 'avg_pct_viewed',
        header: 'Retention',
        sortable: true,
        align: 'end',
        width: pixel(94),
        renderCell: (row) => (
          <span
            className={`tabular-nums ${isLowSample(row.views) ? 'bys-text-disabled' : ''}`}
            title={lowSampleTitle(row.views)}
            style={{ fontSize: 13 }}
          >
            {formatPercent(row.avg_pct_viewed)}
          </span>
        ),
      },
    ];

    const tailCols: TableColumn<VideoTableRow>[] = [
      {
        key: 'comments',
        header: 'Comments',
        sortable: true,
        align: 'end',
        width: pixel(92),
        renderCell: (row) => (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {formatCompactNumber(row.comments)}
          </Text>
        ),
      },
      {
        key: 'subs_gained',
        header: 'Subs',
        sortable: true,
        align: 'end',
        width: pixel(76),
        renderCell: (row) => (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {row.subs_gained ? formatSignedCompact(row.subs_gained) : '0'}
          </Text>
        ),
      },
      {
        key: 'tags',
        header: 'Tags',
        width: pixel(160),
        renderCell: (row) => {
          const entries = Object.entries(row.tags);
          if (entries.length === 0) {
            return (
              <Text type="supporting" color="disabled" size="xsm">
                —
              </Text>
            );
          }
          return (
            <Text type="supporting" color="secondary" size="xsm" maxLines={1}>
              {entries.map(([k, v]) => `${k}:${v}`).join(' · ')}
            </Text>
          );
        },
      },
    ];

    if (contentType === 'short') {
      return [...baseStart, ...shortsCols, ...tailCols];
    }
    if (contentType === 'long_form') {
      return [...baseStart, ...longFormCols, ...tailCols];
    }
    return [
      ...baseStart,
      shortsCols[0],
      longFormCols[1],
      shortsCols[1],
      longFormCols[2],
      ...tailCols,
    ];
  }, [contentType, minViewsForRates, onSelectVideo]);

  useEffect(() => {
    const activeKey = sortState[0]?.sortKey;
    if (activeKey && !columns.some((c) => c.key === activeKey)) {
      setSortState([{ sortKey: 'views', direction: 'descending' }]);
    }
  }, [columns, sortState]);

  const breakoutCount = videos.filter((v) => v.status_badge === 'breakout').length;
  const flatlinedCount = videos.filter((v) => v.status_badge === 'flatlined').length;

  return (
    <VStack gap={5}>
      <div className="bys-page-header">
        <VStack gap={0.5}>
          <Heading level={1}>Videos &amp; Shorts</Heading>
          <Text type="supporting" color="secondary" hasTabularNumbers>
            {filteredVideos.length} of {videos.length} uploads · click any title to inspect velocity, tags, and comments
          </Text>
        </VStack>
      </div>

      <div className="bys-toolbar">
        <div style={{ flex: '1 1 240px', maxWidth: 360 }}>
          <TextInput
            label="Search videos"
            isLabelHidden
            size="sm"
            width="100%"
            hasClear
            startIcon={<Search size={14} strokeWidth={1.75} />}
            placeholder="Search title, ID, channel, or tag (e.g. framing:tight)…"
            value={searchText}
            onChange={(val) => {
              setSearchText(val);
              setPage(1);
            }}
          />
        </div>

        <SegmentedControl
          label="Filter by performance status"
          size="sm"
          value={badgeFilter}
          onChange={(val) => {
            setBadgeFilter(val as 'all' | 'breakout' | 'flatlined');
            setPage(1);
          }}
        >
          <SegmentedControlItem value="all" label={`All (${videos.length})`} />
          <SegmentedControlItem value="breakout" label={`Breakout (${breakoutCount})`} />
          <SegmentedControlItem value="flatlined" label={`Flatlined (${flatlinedCount})`} />
        </SegmentedControl>
      </div>

      {loading && videos.length === 0 ? (
        <VStack gap={2}>
          <Skeleton height={44} />
          <Skeleton height={420} />
        </VStack>
      ) : (
        <Card padding={0}>
          <Table<VideoTableRow>
            data={pageRows}
            columns={columns}
            idKey="video_id"
            density="balanced"
            dividers="rows"
            hasHover
            rowCount={sortedData.length}
            rowIndexStart={(safePage - 1) * pageSize + 1}
            plugins={{ sort: sortPlugin, pagination: paginationPlugin }}
            emptyState={
              <EmptyState
                isCompact
                title="No videos match your filters"
                description="Try clearing your search query or switching the status filter."
              />
            }
          />
        </Card>
      )}
    </VStack>
  );
};
