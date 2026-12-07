import React, { useEffect, useId, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Popover } from '@astryxdesign/core/Popover';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { Tooltip } from '@astryxdesign/core/Tooltip';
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
import { ArrowUpRight, Heart, SlidersHorizontal, X } from 'lucide-react';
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
import { useAnimatedOpen } from '../../hooks/useAnimatedOpen';
import { RollingNumber } from '../common/RollingNumber';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import {
  CHART_TOKENS,
  RECHARTS_TOOLTIP_ITEM_STYLE,
  RECHARTS_TOOLTIP_LABEL_STYLE,
  RECHARTS_TOOLTIP_STYLE,
} from '../../theme';
import {
  formatCompactNumber,
  formatDuration,
  formatOutlier,
  formatPercent,
  formatShortDate,
  formatSignedCompact,
  formatSignedExact,
  toCompactThumbnailUrl,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';
import { useMobileFilterSlot } from '../layout/MobileFilterSlotContext';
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
  onPrefetchVideo?: (videoId: string) => void;
  onNavigateComments: () => void;
  onNavigateQueue: () => void;
}

interface SectionSpec {
  id: string;
  label: string;
}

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

export const OverviewView: React.FC<OverviewViewProps> = React.memo(({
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
  onPrefetchVideo,
  onNavigateComments,
  onNavigateQueue,
}) => {
  const viewsGradId = `bysViewsFill-${useId().replace(/:/g, '')}`;
  const isMobile = useIsMobile();
  const mobileFilterSlot = useMobileFilterSlot();
  const prefersReducedMotion = usePrefersReducedMotion();
  const shouldFade = useLoadedFade(loading && !data);
  const hasTrendCharts = Boolean(data) && (data?.daily_trends?.length ?? 0) > 0;
  const [chartsMounted, setChartsMounted] = useState(false);

  useEffect(() => {
    if (chartsMounted || !hasTrendCharts) return;
    const timer = window.setTimeout(() => setChartsMounted(true), 360);
    return () => window.clearTimeout(timer);
  }, [chartsMounted, hasTrendCharts]);
  const layoutQuery = useOverviewLayout();
  const saveLayout = useSaveOverviewLayout();
  const heartMutation = useHeartComment();

  const [heartBusyIds, setHeartBusyIds] = useState<Set<string>>(() => new Set());
  const [poppedHeartIds, setPoppedHeartIds] = useState<Set<string>>(() => new Set());
  const [heartError, setHeartError] = useState<string | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const breakdownPopup = useAnimatedOpen(breakdownOpen, 180);
  useBodyScrollLock(breakdownPopup.shouldRender);

  useEffect(() => {
    if (!breakdownOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBreakdownOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [breakdownOpen]);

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
    // Turning the Key Metrics Strip back on when all metrics were hidden restores all metrics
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
      <VStack gap={5}>
        <Skeleton height={92} />
        <Skeleton height={280} />
        <div className="bys-grid-2">
          <Skeleton height={220} />
          <Skeleton height={220} />
        </div>
      </VStack>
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
      numericValue: kpis?.total_views ?? 0,
      sub: `${kpis?.video_count ?? 0} videos in window`,
      tooltip: undefined,
    },
    {
      id: 'kpi_metric_views_24h',
      label: 'Views (24h)',
      value: formatCompactNumber(totalViews24h),
      numericValue: totalViews24h,
      sub:
        breakdown.length > 0
          ? `${breakdown.length} video${breakdown.length === 1 ? '' : 's'}`
          : 'Last 24 hours',
      tooltip: METRIC_TOOLTIPS.views24h,
      onClick: () => setBreakdownOpen(true),
    },
    {
      id: 'kpi_metric_watch_hours',
      label: 'Watch Hours',
      value: formatCompactNumber(kpis?.total_watch_hours ?? 0),
      numericValue: kpis?.total_watch_hours ?? 0,
      sub: 'Total watch time',
      tooltip: METRIC_TOOLTIPS.watchHours,
    },
    {
      id: 'kpi_metric_subs_gained',
      label: 'Subs Gained',
      value: formatSignedCompact(kpis?.total_subs_gained ?? 0),
      numericValue: kpis?.total_subs_gained ?? 0,
      sub: 'Net new subscribers',
      tooltip: METRIC_TOOLTIPS.subs,
    },
    {
      id: 'kpi_metric_hook',
      label: isLong ? 'Avg CTR' : 'Avg VVSA',
      value: formatPercent(hookVal),
      numericValue: hookVal ?? null,
      sub: isLong ? 'Impressions CTR' : 'Viewed vs swiped',
      tooltip: hookTooltip,
    },
    {
      id: 'kpi_metric_retention',
      label: 'Retention',
      value: formatPercent(kpis?.avg_pct_viewed),
      numericValue: kpis?.avg_pct_viewed ?? null,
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
      numericValue: kpis?.breakout_count ?? 0,
      sub: 'Above outlier median',
      tooltip: METRIC_TOOLTIPS.breakouts,
      accent: (kpis?.breakout_count ?? 0) > 0,
    },
  ];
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
        ? `Sections (${visibleKpiCells.length}/${kpiCells.length})`
        : 'Sections';

  const sectionsPopover = (
    <Popover
      label="Customize visible sections"
      placement="below"
      alignment="end"
      width={280}
      content={
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center">
            <Text size="sm" weight="semibold">
              Visible Sections
            </Text>
            {hasCustomVisibility && (
              <Button size="sm" variant="ghost" label="Reset" onClick={resetSections} />
            )}
          </HStack>
          <Divider />
          <div className="bys-sections-popover-list">
            <VStack gap={2}>
              {CURATED_SECTIONS.map((sec) => (
                <React.Fragment key={sec.id}>
                  <Switch
                    size="sm"
                    label={sec.label}
                    labelPosition="start"
                    labelSpacing="spread"
                    width="100%"
                    value={isVisible(sec.id)}
                    onChange={(checked) => toggleSection(sec.id, checked)}
                  />
                  {sec.id === 'kpi_views' && isVisible('kpi_views') && (
                    <div className="bys-section-sublist">
                      {kpiCells.map((cell) => (
                        <Switch
                          key={cell.id}
                          size="sm"
                          label={cell.label}
                          labelPosition="start"
                          labelSpacing="spread"
                          width="100%"
                          value={isVisible(cell.id)}
                          onChange={(checked) => toggleKpiMetric(cell.id, checked)}
                        />
                      ))}
                    </div>
                  )}
                </React.Fragment>
              ))}
            </VStack>
          </div>
        </VStack>
      }
    >
      {isMobile ? (
        <button
          type="button"
          className={`bys-glass-icon-trigger${hasCustomVisibility ? ' is-active' : ''}`}
          aria-label={sectionsLabel}
          title={sectionsLabel}
        >
          <SlidersHorizontal size={15} strokeWidth={1.85} aria-hidden="true" />
          {hasCustomVisibility && <span className="bys-glass-icon-dot" aria-hidden="true" />}
        </button>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          label={sectionsLabel}
          icon={<SlidersHorizontal size={14} strokeWidth={1.75} />}
        />
      )}
    </Popover>
  );

  return (
    <VStack gap={isMobile ? 4 : 6} className={shouldFade ? 'bys-stagger bys-content-fade' : 'bys-stagger'}>
      {/* Page Header (on mobile, Sections pill portals into the inline filter bar) */}
      {isMobile ? (
        mobileFilterSlot ? createPortal(sectionsPopover, mobileFilterSlot) : null
      ) : (
        <div className="bys-page-header">
          <Heading level={1}>Overview</Heading>
          {sectionsPopover}
        </div>
      )}

      {!anyVisible && (
        <Card padding={6}>
          <EmptyState
            title="All sections hidden"
            actions={<Button variant="primary" label="Restore Defaults" onClick={resetSections} />}
          />
        </Card>
      )}

      {/* 1. Unified Hairline KPI Strip */}
      {showKpiStrip && (
        <div
          className={
            visibleKpiCells.length >= 2
              ? 'bys-stat-strip bys-stat-strip-has-lead'
              : 'bys-stat-strip'
          }
          style={
            {
              '--bys-kpi-cols': visibleKpiCells.length,
              '--bys-kpi-sub-cols': Math.max(1, visibleKpiCells.length - 1),
              '--bys-kpi-cols-tablet': Math.min(visibleKpiCells.length, 4),
              '--bys-kpi-cols-mobile': Math.min(visibleKpiCells.length, 2),
            } as React.CSSProperties
          }
        >
          {visibleKpiCells.map((cell, idx) => {
            const isLead = idx === 0;
            const content = (
              <>
                <div className="bys-stat-label">
                  {cell.tooltip ? (
                    <Tooltip content={cell.tooltip}>
                      <span className="bys-help-underline">{cell.label}</span>
                    </Tooltip>
                  ) : (
                    <span>{cell.label}</span>
                  )}
                  {cell.accent ? (
                    <StatusDot variant="success" label="Active breakouts" />
                  ) : cell.onClick ? (
                    <span className="bys-stat-action-chip" aria-hidden="true">
                      <ArrowUpRight size={13} strokeWidth={2} />
                    </span>
                  ) : (
                    isLead && <span className="bys-stat-tally-dot" aria-hidden="true" />
                  )}
                </div>
                <div className="bys-stat-value">
                  <RollingNumber
                    value={cell.value}
                    numericValue={cell.numericValue}
                    resetKey={`${contentType}|${dateRange}`}
                  />
                </div>
                <div className="bys-stat-sub">{cell.sub}</div>
              </>
            );
            const leadClass = isLead ? ' bys-stat-cell-lead' : '';
            return cell.onClick ? (
              <button
                key={cell.id}
                type="button"
                className={`bys-stat-cell bys-stat-cell-btn${leadClass}`}
                onClick={cell.onClick}
              >
                {content}
              </button>
            ) : (
              <div key={cell.id} className={`bys-stat-cell${leadClass}`}>
                {content}
              </div>
            );
          })}
        </div>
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
        <div className={isVisible('subscribers') && isVisible('ypp_progress') ? 'bys-grid-2' : undefined}>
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
        <div className={isVisible('chart_daily_views') && isVisible('chart_watch_hours') ? 'bys-grid-2' : undefined}>
          {isVisible('chart_daily_views') && (
            <Card padding={5} height="100%">
              <VStack gap={4} height="100%">
                <HStack hAlign="between" vAlign="start" gap={2} wrap="wrap">
                  <VStack gap={0.5}>
                    <Heading level={3} weight="semibold">
                      Daily Views
                    </Heading>
                    <Text type="supporting" color="secondary" size="xsm">
                      Aggregated across active filters
                    </Text>
                  </VStack>
                  {trends.length > 0 && (
                    <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                      Peak {formatCompactNumber(peakDay.views)} · Avg {formatCompactNumber(avgDaily)}/d
                    </Text>
                  )}
                </HStack>

                {trends.length === 0 ? (
                  <EmptyState isCompact title="No data" />
                ) : (
                  <div style={{ width: '100%', height: 215, marginTop: 'auto', color: CHART_TOKENS.primaryFill }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={trends} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id={viewsGradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="currentColor" stopOpacity={0.14} />
                            <stop offset="100%" stopColor="currentColor" stopOpacity={0.0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                        <XAxis
                          dataKey="date"
                          tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                          axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(val) => formatCompactNumber(Number(val))}
                          tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          width={46}
                        />
                        <RechartsTooltip
                          contentStyle={RECHARTS_TOOLTIP_STYLE}
                          itemStyle={RECHARTS_TOOLTIP_ITEM_STYLE}
                          labelStyle={RECHARTS_TOOLTIP_LABEL_STYLE}
                          formatter={(value: number) => [formatCompactNumber(value), 'Views']}
                        />
                        <Area
                          type="monotone"
                          dataKey="views"
                          stroke={CHART_TOKENS.primaryStroke}
                          strokeWidth={1.75}
                          fill={`url(#${viewsGradId})`}
                          isAnimationActive={!prefersReducedMotion && !chartsMounted}
                          animationDuration={320}
                          animationEasing="ease-out"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </VStack>
            </Card>
          )}

          {isVisible('chart_watch_hours') && (
            <Card padding={5} height="100%">
              <VStack gap={4} height="100%">
                <VStack gap={0.5}>
                  <Heading level={3} weight="semibold">
                    Daily Watch Hours
                  </Heading>
                  <Text type="supporting" color="secondary" size="xsm">
                    Daily watch-time distribution
                  </Text>
                </VStack>

                {trends.length === 0 ? (
                  <EmptyState isCompact title="No data" />
                ) : (
                  <div style={{ width: '100%', height: 215, marginTop: 'auto' }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={trends} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                        <XAxis
                          dataKey="date"
                          tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                          axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(val) => formatCompactNumber(Number(val))}
                          tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          width={42}
                        />
                        <RechartsTooltip
                          contentStyle={RECHARTS_TOOLTIP_STYLE}
                          itemStyle={RECHARTS_TOOLTIP_ITEM_STYLE}
                          labelStyle={RECHARTS_TOOLTIP_LABEL_STYLE}
                          cursor={{ fill: CHART_TOKENS.cursorFill }}
                          formatter={(value: number) => [`${Number(value).toFixed(1)}h`, 'Watch Hours']}
                        />
                        <Bar
                          dataKey="watch_time_hours"
                          name="Watch Hours"
                          fill={CHART_TOKENS.mutedBar}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={!prefersReducedMotion && !chartsMounted}
                          animationDuration={320}
                          animationEasing="ease-out"
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </VStack>
            </Card>
          )}
        </div>
      )}

      {/* 5. Live Watchlist & Top Outliers */}
      {showRowPerf && (
        <div className={isVisible('live_watchlist') && isVisible('top_performers') ? 'bys-grid-2' : undefined}>
          {isVisible('live_watchlist') && (
            <VelocityWatchlist
              videos={data?.live_watchlist ?? []}
              onSelectVideo={onSelectVideo}
              onPrefetchVideo={onPrefetchVideo}
            />
          )}

          {isVisible('top_performers') && (
            <Card padding={5} height="100%">
              <VStack gap={3} height="100%">
                <HStack hAlign="between" vAlign="center" gap={2}>
                  <Heading level={3} weight="semibold">
                    Top Outliers
                  </Heading>
                  <Text type="supporting" color="secondary" size="xsm">
                    Highest multiplier in window
                  </Text>
                </HStack>

                {topOutliers.length === 0 ? (
                  <EmptyState isCompact title="No videos" />
                ) : (
                  <div className="bys-list">
                    {topOutliers.map((v) => (
                      <button
                        key={v.video_id}
                        type="button"
                        className="bys-list-row-btn"
                        onClick={() => onSelectVideo(v.video_id)}
                        onMouseEnter={() => onPrefetchVideo?.(v.video_id)}
                        onFocus={() => onPrefetchVideo?.(v.video_id)}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="bys-truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>
                            {v.title}
                          </div>
                          <Text type="supporting" color="secondary" size="xsm">
                            {v.channel_name} · {v.content_type === 'short' ? 'Short' : 'Long-form'}
                          </Text>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div className="tabular-nums" style={{ fontSize: 13.5, fontWeight: 500 }}>
                            <RollingNumber value={formatCompactNumber(v.views)} numericValue={v.views} />
                          </div>
                          <HStack gap={1} vAlign="center" hAlign="end">
                            {v.status_badge === 'breakout' && <StatusDot variant="success" label="Breakout" />}
                            <Text
                              size="xsm"
                              weight="semibold"
                              hasTabularNumbers
                              className={v.status_badge === 'breakout' ? 'bys-text-success' : 'bys-text-secondary'}
                            >
                              {formatOutlier(v.outlier_score)}
                            </Text>
                          </HStack>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </VStack>
            </Card>
          )}
        </div>
      )}

      {/* 6. Queued Videos & Recent Comments */}
      {showRowOps && (
        <div className={isVisible('queued_videos') && isVisible('kpi_comments') ? 'bys-grid-2' : undefined}>
          {isVisible('queued_videos') && (
            <QueuedVideosWidget queueData={queueData} onNavigateQueue={onNavigateQueue} />
          )}

          {isVisible('kpi_comments') && (
            <Card padding={5} height="100%">
              <VStack gap={3} height="100%">
                <HStack hAlign="between" vAlign="center" gap={2}>
                  <VStack gap={0.5}>
                    <Heading level={3} weight="semibold">
                      Recent Comments
                    </Heading>
                    <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                      <RollingNumber
                        value={formatCompactNumber(kpis?.total_comments ?? 0)}
                        numericValue={kpis?.total_comments ?? 0}
                      />{' '}
                      total
                      {unheartedCount > 0 ? ` · ${unheartedCount} unhearted` : ''}
                    </Text>
                  </VStack>
                  <Button size="sm" variant="ghost" label="View all" onClick={onNavigateComments} />
                </HStack>

                {heartError && (
                  <Banner
                    status="error"
                    role="alert"
                    title={heartError}
                    isDismissable
                    onDismiss={() => setHeartError(null)}
                  />
                )}

                {shownComments.length === 0 ? (
                  <EmptyState
                    isCompact
                    title="No comments"
                    actions={
                      <Button size="sm" variant="secondary" label="Open Comments" onClick={onNavigateComments} />
                    }
                  />
                ) : (
                  <div className="bys-list">
                    {shownComments.map((c) => {
                      const busy = heartBusyIds.has(c.comment_id);
                      return (
                        <div key={c.comment_id} className="bys-list-row" style={{ alignItems: 'flex-start' }}>
                          <HStack gap={3} vAlign="start" style={{ minWidth: 0, flex: 1 }}>
                            <Avatar
                              src={c.author_avatar_url ?? undefined}
                              name={c.author_name}
                              size="sm"
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <HStack gap={1.5} vAlign="center">
                                <Text size="sm" weight="semibold" maxLines={1}>
                                  {c.author_name}
                                </Text>
                                {c.published_text && (
                                  <Text type="supporting" color="secondary" size="xsm">
                                    · {c.published_text}
                                  </Text>
                                )}
                              </HStack>
                              <p
                                className="bys-line-clamp-2"
                                style={{
                                  margin: '2px 0 0',
                                  fontSize: 13,
                                  lineHeight: 1.45,
                                  color: 'var(--color-text-secondary)',
                                }}
                              >
                                {c.text}
                              </p>
                            </div>
                          </HStack>

                          <IconButton
                            size="sm"
                            variant="ghost"
                            isDisabled={busy}
                            label={c.is_hearted ? 'Remove Creator Heart' : 'Give Creator Heart'}
                            tooltip={c.is_hearted ? 'Remove Creator Heart' : 'Give Creator Heart'}
                            icon={
                              <Heart
                                size={14}
                                className={
                                  c.is_hearted && poppedHeartIds.has(c.comment_id)
                                    ? 'bys-heart-pop'
                                    : undefined
                                }
                                onAnimationEnd={() => clearPoppedHeart(c.comment_id)}
                                fill={c.is_hearted ? 'var(--color-error)' : 'none'}
                                color={c.is_hearted ? 'var(--color-error)' : 'var(--color-icon-secondary)'}
                              />
                            }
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
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </VStack>
            </Card>
          )}
        </div>
      )}
      {breakdownPopup.shouldRender && (() => {
        const breakdownSubtitle =
          breakdown.length > 0
            ? `${formatSignedExact(totalViews24h)} views across ${breakdown.length} video${breakdown.length === 1 ? '' : 's'}`
            : 'Last 24 hours';

        const driverColors = [
          'var(--color-success)',
          'var(--color-warning)',
          'var(--color-info)',
          'var(--taste-bar-muted, var(--color-border-emphasized))',
        ];
        const topSegments = breakdown.slice(0, 3).map((item, idx) => ({
          key: item.video_id,
          pct: Math.max(0, item.share_pct),
          color: driverColors[idx],
          label: item.title,
        }));
        const topPctSum = topSegments.reduce((acc, seg) => acc + seg.pct, 0);
        const restPct = Math.max(0, 100 - topPctSum);

        return (
          <div
            className="bys-popup-backdrop"
            data-state={breakdownPopup.state}
            onClick={() => setBreakdownOpen(false)}
            role="presentation"
          >
            <div
              className="bys-popup-dialog"
              data-state={breakdownPopup.state}
              role="dialog"
              aria-modal="true"
              aria-label="Views (24h) Breakdown"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bys-popup-header">
                <div style={{ minWidth: 0 }}>
                  <div className="bys-popup-title">Views (24h) Breakdown</div>
                  <div className="bys-popup-sub mono">{breakdownSubtitle}</div>
                </div>
                <IconButton
                  size="sm"
                  variant="ghost"
                  label="Close"
                  icon={<X size={16} />}
                  onClick={() => setBreakdownOpen(false)}
                />
              </div>

              {breakdown.length > 0 && (
                <div className="bys-breakdown-share-wrap" aria-hidden="true">
                  <div className="bys-breakdown-share-strip">
                    {topSegments.map((seg) => (
                      <div
                        key={seg.key}
                        className="bys-breakdown-share-seg"
                        style={{
                          width: `${Math.max(seg.pct, 1.5)}%`,
                          backgroundColor: seg.color,
                        }}
                      />
                    ))}
                    {restPct > 0.5 && (
                      <div
                        className="bys-breakdown-share-seg"
                        style={{
                          width: `${restPct}%`,
                          backgroundColor: driverColors[3],
                        }}
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="bys-popup-body">
                {breakdown.length === 0 ? (
                  <EmptyState isCompact title="No 24h views" />
                ) : (
                  <div className="bys-breakdown-cards">
                    {breakdown.map((item, idx) => {
                      const thumbSrc = toCompactThumbnailUrl(
                        item.thumbnail_url,
                        item.video_id,
                        item.platform,
                      );
                      const barColor =
                        idx < 3 ? driverColors[idx] : 'var(--color-border-emphasized)';
                      const barWidth = Math.min(100, Math.max(item.share_pct, 2));
                      return (
                        <button
                          key={item.video_id}
                          type="button"
                          className="bys-breakdown-card"
                          onClick={() => {
                            setBreakdownOpen(false);
                            onSelectVideo(item.video_id);
                          }}
                          onMouseEnter={() => onPrefetchVideo?.(item.video_id)}
                        >
                          <div className="bys-breakdown-card-row">
                            {thumbSrc ? (
                              <img
                                src={thumbSrc}
                                alt=""
                                width={84}
                                height={47}
                                decoding="async"
                                className="bys-breakdown-thumb"
                              />
                            ) : (
                              <div className="bys-breakdown-thumb" aria-hidden="true" />
                            )}
                            <div className="bys-breakdown-card-info">
                              <div className="bys-breakdown-card-title">{item.title}</div>
                              <div className="bys-breakdown-card-date mono">
                                {formatShortDate(item.published_at)}
                              </div>
                            </div>
                            <div className="bys-breakdown-card-metrics">
                              <div className="bys-breakdown-card-views mono bys-text-success">
                                {formatSignedExact(item.views_gained_24h)}
                              </div>
                              <div className="bys-breakdown-card-pct mono">
                                {formatPercent(item.share_pct, 1)}
                              </div>
                            </div>
                          </div>
                          <div className="bys-breakdown-card-bar" aria-hidden="true">
                            <span
                              style={{
                                width: `${barWidth}%`,
                                backgroundColor: barColor,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </VStack>
  );
});
