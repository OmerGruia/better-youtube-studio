import React, { useEffect, useMemo, useState } from 'react';
import {
  Card,
  EmptyState,
  Heading,
  HStack,
  pixel,
  proportional,
  Skeleton,
  StatusDot,
  Table,
  Text,
  useTablePagination,
  useTableSortable,
  useTableSortableState,
  VStack,
  type TableColumn,
  type TableSortState,
} from '../../ui';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react';
import { ExpandableSearch } from '../common/ExpandableSearch';
import { LiveDeltaChip, LiveFlash, LiveSweep, useLiveMetricTick } from '../common/LiveMetric';
import { RollingNumber } from '../common/RollingNumber';
import type { ContentFilter, DateRangeFilter, PlatformFilter, VideoRow } from '../../api/types';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { scrollToTop } from '../../utils/scroll';
import {
  formatCompactNumber,
  formatDuration,
  formatOutlier,
  formatPercent,
  formatShortDate,
  formatShortTime,
  formatSignedCompact,
  toCompactThumbnailUrl,
} from '../../utils/format';
import { InlineSparkline } from './InlineSparkline';
import { PlatformBadge } from '../common/PlatformBadge';
import { getContentTypeLabel } from '../../utils/studioLinks';

interface VideosTableViewProps {
  videos: VideoRow[];
  loading: boolean;
  channelId: string;
  platform: PlatformFilter;
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  minViewsForRates?: number;
  externalSearch?: string;
  onChangeExternalSearch?: (value: string) => void;
  onSelectVideo: (videoId: string) => void;
  onPrefetchVideo?: (videoId: string) => void;
}

type VideoTableRow = VideoRow & Record<string, unknown>;

const LiveVideoViewsCell: React.FC<{ videoId: string; views: number }> = React.memo(
  ({ videoId, views }) => {
    const tick = useLiveMetricTick({ kind: 'video', videoId, field: 'views' }, views);
    return (
      <span className="bys-live-cell">
        <LiveDeltaChip delta={tick.delta} deltaKey={tick.deltaKey} />
        <Text size="sm" weight="semibold" hasTabularNumbers>
          <RollingNumber value={formatCompactNumber(views)} numericValue={views} />
        </Text>
        <LiveSweep sweepKey={tick.sweepKey} />
      </span>
    );
  },
);
LiveVideoViewsCell.displayName = 'LiveVideoViewsCell';

const LiveVideoCommentsCell: React.FC<{ videoId: string; comments: number }> = React.memo(
  ({ videoId, comments }) => {
    const tick = useLiveMetricTick({ kind: 'video', videoId, field: 'comments' }, comments);
    return (
      <span className="bys-live-cell">
        <LiveDeltaChip delta={tick.delta} deltaKey={tick.deltaKey} />
        <Text size="sm" color="secondary" hasTabularNumbers>
          <LiveFlash flashKey={tick.flashKey}>{formatCompactNumber(comments)}</LiveFlash>
        </Text>
        <LiveSweep sweepKey={tick.sweepKey} />
      </span>
    );
  },
);
LiveVideoCommentsCell.displayName = 'LiveVideoCommentsCell';

const LiveMobileViewsMetric: React.FC<{ videoId: string; views: number }> = React.memo(
  ({ videoId, views }) => {
    const tick = useLiveMetricTick({ kind: 'video', videoId, field: 'views' }, views);
    return (
      <div className="bys-video-card-metric bys-live-container">
        <span className="bys-video-card-metric-label">Views</span>
        <span
          className="bys-video-card-metric-val"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}
        >
          <RollingNumber value={formatCompactNumber(views)} numericValue={views} />
          <LiveDeltaChip delta={tick.delta} deltaKey={tick.deltaKey} />
        </span>
        <LiveSweep sweepKey={tick.sweepKey} />
      </div>
    );
  },
);
LiveMobileViewsMetric.displayName = 'LiveMobileViewsMetric';

function numCompare(a: number | null | undefined, b: number | null | undefined): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  return a - b;
}

export const VideosTableView: React.FC<VideosTableViewProps> = ({
  videos,
  loading,
  channelId,
  platform,
  contentType,
  dateRange,
  minViewsForRates = 100,
  externalSearch,
  onChangeExternalSearch,
  onSelectVideo,
  onPrefetchVideo,
}) => {
  const isMobile = useIsMobile();
  const prefersReducedMotion = usePrefersReducedMotion();
  const shouldFade = useLoadedFade(loading && videos.length === 0);
  const [searchText, setSearchText] = useState('');
  const effectiveSearch = externalSearch !== undefined ? externalSearch : searchText;
  const handleSearchChange = (val: string) => {
    if (onChangeExternalSearch) {
      onChangeExternalSearch(val);
    } else {
      setSearchText(val);
    }
    setPage(1);
  };
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sortState, setSortState] = useState<TableSortState<string>>([
    { sortKey: 'published_at', direction: 'descending' },
  ]);

  const filteredVideos = useMemo<VideoTableRow[]>(() => {
    const q = effectiveSearch.trim().toLowerCase();
    return videos.filter((v) => {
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
  }, [videos, effectiveSearch]);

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
      performance_score: (a, b) => {
        const sa = a.performance_score?.score;
        const sb = b.performance_score?.score;
        const isAsc =
          sortState[0]?.sortKey === 'performance_score' &&
          sortState[0]?.direction === 'ascending';
        if (sa == null && sb == null) return 0;
        if (sa == null) return isAsc ? 1 : -1;
        if (sb == null) return isAsc ? -1 : 1;
        return sa - sb;
      },
      outlier_score: (a, b) => numCompare(a.outlier_score, b.outlier_score),
      viewed_pct: (a, b) => numCompare(a.viewed_pct, b.viewed_pct),
      avg_pct_viewed: (a, b) => numCompare(a.avg_pct_viewed, b.avg_pct_viewed),
      loop_pct: (a, b) => numCompare(a.loop_pct, b.loop_pct),
      likes_per_view_pct: (a, b) => numCompare(a.likes_per_view_pct, b.likes_per_view_pct),
      likes: (a, b) => a.likes - b.likes,
      shares: (a, b) => a.shares - b.shares,
      saves: (a, b) => numCompare(a.saves, b.saves),
      impressions: (a, b) => numCompare(a.impressions, b.impressions),
      ctr_pct: (a, b) => numCompare(a.ctr_pct, b.ctr_pct),
      avd_seconds: (a, b) => numCompare(a.avd_seconds, b.avd_seconds),
      comments: (a, b) => a.comments - b.comments,
      subs_gained: (a, b) => a.subs_gained - b.subs_gained,
    },
  });

  useEffect(() => {
    setPage(1);
  }, [channelId, platform, contentType, dateRange, effectiveSearch]);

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
          const thumbSrc = toCompactThumbnailUrl(row.thumbnail_url, row.video_id, row.platform);
          return (
            <button
              type="button"
              className="bys-table-video-btn"
              onClick={() => onSelectVideo(row.video_id)}
              onMouseEnter={() => onPrefetchVideo?.(row.video_id)}
              onFocus={() => onPrefetchVideo?.(row.video_id)}
            >
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt=""
                  width={56}
                  height={32}
                  loading="lazy"
                  decoding="async"
                  className="bys-thumb"
                />
              ) : (
                <div className="bys-thumb" aria-hidden="true" />
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="bys-video-title bys-truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>
                  {row.title}
                </div>
                <HStack gap={1.5} vAlign="center">
                  {(platform === 'all' || row.platform !== 'youtube') && (
                    <PlatformBadge platform={row.platform} compact />
                  )}
                  <Text type="supporting" color="secondary" size="xsm">
                    {row.channel_name} · {getContentTypeLabel(row.content_type, row.platform)}
                  </Text>
                </HStack>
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
        renderCell: (row) => <LiveVideoViewsCell videoId={row.video_id} views={row.views} />,
      },
      {
        key: 'performance_score',
        header: 'Score',
        sortable: true,
        align: 'end',
        width: pixel(96),
        renderCell: (row) => {
          const ps = row.performance_score;
          if (!ps) {
            return (
              <Text size="sm" color="secondary" hasTabularNumbers>
                —
              </Text>
            );
          }
          if (ps.status === 'scored' && ps.score !== null) {
            const cls =
              ps.score >= 7.5
                ? 'bys-text-success'
                : ps.score >= 5.5
                  ? 'bys-text-info'
                  : ps.score >= 3.8
                    ? 'bys-text-warning'
                    : 'bys-text-error';
            return (
              <span title={`${ps.verdict}: ${ps.diagnostic}`}>
                <Text
                  size="sm"
                  weight="semibold"
                  hasTabularNumbers
                  className={`mono ${cls}`}
                >
                  {ps.score.toFixed(1)}
                </Text>
              </span>
            );
          }
          return (
            <span title={ps.diagnostic} style={{ whiteSpace: 'nowrap' }}>
              <Text size="xsm" color="secondary">
                {ps.verdict}
              </Text>
            </span>
          );
        },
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
        renderCell: (row) => <LiveVideoCommentsCell videoId={row.video_id} comments={row.comments} />,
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

    const socialCols: TableColumn<VideoTableRow>[] = [
      {
        key: 'likes',
        header: 'Likes',
        sortable: true,
        align: 'end',
        width: pixel(86),
        renderCell: (row) => (
          <Text size="sm" hasTabularNumbers>
            {formatCompactNumber(row.likes)}
          </Text>
        ),
      },
      {
        key: 'shares',
        header: 'Shares',
        sortable: true,
        align: 'end',
        width: pixel(84),
        renderCell: (row) => (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {formatCompactNumber(row.shares)}
          </Text>
        ),
      },
      {
        key: 'saves',
        header: 'Saves',
        sortable: true,
        align: 'end',
        width: pixel(84),
        renderCell: (row) => (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {formatCompactNumber(row.saves ?? 0)}
          </Text>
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

    const socialTailCols: TableColumn<VideoTableRow>[] = [
      tailCols[0],
      tailCols[2],
    ];

    if (platform === 'tiktok' || platform === 'instagram') {
      return [...baseStart, ...socialCols, ...socialTailCols];
    }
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
  }, [platform, contentType, minViewsForRates, onSelectVideo]);

  useEffect(() => {
    const activeKey = sortState[0]?.sortKey;
    if (activeKey && !columns.some((c) => c.key === activeKey)) {
      setSortState([{ sortKey: 'published_at', direction: 'descending' }]);
    }
  }, [columns, sortState]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const activeSortKey = sortState[0]?.sortKey ?? 'published_at';
  const activeSortDir = sortState[0]?.direction ?? 'descending';

  const handleToggleMobileSort = (key: string) => {
    setPage(1);
    if (activeSortKey === key) {
      setSortState([
        { sortKey: key, direction: activeSortDir === 'descending' ? 'ascending' : 'descending' },
      ]);
    } else {
      setSortState([{ sortKey: key, direction: 'descending' }]);
    }
  };

  if (isMobile) {
    const isSocialPlat = platform === 'tiktok' || platform === 'instagram';
    const mobileSortOptions: Array<{ key: string; label: string }> = isSocialPlat
      ? [
          { key: 'published_at', label: 'Newest' },
          { key: 'views', label: 'Views' },
          { key: 'likes', label: 'Likes' },
          { key: 'shares', label: 'Shares' },
          { key: 'saves', label: 'Saves' },
          { key: 'avg_pct_viewed', label: 'Retention' },
        ]
      : [
          { key: 'published_at', label: 'Newest' },
          { key: 'performance_score', label: 'Score' },
          { key: 'views', label: 'Views' },
          { key: 'outlier_score', label: 'Outlier' },
          contentType === 'long_form'
            ? { key: 'ctr_pct', label: 'CTR' }
            : { key: 'viewed_pct', label: 'VVSA' },
          { key: 'avg_pct_viewed', label: 'Retention' },
        ];

    return (
      <VStack gap={4}>
        <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
          {filteredVideos.length} / {videos.length}
        </Text>

        {externalSearch === undefined && (
          <ExpandableSearch
            label="Search videos"
            value={effectiveSearch}
            maxWidth="100%"
            onChange={handleSearchChange}
          />
        )}

        {/* Horizontally scrollable sort chips */}
        <div className="bys-mobile-chips-scroll" role="toolbar" aria-label="Sort videos">

          {mobileSortOptions.map((opt) => {
            const isActive = activeSortKey === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                className={`bys-mobile-chip ${isActive ? 'is-active' : ''}`}
                onClick={() => handleToggleMobileSort(opt.key)}
              >
                <span>{opt.label}</span>
                {isActive &&
                  (activeSortDir === 'descending' ? (
                    <ArrowDown size={12} strokeWidth={2.2} />
                  ) : (
                    <ArrowUp size={12} strokeWidth={2.2} />
                  ))}
              </button>
            );
          })}
        </div>

        {loading && videos.length === 0 ? (
          <VStack gap={3}>
            <Skeleton height={116} />
            <Skeleton height={116} />
            <Skeleton height={116} />
          </VStack>
        ) : pageRows.length === 0 ? (
          <Card padding={5}>
            <EmptyState
              isCompact
              title="No matching videos"
            />
          </Card>
        ) : (
          <div className={shouldFade ? 'bys-video-feed bys-stagger bys-content-fade' : 'bys-video-feed bys-stagger'}>
            {pageRows.map((v) => {
              const thumbSrc = toCompactThumbnailUrl(v.thumbnail_url, v.video_id, v.platform);
              const pubDate = formatShortDate(v.published_at);
              const pubTime = formatShortTime(v.published_at);
              const isSocialRow = v.platform === 'tiktok' || v.platform === 'instagram';
              const isShort = v.content_type === 'short';
              const rateLabel = isSocialRow ? 'Likes' : isShort ? 'VVSA' : 'CTR';
              const rateValue = isSocialRow
                ? formatCompactNumber(v.likes)
                : isShort
                  ? formatPercent(v.viewed_pct)
                  : formatPercent(v.ctr_pct);
              const isLowSample = minViewsForRates > 0 && v.views < minViewsForRates;
              const outlierClass =
                v.status_badge === 'breakout'
                  ? 'bys-text-success'
                  : v.status_badge === 'flatlined'
                    ? 'bys-text-error'
                    : '';

              return (
                <button
                  key={v.video_id}
                  type="button"
                  className="bys-video-card"
                  onClick={() => onSelectVideo(v.video_id)}
                  onMouseEnter={() => onPrefetchVideo?.(v.video_id)}
                  onFocus={() => onPrefetchVideo?.(v.video_id)}
                >
                  <div className="bys-video-card-top">
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt=""
                        width={88}
                        height={50}
                        loading="lazy"
                        decoding="async"
                        className="bys-video-card-thumb"
                      />
                    ) : (
                      <div className="bys-video-card-thumb" aria-hidden="true" />
                    )}

                    <div className="bys-video-card-info">
                      <div className="bys-video-card-title bys-line-clamp-2">{v.title}</div>
                      <div className="bys-video-card-meta">
                        <span className="bys-truncate">
                          {v.channel_name} · {pubDate}
                          {pubTime ? ` ${pubTime}` : ''}
                        </span>
                        {v.performance_score?.status === 'scored' &&
                        v.performance_score.score !== null ? (
                          <span
                            className={`bys-status-pill mono ${
                              v.performance_score.score >= 7.5
                                ? 'bys-text-success'
                                : v.performance_score.score >= 5.5
                                  ? 'bys-text-info'
                                  : v.performance_score.score >= 3.8
                                    ? 'bys-text-warning'
                                    : 'bys-text-error'
                            }`}
                          >
                            {v.performance_score.score.toFixed(1)} · {v.performance_score.verdict}
                          </span>
                        ) : v.performance_score ? (
                          <span className="bys-status-pill">
                            {v.performance_score.verdict}
                          </span>
                        ) : null}
                        {v.status_badge === 'breakout' && (
                          <span className="bys-status-pill is-breakout">
                            <StatusDot variant="success" label="Breakout" />
                            <span>Breakout</span>
                          </span>
                        )}
                        {v.status_badge === 'flatlined' && (
                          <span className="bys-status-pill is-flatlined">
                            <StatusDot variant="error" label="Flatlined" />
                            <span>Flatlined</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="bys-video-card-metrics tabular-nums">
                    <LiveMobileViewsMetric videoId={v.video_id} views={v.views} />
                    <div className="bys-video-card-metric">
                      <span className="bys-video-card-metric-label">{rateLabel}</span>
                      <span
                        className={`bys-video-card-metric-val ${isLowSample ? 'bys-text-disabled' : ''}`}
                      >
                        {rateValue}
                      </span>
                    </div>
                    <div className="bys-video-card-metric">
                      <span className="bys-video-card-metric-label">
                        {isSocialRow ? 'Shares / Saves' : 'Subs / Outlier'}
                      </span>
                      <span className="bys-video-card-metric-val">
                        {isSocialRow ? (
                          <>
                            <span>{formatCompactNumber(v.shares)}</span>
                            {' · '}
                            <span>{formatCompactNumber(v.saves ?? 0)}</span>
                          </>
                        ) : (
                          <>
                            <span>{v.subs_gained ? formatSignedCompact(v.subs_gained) : '0'}</span>
                            {' · '}
                            <span className={outlierClass}>{formatOutlier(v.outlier_score)}</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}

            {totalPages > 1 && (
              <div className="bys-mobile-pagination tabular-nums">
                <button
                  type="button"
                  className="bys-mobile-page-btn"
                  disabled={safePage <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    scrollToTop(prefersReducedMotion);
                  }}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={16} />
                  <span>Prev</span>
                </button>
                <Text size="xsm" color="secondary" hasTabularNumbers>
                  Page {safePage} of {totalPages}
                </Text>
                <button
                  type="button"
                  className="bys-mobile-page-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    scrollToTop(prefersReducedMotion);
                  }}
                  aria-label="Next page"
                >
                  <span>Next</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        )}
      </VStack>
    );
  }

  return (
    <VStack gap={5}>
      <div className="bys-page-header">
        <VStack gap={0.5}>
          <Heading level={1}>Videos</Heading>
          <Text type="supporting" color="secondary" hasTabularNumbers>
            {filteredVideos.length} / {videos.length}
          </Text>
        </VStack>
      </div>

      <div className="bys-toolbar">
        <ExpandableSearch
          label="Search videos"
          value={effectiveSearch}
          onChange={handleSearchChange}
        />
      </div>

      {loading && videos.length === 0 ? (
        <VStack gap={2}>
          <Skeleton height={44} />
          <Skeleton height={420} />
        </VStack>
      ) : (
        <Card padding={0} className={shouldFade ? 'bys-content-fade' : undefined}>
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
                title="No matching videos"
              />
            }
          />
        </Card>
      )}
    </VStack>
  );
};
