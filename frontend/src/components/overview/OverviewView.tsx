import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Heart, SlidersHorizontal, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTrigger,
} from '@/components/liquid-glass/glass-popover';
import {
  Drawer,
  EmptyState,
  SectionHeader,
  SkeletonPanel,
  SurfacePanel,
} from '@/components/ui';
import type {
  CommentItem,
  ContentFilter,
  DateRangeFilter,
  MonetizationResponse,
  OverviewResponse,
  OverviewWidgetConfig,
  QueueFeedResponse,
  VideoRow,
} from '../../api/types';
import {
  useHeartComment,
  useOverviewLayout,
  useSaveOverviewLayout,
} from '../../hooks/useDashboardData';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { CHART_TOKENS } from '../../theme';
import {
  formatCompactNumber,
  formatDuration,
  formatExactNumber,
  formatOutlier,
  formatPercent,
  formatShortDate,
  formatSignedCompact,
  formatSignedExact,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';
import { QueuedVideosWidget } from './QueuedVideosWidget';
import { SubscriberWidget } from './SubscriberWidget';
import { UploadPulseWidget } from './UploadPulseWidget';
import { VelocityWatchlist } from './VelocityWatchlist';
import { YppProgressWidget } from './YppProgressWidget';

interface OverviewViewProps {
  data?: OverviewResponse;
  monetizationData?: MonetizationResponse;
  queueData?: QueueFeedResponse;
  videos: VideoRow[];
  comments: CommentItem[];
  loading: boolean;
  videosLoading?: boolean;
  monetizationLoading?: boolean;
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  onSelectVideo: (videoId: string) => void;
  onNavigateComments: () => void;
  onNavigateQueue: () => void;
}

interface SectionSpec {
  id: string;
  label: string;
}

const FROSTED_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--lg-surface-elevated)',
  backdropFilter: 'blur(16px)',
  WebkitBackdropFilter: 'blur(16px)',
  border: '1px solid var(--lg-border)',
  borderRadius: '12px',
  color: 'var(--lg-text-primary)',
  fontSize: '12px',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.16)',
};

const FROSTED_TOOLTIP_ITEM_STYLE: React.CSSProperties = {
  color: 'var(--lg-text-primary)',
  fontSize: '12px',
};

const FROSTED_TOOLTIP_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--lg-text-secondary)',
  fontWeight: 600,
  marginBottom: '2px',
};

const CURATED_SECTIONS: SectionSpec[] = [
  { id: 'kpi_views', label: 'Key Metrics Strip' },
  { id: 'chart_upload_pulse', label: 'Upload Pulse' },
  { id: 'subscribers', label: 'Subscribers & Milestone' },
  { id: 'ypp_progress', label: 'YPP & Monetization' },
  { id: 'chart_daily_views', label: 'Daily Views Trend' },
  { id: 'chart_watch_hours', label: 'Daily Watch Hours' },
  { id: 'live_watchlist', label: 'Live Watchlist (<24h)' },
  { id: 'top_performers', label: 'Top Outliers' },
  { id: 'queued_videos', label: 'Queued Videos' },
  { id: 'kpi_comments', label: 'Recent Comments' },
];

const KPI_METRIC_SPECS: SectionSpec[] = [
  { id: 'kpi_metric_views', label: 'Views' },
  { id: 'kpi_metric_views_24h', label: 'Views (24h)' },
  { id: 'kpi_metric_watch_hours', label: 'Watch Hours' },
  { id: 'kpi_metric_subs_gained', label: 'Subs Gained' },
  { id: 'kpi_metric_hook', label: 'Avg CTR / VVSA' },
  { id: 'kpi_metric_retention', label: 'Retention' },
  { id: 'kpi_metric_breakouts', label: 'Breakouts' },
];

const ALL_LAYOUT_SPECS: SectionSpec[] = [...CURATED_SECTIONS, ...KPI_METRIC_SPECS];

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-1.5 py-1 text-[13px] select-none hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
      <span className="font-medium">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)] ${
          checked
            ? 'bg-neutral-800 dark:bg-neutral-200'
            : 'bg-black/15 dark:bg-white/20'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full shadow-sm transition-transform duration-200 ${
            checked ? 'translate-x-4.5 bg-white dark:bg-neutral-950' : 'translate-x-0.5 bg-white'
          }`}
        />
      </button>
    </label>
  );
}

function AuthorAvatar({ src, name }: { src?: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '?';

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-8 w-8 shrink-0 rounded-full border border-[var(--lg-border)] object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-black/[0.06] text-[11px] font-semibold text-[var(--lg-text-secondary)] dark:bg-white/[0.1]"
    >
      {initials}
    </span>
  );
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  data,
  monetizationData,
  queueData,
  videos,
  comments,
  loading,
  videosLoading,
  monetizationLoading,
  contentType,
  dateRange,
  onSelectVideo,
  onNavigateComments,
  onNavigateQueue,
}) => {
  const viewsGradId = `bysViewsFill-${useId().replace(/:/g, '')}`;
  const prefersReducedMotion = usePrefersReducedMotion();
  const shouldFade = useLoadedFade(loading && !data);
  const prevKpiValuesRef = useRef<Map<string, string>>(new Map());
  const latestKpiValuesRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    if (latestKpiValuesRef.current.size > 0) {
      prevKpiValuesRef.current = new Map(latestKpiValuesRef.current);
    }
  });
  const layoutQuery = useOverviewLayout();
  const saveLayout = useSaveOverviewLayout();
  const heartMutation = useHeartComment();

  const [heartBusyIds, setHeartBusyIds] = useState<Set<string>>(() => new Set());
  const [poppedHeartIds, setPoppedHeartIds] = useState<Set<string>>(() => new Set());
  const [heartError, setHeartError] = useState<string | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);

  const clearPoppedHeart = (commentId: string) => {
    setPoppedHeartIds((prev) => {
      if (!prev.has(commentId)) return prev;
      const next = new Set(prev);
      next.delete(commentId);
      return next;
    });
  };

  const visibilityMap = useMemo(() => {
    const saved = layoutQuery.data?.widgets ?? [];
    const savedById = new Map(saved.map((w) => [w.id, w.visible]));
    const result = new Map<string, boolean>();
    for (const sec of ALL_LAYOUT_SPECS) {
      result.set(sec.id, savedById.get(sec.id) ?? true);
    }
    return result;
  }, [layoutQuery.data]);

  const isVisible = (id: string) => visibilityMap.get(id) ?? true;

  const persistVisibility = (overrides: Record<string, boolean>) => {
    const existing = layoutQuery.data?.widgets ?? [];
    const existingMap = new Map(existing.map((w) => [w.id, w]));
    const nextWidgets: OverviewWidgetConfig[] = ALL_LAYOUT_SPECS.map((sec) => {
      const prev = existingMap.get(sec.id);
      const isKpiMetric = sec.id.startsWith('kpi_metric_');
      return {
        id: sec.id,
        size: prev?.size ?? (isKpiMetric ? 'compact' : 'half'),
        height: prev?.height ?? (isKpiMetric ? 'sm' : 'md'),
        visible: sec.id in overrides ? overrides[sec.id] : (visibilityMap.get(sec.id) ?? true),
      };
    });
    saveLayout.mutate({ widgets: nextWidgets });
  };

  const toggleSection = (id: string, nextVisible: boolean) => {
    const overrides: Record<string, boolean> = { [id]: nextVisible };
    if (
      id === 'kpi_views' &&
      nextVisible &&
      KPI_METRIC_SPECS.every((m) => !isVisible(m.id))
    ) {
      for (const m of KPI_METRIC_SPECS) {
        overrides[m.id] = true;
      }
    }
    persistVisibility(overrides);
  };

  const toggleKpiMetric = (metricId: string, nextVisible: boolean) => {
    const overrides: Record<string, boolean> = { [metricId]: nextVisible };
    const anyMetricVisibleAfter = KPI_METRIC_SPECS.some((m) =>
      m.id === metricId ? nextVisible : isVisible(m.id),
    );
    if (!anyMetricVisibleAfter) {
      overrides.kpi_views = false;
    }
    persistVisibility(overrides);
  };

  const resetSections = () => {
    saveLayout.mutate({
      widgets: ALL_LAYOUT_SPECS.map((sec) => {
        const isKpiMetric = sec.id.startsWith('kpi_metric_');
        return {
          id: sec.id,
          size: isKpiMetric ? 'compact' : 'half',
          height: isKpiMetric ? 'sm' : 'md',
          visible: true,
        };
      }),
    });
  };

  if (loading && !data) {
    return (
      <div className="flex flex-col gap-5">
        <SkeletonPanel lines={2} />
        <SkeletonPanel lines={6} />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <SkeletonPanel lines={4} />
          <SkeletonPanel lines={4} />
        </div>
      </div>
    );
  }

  const kpis = data?.kpis;
  const breakdown = data?.views_24h_breakdown ?? [];
  const totalViews24h = kpis?.views_last_24h ?? 0;
  const trends = data?.daily_trends ?? [];
  const minRateViews = kpis?.rate_metrics_min_views ?? 100;
  const excludedLowViewCount = kpis?.rate_metrics_excluded_count ?? 0;
  const isLong = contentType === 'long_form';
  const hookVal = isLong ? kpis?.avg_ctr_pct : kpis?.avg_viewed_pct;
  const hookBaseTooltip = isLong ? METRIC_TOOLTIPS.ctr : METRIC_TOOLTIPS.vvsa;
  const hookTooltip =
    minRateViews > 0
      ? `${hookBaseTooltip} Only videos with ≥${formatCompactNumber(minRateViews)} views are included${
          excludedLowViewCount > 0 ? ` (${excludedLowViewCount} low-view excluded)` : ''
        }.`
      : hookBaseTooltip;
  const retTooltip =
    minRateViews > 0
      ? `${METRIC_TOOLTIPS.avgPctViewed} Only videos with ≥${formatCompactNumber(minRateViews)} views are included${
          excludedLowViewCount > 0 ? ` (${excludedLowViewCount} low-view excluded)` : ''
        }.`
      : METRIC_TOOLTIPS.avgPctViewed;

  const peakDay = trends.reduce(
    (best, cur) => (cur.views > best.views ? cur : best),
    { date: '—', views: 0 },
  );
  const avgDaily =
    trends.length > 0
      ? Math.round(trends.reduce((acc, t) => acc + t.views, 0) / trends.length)
      : 0;

  const topOutliers = (data?.top_performers ?? []).slice(0, 6);
  const shownComments = comments.slice(0, 5);
  const unheartedCount = comments.filter((c) => !c.is_hearted).length;

  const hiddenSectionCount = CURATED_SECTIONS.filter((s) => !isVisible(s.id)).length;
  const hiddenKpiMetricCount = KPI_METRIC_SPECS.filter((m) => !isVisible(m.id)).length;
  const hasCustomVisibility = hiddenSectionCount > 0 || hiddenKpiMetricCount > 0;
  const anyVisible = hiddenSectionCount < CURATED_SECTIONS.length;

  const kpiCells = [
    {
      id: 'kpi_metric_views',
      label: 'Views',
      value: formatCompactNumber(kpis?.total_views ?? 0),
      sub: `${kpis?.video_count ?? 0} videos in window`,
      tooltip: undefined,
    },
    {
      id: 'kpi_metric_views_24h',
      label: 'Views (24h)',
      value: formatCompactNumber(totalViews24h),
      sub:
        breakdown.length > 0
          ? `${breakdown.length} video${breakdown.length === 1 ? '' : 's'} · View breakdown`
          : 'Last 24 hours · View breakdown',
      tooltip: METRIC_TOOLTIPS.views24h,
      onClick: () => setBreakdownOpen(true),
    },
    {
      id: 'kpi_metric_watch_hours',
      label: 'Watch Hours',
      value: formatCompactNumber(kpis?.total_watch_hours ?? 0),
      sub: 'Total watch time',
      tooltip: METRIC_TOOLTIPS.watchHours,
    },
    {
      id: 'kpi_metric_subs_gained',
      label: 'Subs Gained',
      value: formatSignedCompact(kpis?.total_subs_gained ?? 0),
      sub: 'Net new subscribers',
      tooltip: METRIC_TOOLTIPS.subs,
    },
    {
      id: 'kpi_metric_hook',
      label: isLong ? 'Avg CTR' : 'Avg VVSA',
      value: formatPercent(hookVal),
      sub: isLong ? 'Impressions CTR' : 'Viewed vs swiped',
      tooltip: hookTooltip,
    },
    {
      id: 'kpi_metric_retention',
      label: 'Retention',
      value: formatPercent(kpis?.avg_pct_viewed),
      sub:
        kpis?.avg_avd_seconds != null
          ? `Avg AVD ${formatDuration(kpis.avg_avd_seconds)}`
          : 'Average % viewed',
      tooltip: retTooltip,
    },
    {
      id: 'kpi_metric_breakouts',
      label: 'Breakouts',
      value: String(kpis?.breakout_count ?? 0),
      sub: 'Above outlier median',
      tooltip: METRIC_TOOLTIPS.breakouts,
      accent: (kpis?.breakout_count ?? 0) > 0,
    },
  ];
  latestKpiValuesRef.current = new Map(kpiCells.map((c) => [c.id, c.value]));
  const visibleKpiCells = kpiCells.filter((cell) => isVisible(cell.id));
  const showKpiStrip = isVisible('kpi_views') && visibleKpiCells.length > 0;

  const showRowGrowth = isVisible('subscribers') || isVisible('ypp_progress');
  const showRowTrends = isVisible('chart_daily_views') || isVisible('chart_watch_hours');
  const showRowPerf = isVisible('live_watchlist') || isVisible('top_performers');
  const showRowOps = isVisible('queued_videos') || isVisible('kpi_comments');

  const sectionsLabel =
    hiddenSectionCount > 0
      ? `Sections (${CURATED_SECTIONS.length - hiddenSectionCount}/${CURATED_SECTIONS.length})`
      : hiddenKpiMetricCount > 0
        ? `Sections (${visibleKpiCells.length}/${kpiCells.length} KPIs)`
        : 'Sections';

  return (
    <div className={`flex flex-col gap-6 ${shouldFade ? 'bys-stagger bys-content-fade' : 'bys-stagger'}`}>
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="hidden text-[28px] font-semibold tracking-[-0.03em] text-[var(--lg-text-primary)] md:block">
          Overview
        </h1>

        <GlassPopover tempo="quick">
          <GlassPopoverTrigger
            aria-label="Customize visible sections"
            className="h-9! px-3.5! text-[13px]! font-semibold!"
          >
            <SlidersHorizontal size={14} strokeWidth={1.85} />
            <span>{sectionsLabel}</span>
          </GlassPopoverTrigger>

          <GlassPopoverContent over="edge" side="bottom" align="end" className="w-72">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[13.5px] font-semibold">Visible Sections</span>
              {hasCustomVisibility && (
                <button
                  type="button"
                  onClick={resetSections}
                  className="cursor-pointer text-[12px] font-semibold text-[var(--lg-text-primary)] hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="h-px bg-current opacity-15" />
            <div className="max-h-[min(60dvh,420px)] overflow-y-auto pr-1">
              <div className="flex flex-col gap-1">
                {CURATED_SECTIONS.map((sec) => (
                  <React.Fragment key={sec.id}>
                    <ToggleRow
                      label={sec.label}
                      checked={isVisible(sec.id)}
                      onChange={(checked) => toggleSection(sec.id, checked)}
                    />
                    {sec.id === 'kpi_views' && isVisible('kpi_views') && (
                      <div className="ml-3 flex flex-col gap-0.5 border-l border-current/15 pl-2.5">
                        {kpiCells.map((cell) => (
                          <ToggleRow
                            key={cell.id}
                            label={cell.label}
                            checked={isVisible(cell.id)}
                            onChange={(checked) => toggleKpiMetric(cell.id, checked)}
                          />
                        ))}
                      </div>
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </GlassPopoverContent>
        </GlassPopover>
      </div>

      {!anyVisible && (
        <SurfacePanel padding="lg">
          <EmptyState
            title="All sections hidden"
            action={
              <GlassButton
                material="tinted"
                size="sm"
                className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
                onClick={resetSections}
              >
                Restore Defaults
              </GlassButton>
            }
          />
        </SurfacePanel>
      )}

      {/* 1. Unified Hairline KPI Strip */}
      {showKpiStrip && (
        <SurfacePanel padding="none" className="overflow-hidden">
          <div
            className="bys-stat-strip border-0! bg-transparent!"
            style={
              {
                '--bys-kpi-cols': visibleKpiCells.length,
                '--bys-kpi-cols-tablet': Math.min(visibleKpiCells.length, 4),
                '--bys-kpi-cols-mobile': Math.min(visibleKpiCells.length, 2),
              } as React.CSSProperties
            }
          >
            {visibleKpiCells.map((cell) => {
              const content = (
                <>
                  <div className="bys-stat-label">
                    {cell.tooltip ? (
                      <span
                        title={cell.tooltip}
                        className="cursor-help underline decoration-dotted decoration-[var(--lg-border)] underline-offset-3"
                      >
                        {cell.label}
                      </span>
                    ) : (
                      <span>{cell.label}</span>
                    )}
                    {cell.accent && (
                      <span
                        aria-label="Active breakouts"
                        className="h-2 w-2 rounded-full bg-emerald-500"
                      />
                    )}
                  </div>
                  <div
                    key={`${cell.id}-${cell.value}`}
                    className={
                      prevKpiValuesRef.current.has(cell.id) &&
                      prevKpiValuesRef.current.get(cell.id) !== cell.value
                        ? 'bys-stat-value bys-kpi-tick'
                        : 'bys-stat-value'
                    }
                  >
                    {cell.value}
                  </div>
                  <div className="bys-stat-sub">{cell.sub}</div>
                </>
              );
              return cell.onClick ? (
                <button
                  key={cell.id}
                  type="button"
                  className="bys-stat-cell bys-stat-cell-btn"
                  onClick={cell.onClick}
                >
                  {content}
                </button>
              ) : (
                <div key={cell.id} className="bys-stat-cell">
                  {content}
                </div>
              );
            })}
          </div>
        </SurfacePanel>
      )}

      {/* 2. Upload Pulse */}
      {isVisible('chart_upload_pulse') && (
        <UploadPulseWidget
          videos={videos}
          loading={videosLoading ?? loading}
          onSelectVideo={onSelectVideo}
        />
      )}

      {/* 3. Growth & Monetization */}
      {showRowGrowth && (
        <div
          className={
            isVisible('subscribers') && isVisible('ypp_progress')
              ? 'grid grid-cols-1 gap-5 lg:grid-cols-2'
              : undefined
          }
        >
          {isVisible('subscribers') && (
            <SubscriberWidget
              totalSubscribers={kpis?.total_subscribers}
              subsGained={kpis?.total_subs_gained ?? 0}
              dateRange={dateRange}
              trends={trends}
            />
          )}
          {isVisible('ypp_progress') && (
            <YppProgressWidget data={monetizationData} loading={monetizationLoading ?? loading} />
          )}
        </div>
      )}

      {/* 4. Daily Trends */}
      {showRowTrends && (
        <div
          className={
            isVisible('chart_daily_views') && isVisible('chart_watch_hours')
              ? 'grid grid-cols-1 gap-5 lg:grid-cols-2'
              : undefined
          }
        >
          {isVisible('chart_daily_views') && (
            <SurfacePanel className="flex h-full flex-col gap-4">
              <SectionHeader
                title="Daily Views"
                subtitle="Aggregated across active filters"
                action={
                  trends.length > 0 ? (
                    <span className="tabular-nums text-[12px] text-[var(--lg-text-secondary)]">
                      Peak {formatCompactNumber(peakDay.views)} · Avg {formatCompactNumber(avgDaily)}/d
                    </span>
                  ) : undefined
                }
              />

              {trends.length === 0 ? (
                <EmptyState title="No data" />
              ) : (
                <div className="mt-auto h-[215px] w-full text-neutral-700 dark:text-neutral-300">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trends} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id={viewsGradId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="currentColor" stopOpacity={0.2} />
                          <stop offset="100%" stopColor="currentColor" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--lg-border)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val) => formatCompactNumber(Number(val))}
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                      />
                      <RechartsTooltip
                        contentStyle={FROSTED_TOOLTIP_STYLE}
                        itemStyle={FROSTED_TOOLTIP_ITEM_STYLE}
                        labelStyle={FROSTED_TOOLTIP_LABEL_STYLE}
                        formatter={(value: number) => [formatCompactNumber(value), 'Views']}
                      />
                      <Area
                        type="monotone"
                        dataKey="views"
                        stroke="currentColor"
                        strokeWidth={2}
                        fill={`url(#${viewsGradId})`}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SurfacePanel>
          )}

          {isVisible('chart_watch_hours') && (
            <SurfacePanel className="flex h-full flex-col gap-4">
              <SectionHeader
                title="Daily Watch Hours"
                subtitle="Daily watch-time distribution"
              />

              {trends.length === 0 ? (
                <EmptyState title="No data" />
              ) : (
                <div className="mt-auto h-[215px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trends} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--lg-border)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val) => formatCompactNumber(Number(val))}
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={42}
                      />
                      <RechartsTooltip
                        contentStyle={FROSTED_TOOLTIP_STYLE}
                        itemStyle={FROSTED_TOOLTIP_ITEM_STYLE}
                        labelStyle={FROSTED_TOOLTIP_LABEL_STYLE}
                        cursor={{ fill: CHART_TOKENS.cursorFill }}
                        formatter={(value: number) => [`${Number(value).toFixed(1)}h`, 'Watch Hours']}
                      />
                      <Bar
                        dataKey="watch_time_hours"
                        name="Watch Hours"
                        fill="var(--lg-accent)"
                        fillOpacity={0.78}
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SurfacePanel>
          )}
        </div>
      )}

      {/* 5. Live Watchlist & Top Outliers */}
      {showRowPerf && (
        <div
          className={
            isVisible('live_watchlist') && isVisible('top_performers')
              ? 'grid grid-cols-1 gap-5 lg:grid-cols-2'
              : undefined
          }
        >
          {isVisible('live_watchlist') && (
            <VelocityWatchlist
              videos={data?.live_watchlist ?? []}
              onSelectVideo={onSelectVideo}
            />
          )}

          {isVisible('top_performers') && (
            <SurfacePanel className="flex h-full flex-col gap-3.5">
              <SectionHeader
                title="Top Outliers"
                action={
                  <span className="text-[12px] text-[var(--lg-text-secondary)]">
                    Highest multiplier in window
                  </span>
                }
              />

              {topOutliers.length === 0 ? (
                <EmptyState title="No videos" />
              ) : (
                <div className="flex flex-col divide-y divide-[var(--lg-border)]">
                  {topOutliers.map((v) => (
                    <button
                      key={v.video_id}
                      type="button"
                      onClick={() => onSelectVideo(v.video_id)}
                      className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center justify-between gap-3.5 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium text-[var(--lg-text-primary)]">
                          {v.title}
                        </div>
                        <div className="text-[11.5px] text-[var(--lg-text-secondary)]">
                          {v.channel_name} · {v.content_type === 'short' ? 'Short' : 'Long-form'}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="tabular-nums text-[13.5px] font-semibold text-[var(--lg-text-primary)]">
                          {formatCompactNumber(v.views)}
                        </div>
                        <div className="flex items-center justify-end gap-1">
                          {v.status_badge === 'breakout' && (
                            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
                          )}
                          <span
                            className={`tabular-nums text-[12px] font-semibold ${
                              v.status_badge === 'breakout'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-[var(--lg-text-secondary)]'
                            }`}
                          >
                            {formatOutlier(v.outlier_score)}
                          </span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </SurfacePanel>
          )}
        </div>
      )}

      {/* 6. Queued Videos & Recent Comments */}
      {showRowOps && (
        <div
          className={
            isVisible('queued_videos') && isVisible('kpi_comments')
              ? 'grid grid-cols-1 gap-5 lg:grid-cols-2'
              : undefined
          }
        >
          {isVisible('queued_videos') && (
            <QueuedVideosWidget queueData={queueData} onNavigateQueue={onNavigateQueue} />
          )}

          {isVisible('kpi_comments') && (
            <SurfacePanel className="flex h-full flex-col gap-3.5">
              <SectionHeader
                title="Recent Comments"
                subtitle={`${formatCompactNumber(kpis?.total_comments ?? 0)} total${
                  unheartedCount > 0 ? ` · ${unheartedCount} unhearted` : ''
                }`}
                action={
                  <GlassButton size="sm" onClick={onNavigateComments}>
                    View all
                  </GlassButton>
                }
              />

              {heartError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-700 dark:text-rose-300"
                >
                  <span>{heartError}</span>
                  <button
                    type="button"
                    aria-label="Dismiss error"
                    onClick={() => setHeartError(null)}
                    className="cursor-pointer rounded-md p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {shownComments.length === 0 ? (
                <EmptyState
                  title="No comments"
                  action={
                    <GlassButton size="sm" onClick={onNavigateComments}>
                      Open Comments
                    </GlassButton>
                  }
                />
              ) : (
                <div className="flex flex-col divide-y divide-[var(--lg-border)]">
                  {shownComments.map((c) => {
                    const busy = heartBusyIds.has(c.comment_id);
                    return (
                      <div
                        key={c.comment_id}
                        className="flex items-start justify-between gap-3 py-2.5 first:pt-0.5 last:pb-0"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <AuthorAvatar src={c.author_avatar_url} name={c.author_name} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-semibold text-[var(--lg-text-primary)]">
                                {c.author_name}
                              </span>
                              {c.published_text && (
                                <span className="shrink-0 text-[11.5px] text-[var(--lg-text-secondary)]">
                                  · {c.published_text}
                                </span>
                              )}
                            </div>
                            <p className="bys-line-clamp-2 mt-0.5 text-[13px] leading-snug text-[var(--lg-text-secondary)]">
                              {c.text}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={busy}
                          aria-label={c.is_hearted ? 'Remove Creator Heart' : 'Give Creator Heart'}
                          title={c.is_hearted ? 'Remove Creator Heart' : 'Give Creator Heart'}
                          onClick={() => {
                            setHeartError(null);
                            if (!c.is_hearted) {
                              setPoppedHeartIds((prev) => new Set(prev).add(c.comment_id));
                            } else {
                              clearPoppedHeart(c.comment_id);
                            }
                            setHeartBusyIds((prev) => new Set(prev).add(c.comment_id));
                            heartMutation.mutate(
                              { commentId: c.comment_id, heart: !c.is_hearted },
                              {
                                onError: (err) => {
                                  clearPoppedHeart(c.comment_id);
                                  setHeartError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to toggle Creator Heart.',
                                  );
                                },
                                onSettled: () => {
                                  setHeartBusyIds((prev) => {
                                    const next = new Set(prev);
                                    next.delete(c.comment_id);
                                    return next;
                                  });
                                },
                              },
                            );
                          }}
                          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--lg-text-secondary)] transition-colors hover:bg-black/[0.06] disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/[0.08]"
                        >
                          <Heart
                            size={15}
                            className={
                              c.is_hearted && poppedHeartIds.has(c.comment_id)
                                ? 'bys-heart-pop'
                                : undefined
                            }
                            onAnimationEnd={() => clearPoppedHeart(c.comment_id)}
                            fill={c.is_hearted ? '#ef4444' : 'none'}
                            color={c.is_hearted ? '#ef4444' : 'currentColor'}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </SurfacePanel>
          )}
        </div>
      )}

      <Drawer
        open={breakdownOpen}
        onClose={() => setBreakdownOpen(false)}
        title="Views (24h) Breakdown"
        subtitle={
          breakdown.length > 0
            ? `${formatExactNumber(totalViews24h)} views gained across ${breakdown.length} video${breakdown.length === 1 ? '' : 's'}`
            : 'Last 24 hours'
        }
        widthClassName="max-w-[520px]"
      >
        {breakdown.length === 0 ? (
          <EmptyState title="No 24h views" />
        ) : (
          <div className="flex flex-col divide-y divide-[var(--lg-border)]">
            {breakdown.map((item) => {
              const isYouTube = item.platform === 'youtube';
              const thumbSrc =
                item.thumbnail_url ||
                (isYouTube ? `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg` : '');
              return (
                <button
                  key={item.video_id}
                  type="button"
                  onClick={() => {
                    setBreakdownOpen(false);
                    onSelectVideo(item.video_id);
                  }}
                  className="-mx-2 flex w-[calc(100%+1rem)] cursor-pointer items-center justify-between gap-3.5 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt=""
                        className="h-8 w-14 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] object-cover dark:bg-white/[0.06]"
                      />
                    ) : (
                      <div
                        className="h-8 w-14 shrink-0 rounded-lg border border-[var(--lg-border)] bg-black/[0.05] dark:bg-white/[0.06]"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-[var(--lg-text-primary)]">
                        {item.title}
                      </div>
                      <div className="text-[11.5px] text-[var(--lg-text-secondary)]">
                        {formatShortDate(item.published_at)}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div className="tabular-nums text-[13.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatSignedExact(item.views_gained_24h)}
                    </div>
                    <div className="tabular-nums text-[11.5px] text-[var(--lg-text-secondary)]">
                      {formatPercent(item.share_pct, 1)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Drawer>
    </div>
  );
};
