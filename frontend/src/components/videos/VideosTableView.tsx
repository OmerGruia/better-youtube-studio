import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Film } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassSelect, type GlassSelectOption } from '@/components/liquid-glass/glass-select';
import { GlassTabs, type GlassTabOption } from '@/components/liquid-glass/glass-tabs';
import { EmptyState, SkeletonPanel, StatusBadge, SurfacePanel } from '@/components/ui';
import { ExpandableSearch } from '../common/ExpandableSearch';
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

type BadgeFilter = 'all' | 'breakout' | 'flatlined';
type SortDirection = 'ascending' | 'descending';
type SortKey =
  | 'title'
  | 'published_at'
  | 'views'
  | 'outlier_score'
  | 'viewed_pct'
  | 'avg_pct_viewed'
  | 'loop_pct'
  | 'likes_per_view_pct'
  | 'impressions'
  | 'ctr_pct'
  | 'avd_seconds'
  | 'comments'
  | 'subs_gained';

interface ColumnDef {
  key: string;
  header: string;
  sortKey?: SortKey;
  alignRight?: boolean;
  renderCell: (row: VideoRow) => React.ReactNode;
}

function numCompare(a: number | null | undefined, b: number | null | undefined): number {
  const va = a ?? -Infinity;
  const vb = b ?? -Infinity;
  return va - vb;
}

const COMPARATORS: Record<SortKey, (a: VideoRow, b: VideoRow) => number> = {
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
};

const PAGE_SIZE_OPTIONS: GlassSelectOption[] = [
  { value: '25', label: '25 / page' },
  { value: '50', label: '50 / page' },
  { value: '100', label: '100 / page' },
];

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
  const isMobile = useIsMobile();
  const prefersReducedMotion = usePrefersReducedMotion();
  const shouldFade = useLoadedFade(loading && videos.length === 0);
  const [searchText, setSearchText] = useState('');
  const [badgeFilter, setBadgeFilter] = useState<BadgeFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sortKey, setSortKey] = useState<SortKey>('views');
  const [sortDir, setSortDir] = useState<SortDirection>('descending');

  const filteredVideos = useMemo<VideoRow[]>(() => {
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
    });
  }, [videos, searchText, badgeFilter]);

  const sortedData = useMemo(() => {
    const cmp = COMPARATORS[sortKey];
    if (!cmp) return filteredVideos;
    const copy = [...filteredVideos];
    copy.sort((a, b) => {
      const res = cmp(a, b);
      return sortDir === 'ascending' ? res : -res;
    });
    return copy;
  }, [filteredVideos, sortKey, sortDir]);

  useEffect(() => {
    setPage(1);
  }, [channelId, platform, contentType, dateRange]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => sortedData.slice((safePage - 1) * pageSize, safePage * pageSize),
    [sortedData, safePage, pageSize],
  );

  const columns = useMemo<ColumnDef[]>(() => {
    const isLowSample = (views: number) => minViewsForRates > 0 && views < minViewsForRates;
    const lowSampleTitle = (views: number) =>
      isLowSample(views)
        ? `Low sample (${views} views < ${minViewsForRates}) — excluded from channel averages`
        : undefined;

    const baseStart: ColumnDef[] = [
      {
        key: 'title',
        header: 'Video',
        sortKey: 'title',
        renderCell: (row) => {
          const thumbSrc =
            row.thumbnail_url ||
            ((row.platform ?? 'youtube') === 'youtube'
              ? `https://i.ytimg.com/vi/${row.video_id}/hqdefault.jpg`
              : '');
          return (
            <button
              type="button"
              onClick={() => onSelectVideo(row.video_id)}
              className="flex w-full min-w-[240px] cursor-pointer items-center gap-3 rounded-lg text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)]"
            >
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt=""
                  loading="lazy"
                  className="h-9 w-16 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] object-cover dark:bg-white/[0.06]"
                />
              ) : (
                <div
                  className="h-9 w-16 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] dark:bg-white/[0.06]"
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium text-[var(--lg-text-primary)]">
                  {row.title}
                </div>
                <div className="truncate text-[12px] text-[var(--lg-text-secondary)]">
                  {row.channel_name} · {row.content_type === 'short' ? 'Short' : 'Long'}
                </div>
              </div>
            </button>
          );
        },
      },
      {
        key: 'published_at',
        header: 'Published',
        sortKey: 'published_at',
        renderCell: (row) => {
          const time = formatShortTime(row.published_at);
          return (
            <span
              className="whitespace-nowrap tabular-nums text-[12.5px]"
              title={row.published_at ? new Date(row.published_at).toLocaleString() : undefined}
            >
              <span className="text-[var(--lg-text-secondary)]">{formatShortDate(row.published_at)}</span>
              {time && (
                <span className="ml-1.5 text-[var(--lg-text-muted)]">{time}</span>
              )}
            </span>
          );
        },
      },
      {
        key: 'views',
        header: 'Views',
        sortKey: 'views',
        alignRight: true,
        renderCell: (row) => (
          <span className="tabular-nums text-[13px] font-semibold text-[var(--lg-text-primary)]">
            {formatCompactNumber(row.views)}
          </span>
        ),
      },
      {
        key: 'sparkline_24h',
        header: '24h Velocity',
        renderCell: (row) => (
          <InlineSparkline points={row.sparkline_24h} status={row.status_badge} width={76} height={24} />
        ),
      },
      {
        key: 'outlier_score',
        header: 'Outlier',
        sortKey: 'outlier_score',
        alignRight: true,
        renderCell: (row) => {
          if (row.status_badge === 'breakout') {
            return (
              <StatusBadge tone="success" className="tabular-nums">
                {formatOutlier(row.outlier_score)}
              </StatusBadge>
            );
          }
          if (row.status_badge === 'flatlined') {
            return (
              <StatusBadge tone="danger" className="tabular-nums">
                {formatOutlier(row.outlier_score)}
              </StatusBadge>
            );
          }
          return (
            <span className="tabular-nums text-[13px] text-[var(--lg-text-secondary)]">
              {formatOutlier(row.outlier_score)}
            </span>
          );
        },
      },
    ];

    const shortsCols: ColumnDef[] = [
      {
        key: 'viewed_pct',
        header: 'VVSA',
        sortKey: 'viewed_pct',
        alignRight: true,
        renderCell: (row) => {
          const low = isLowSample(row.views);
          return (
            <span
              className={`tabular-nums text-[13px] ${
                low
                  ? 'text-[var(--lg-text-muted)]'
                  : row.viewed_pct !== null && row.viewed_pct >= 75
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-[var(--lg-text-primary)]'
              }`}
              title={lowSampleTitle(row.views)}
            >
              {formatPercent(row.viewed_pct)}
            </span>
          );
        },
      },
      {
        key: 'avg_pct_viewed',
        header: 'Retention',
        sortKey: 'avg_pct_viewed',
        alignRight: true,
        renderCell: (row) => (
          <span
            className={`tabular-nums text-[13px] ${
              isLowSample(row.views) ? 'text-[var(--lg-text-muted)]' : 'text-[var(--lg-text-primary)]'
            }`}
            title={lowSampleTitle(row.views)}
          >
            {formatPercent(row.avg_pct_viewed)}
          </span>
        ),
      },
      {
        key: 'loop_pct',
        header: 'Loop %',
        sortKey: 'loop_pct',
        alignRight: true,
        renderCell: (row) => (
          <span
            className={`tabular-nums text-[13px] ${
              isLowSample(row.views) ? 'text-[var(--lg-text-muted)]' : 'text-[var(--lg-text-secondary)]'
            }`}
            title={lowSampleTitle(row.views)}
          >
            {formatPercent(row.loop_pct)}
          </span>
        ),
      },
      {
        key: 'likes_per_view_pct',
        header: 'Likes/View',
        sortKey: 'likes_per_view_pct',
        alignRight: true,
        renderCell: (row) => (
          <span
            className={`tabular-nums text-[13px] ${
              isLowSample(row.views) ? 'text-[var(--lg-text-muted)]' : 'text-[var(--lg-text-secondary)]'
            }`}
            title={lowSampleTitle(row.views)}
          >
            {formatPercent(row.likes_per_view_pct)}
          </span>
        ),
      },
    ];

    const longFormCols: ColumnDef[] = [
      {
        key: 'impressions',
        header: 'Impressions',
        sortKey: 'impressions',
        alignRight: true,
        renderCell: (row) => (
          <span className="tabular-nums text-[13px] text-[var(--lg-text-primary)]">
            {formatCompactNumber(row.impressions)}
          </span>
        ),
      },
      {
        key: 'ctr_pct',
        header: 'CTR',
        sortKey: 'ctr_pct',
        alignRight: true,
        renderCell: (row) => (
          <span
            className={`tabular-nums text-[13px] ${
              isLowSample(row.views) ? 'text-[var(--lg-text-muted)]' : 'text-[var(--lg-text-primary)]'
            }`}
            title={lowSampleTitle(row.views)}
          >
            {formatPercent(row.ctr_pct)}
          </span>
        ),
      },
      {
        key: 'avd_seconds',
        header: 'AVD',
        sortKey: 'avd_seconds',
        alignRight: true,
        renderCell: (row) => (
          <span
            className={`tabular-nums text-[13px] ${
              isLowSample(row.views) ? 'text-[var(--lg-text-muted)]' : 'text-[var(--lg-text-primary)]'
            }`}
            title={lowSampleTitle(row.views)}
          >
            {formatDuration(row.avd_seconds)}
          </span>
        ),
      },
      {
        key: 'avg_pct_viewed',
        header: 'Retention',
        sortKey: 'avg_pct_viewed',
        alignRight: true,
        renderCell: (row) => (
          <span
            className={`tabular-nums text-[13px] ${
              isLowSample(row.views) ? 'text-[var(--lg-text-muted)]' : 'text-[var(--lg-text-primary)]'
            }`}
            title={lowSampleTitle(row.views)}
          >
            {formatPercent(row.avg_pct_viewed)}
          </span>
        ),
      },
    ];

    const tailCols: ColumnDef[] = [
      {
        key: 'comments',
        header: 'Comments',
        sortKey: 'comments',
        alignRight: true,
        renderCell: (row) => (
          <span className="tabular-nums text-[13px] text-[var(--lg-text-secondary)]">
            {formatCompactNumber(row.comments)}
          </span>
        ),
      },
      {
        key: 'subs_gained',
        header: 'Subs',
        sortKey: 'subs_gained',
        alignRight: true,
        renderCell: (row) => (
          <span className="tabular-nums text-[13px] text-[var(--lg-text-secondary)]">
            {row.subs_gained ? formatSignedCompact(row.subs_gained) : '0'}
          </span>
        ),
      },
      {
        key: 'tags',
        header: 'Tags',
        renderCell: (row) => {
          const entries = Object.entries(row.tags);
          if (entries.length === 0) {
            return <span className="text-[12px] text-[var(--lg-text-muted)]">—</span>;
          }
          return (
            <span className="block max-w-[160px] truncate text-[12px] text-[var(--lg-text-secondary)]">
              {entries.map(([k, v]) => `${k}:${v}`).join(' · ')}
            </span>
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
    if (!columns.some((c) => c.sortKey === sortKey)) {
      setSortKey('views');
      setSortDir('descending');
    }
  }, [columns, sortKey]);

  const breakoutCount = videos.filter((v) => v.status_badge === 'breakout').length;
  const flatlinedCount = videos.filter((v) => v.status_badge === 'flatlined').length;

  const badgeTabOptions = useMemo<GlassTabOption<BadgeFilter>[]>(
    () => [
      { value: 'all', label: `All (${videos.length})` },
      { value: 'breakout', label: `Breakout (${breakoutCount})` },
      { value: 'flatlined', label: `Flatlined (${flatlinedCount})` },
    ],
    [videos.length, breakoutCount, flatlinedCount],
  );

  const sortSelectOptions = useMemo<GlassSelectOption[]>(
    () =>
      columns
        .filter((col): col is ColumnDef & { sortKey: SortKey } => Boolean(col.sortKey))
        .map((col) => ({
          value: col.sortKey,
          label: `Sort: ${col.header}`,
        })),
    [columns],
  );

  const handleSortColumn = (key: SortKey) => {
    setPage(1);
    if (sortKey === key) {
      setSortDir((d) => (d === 'descending' ? 'ascending' : 'descending'));
    } else {
      setSortKey(key);
      setSortDir('descending');
    }
  };

  if (isMobile) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <span className="tabular-nums text-[12px] font-medium text-[var(--lg-text-secondary)]">
            {filteredVideos.length} / {videos.length} videos
          </span>
        </div>

        <ExpandableSearch
          label="Search videos"
          value={searchText}
          maxWidth="100%"
          onChange={(val) => {
            setSearchText(val);
            setPage(1);
          }}
        />

        <div className="flex flex-wrap items-center gap-2.5">
          <GlassTabs
            aria-label="Filter by performance status"
            size="sm"
            value={badgeFilter}
            onValueChange={(val) => {
              setBadgeFilter(val);
              setPage(1);
            }}
            options={badgeTabOptions}
          />

          <div className="flex items-center gap-2">
            <GlassSelect
              label={<span className="sr-only">Sort videos</span>}
              options={sortSelectOptions}
              value={sortKey}
              onValueChange={(val) => {
                if (val && val !== sortKey) {
                  setSortKey(val as SortKey);
                  setSortDir('descending');
                  setPage(1);
                }
              }}
              tempo="quick"
              className="w-40! gap-0! [&_[data-glass-host]]:h-8! [&_[data-glass-host]]:gap-1.5 [&_[data-glass-host]]:px-3! [&_[data-glass-host]]:text-[12.5px]! [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
            />
            <GlassButton
              size="sm"
              aria-label={`Sort direction: ${sortDir}`}
              onClick={() => {
                setSortDir((d) => (d === 'descending' ? 'ascending' : 'descending'));
                setPage(1);
              }}
              icon={
                sortDir === 'descending' ? (
                  <ArrowDown size={13} />
                ) : (
                  <ArrowUp size={13} />
                )
              }
            />
          </div>
        </div>

        {loading && videos.length === 0 ? (
          <div className="flex flex-col gap-3">
            <SkeletonPanel lines={2} />
            <SkeletonPanel lines={2} />
            <SkeletonPanel lines={2} />
          </div>
        ) : pageRows.length === 0 ? (
          <SurfacePanel padding="md">
            <EmptyState icon={<Film size={20} />} title="No matching videos" />
          </SurfacePanel>
        ) : (
          <div className={`flex flex-col gap-3 ${shouldFade ? 'bys-content-fade' : ''}`}>
            {pageRows.map((v) => {
              const thumbSrc =
                v.thumbnail_url ||
                ((v.platform ?? 'youtube') === 'youtube'
                  ? `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`
                  : '');
              const pubDate = formatShortDate(v.published_at);
              const pubTime = formatShortTime(v.published_at);
              const isShort = v.content_type === 'short';
              const rateLabel = isShort ? 'VVSA' : 'CTR';
              const rateValue = isShort ? formatPercent(v.viewed_pct) : formatPercent(v.ctr_pct);
              const isLowSample = minViewsForRates > 0 && v.views < minViewsForRates;

              return (
                <SurfacePanel
                  key={v.video_id}
                  padding="sm"
                  className="transition-colors hover:bg-[var(--lg-surface-elevated)]"
                >
                  <button
                    type="button"
                    onClick={() => onSelectVideo(v.video_id)}
                    className="flex w-full cursor-pointer flex-col gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)] rounded-xl"
                  >
                    <div className="flex items-start gap-3">
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt=""
                          loading="lazy"
                          className="h-14 w-24 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] object-cover dark:bg-white/[0.06]"
                        />
                      ) : (
                        <div
                          className="h-14 w-24 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] dark:bg-white/[0.06]"
                          aria-hidden="true"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-[13.5px] font-medium leading-snug text-[var(--lg-text-primary)]">
                          {v.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--lg-text-secondary)]">
                          <span className="truncate">
                            {v.channel_name} · {pubDate}
                            {pubTime ? ` ${pubTime}` : ''}
                          </span>
                          {v.status_badge === 'breakout' && (
                            <StatusBadge tone="success">Breakout</StatusBadge>
                          )}
                          {v.status_badge === 'flatlined' && (
                            <StatusBadge tone="danger">Flatlined</StatusBadge>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 border-t border-[var(--lg-border)] pt-2.5 tabular-nums">
                      <div>
                        <div className="text-[11px] text-[var(--lg-text-secondary)]">Views</div>
                        <div className="text-[13px] font-semibold text-[var(--lg-text-primary)]">
                          {formatCompactNumber(v.views)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[var(--lg-text-secondary)]">{rateLabel}</div>
                        <div
                          className={`text-[13px] font-semibold ${
                            isLowSample ? 'text-[var(--lg-text-muted)]' : 'text-[var(--lg-text-primary)]'
                          }`}
                        >
                          {rateValue}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-[var(--lg-text-secondary)]">Subs / Outlier</div>
                        <div className="text-[13px] font-semibold text-[var(--lg-text-primary)]">
                          <span>{v.subs_gained ? formatSignedCompact(v.subs_gained) : '0'}</span>
                          {' · '}
                          <span
                            className={
                              v.status_badge === 'breakout'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : v.status_badge === 'flatlined'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : ''
                            }
                          >
                            {formatOutlier(v.outlier_score)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                </SurfacePanel>
              );
            })}

            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 pt-1 tabular-nums">
                <GlassButton
                  size="sm"
                  disabled={safePage <= 1}
                  icon={<ChevronLeft size={15} />}
                  iconPosition="start"
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    scrollToTop(prefersReducedMotion);
                  }}
                >
                  Prev
                </GlassButton>
                <span className="text-[12px] text-[var(--lg-text-secondary)]">
                  Page {safePage} of {totalPages}
                </span>
                <GlassButton
                  size="sm"
                  disabled={safePage >= totalPages}
                  icon={<ChevronRight size={15} />}
                  iconPosition="end"
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    scrollToTop(prefersReducedMotion);
                  }}
                >
                  Next
                </GlassButton>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="hidden items-baseline justify-between gap-3 md:flex">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[var(--lg-text-primary)]">
            Videos
          </h1>
          <p className="mt-0.5 tabular-nums text-[13px] text-[var(--lg-text-secondary)]">
            {filteredVideos.length} / {videos.length}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <ExpandableSearch
            label="Search videos"
            value={searchText}
            onChange={(val) => {
              setSearchText(val);
              setPage(1);
            }}
          />

          <GlassTabs
            aria-label="Filter by performance status"
            size="sm"
            value={badgeFilter}
            onValueChange={(val) => {
              setBadgeFilter(val);
              setPage(1);
            }}
            options={badgeTabOptions}
          />
        </div>

        <GlassSelect
          label={<span className="sr-only">Sort videos</span>}
          options={sortSelectOptions}
          value={sortKey}
          onValueChange={(val) => {
            if (val && val !== sortKey) {
              setSortKey(val as SortKey);
              setSortDir('descending');
              setPage(1);
            }
          }}
          tempo="quick"
          className="w-40! gap-0! [&_[data-glass-host]]:h-8! [&_[data-glass-host]]:gap-1.5 [&_[data-glass-host]]:px-3! [&_[data-glass-host]]:text-[12.5px]! [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
        />
      </div>

      {loading && videos.length === 0 ? (
        <div className="flex flex-col gap-3">
          <SkeletonPanel lines={1} />
          <SkeletonPanel lines={8} />
        </div>
      ) : (
        <SurfacePanel padding="none" className={`overflow-hidden ${shouldFade ? 'bys-content-fade' : ''}`}>
          {pageRows.length === 0 ? (
            <div className="p-6">
              <EmptyState icon={<Film size={22} />} title="No matching videos" />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[var(--lg-border)] bg-black/[0.02] dark:bg-white/[0.02]">
                      {columns.map((col) => {
                        const isSorted = col.sortKey && sortKey === col.sortKey;
                        return (
                          <th
                            key={col.key}
                            className={`px-4 py-3 text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap ${
                              col.alignRight ? 'text-right' : 'text-left'
                            }`}
                          >
                            {col.sortKey ? (
                              <button
                                type="button"
                                onClick={() => handleSortColumn(col.sortKey!)}
                                className={`inline-flex cursor-pointer items-center gap-1 transition-colors hover:text-[var(--lg-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)] rounded ${
                                  isSorted ? 'text-[var(--lg-text-primary)]' : ''
                                }`}
                              >
                                <span>{col.header}</span>
                                {isSorted &&
                                  (sortDir === 'descending' ? (
                                    <ArrowDown size={12} strokeWidth={2.2} />
                                  ) : (
                                    <ArrowUp size={12} strokeWidth={2.2} />
                                  ))}
                              </button>
                            ) : (
                              col.header
                            )}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--lg-border)]">
                    {pageRows.map((row) => (
                      <tr
                        key={row.video_id}
                        className="transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                      >
                        {columns.map((col) => (
                          <td
                            key={col.key}
                            className={`px-4 py-3 align-middle ${
                              col.alignRight ? 'text-right' : 'text-left'
                            }`}
                          >
                            {col.renderCell(row)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(totalPages > 1 || sortedData.length > 25) && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--lg-border)] px-4 py-3 tabular-nums">
                  <div className="flex items-center gap-2.5 text-[12px] text-[var(--lg-text-secondary)]">
                    <span>
                      {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, sortedData.length)} of{' '}
                      {sortedData.length}
                    </span>
                    <GlassSelect
                      label={<span className="sr-only">Rows per page</span>}
                      options={PAGE_SIZE_OPTIONS}
                      value={String(pageSize)}
                      onValueChange={(val) => {
                        const next = Number(val);
                        if (next > 0) {
                          setPageSize(next);
                          setPage(1);
                        }
                      }}
                      tempo="quick"
                      className="w-36! gap-0! [&_[data-glass-host]]:h-7! [&_[data-glass-host]]:gap-1.5 [&_[data-glass-host]]:px-2.5! [&_[data-glass-host]]:text-[12px]! [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate"
                    />
                  </div>

                  {totalPages > 1 && (
                    <div className="flex items-center gap-2">
                      <GlassButton
                        size="sm"
                        disabled={safePage <= 1}
                        icon={<ChevronLeft size={14} />}
                        iconPosition="start"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Prev
                      </GlassButton>
                      <span className="px-1 text-[12px] text-[var(--lg-text-secondary)]">
                        {safePage} / {totalPages}
                      </span>
                      <GlassButton
                        size="sm"
                        disabled={safePage >= totalPages}
                        icon={<ChevronRight size={14} />}
                        iconPosition="end"
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      >
                        Next
                      </GlassButton>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </SurfacePanel>
      )}
    </div>
  );
};
