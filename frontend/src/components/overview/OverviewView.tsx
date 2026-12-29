import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Avatar,
  Button,
  Card,
  Divider,
  EmptyState,
  Heading,
  HStack,
  IconButton,
  Popover,
  Skeleton,
  StatusDot,
  Switch,
  Text,
  Tooltip,
  VStack,
} from '../../ui';
import { ArrowUpRight, ExternalLink, Heart, SlidersHorizontal } from 'lucide-react';
import type {
  CommentItem,
  ContentFilter,
  DailyTrendPoint,
  DateRangeFilter,
  MonetizationResponse,
  OverviewResponse,
  OverviewWidgetConfig,
  PlatformFilter,
  QueueFeedResponse,
  VideoRow,
} from '../../api/types';
import {
  useOverviewLayout,
  useSaveOverviewLayout,
  useSettings,
} from '../../hooks/useDashboardData';
import { useAnimatedOpen } from '../../hooks/useAnimatedOpen';
import { RollingNumber } from '../common/RollingNumber';
import { LiveDeltaChip, LiveSweep, useLiveMetricTick } from '../common/LiveMetric';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import { CHART_TOKENS } from '../../theme';
import { StudioAreaChart, StudioBarChart } from '../charts/CanvasCharts';
import {
  formatCompactNumber,
  formatDuration,
  formatOutlier,
  formatPercent,
  formatSignedCompact,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';
import { getContentTypeLabel, getPlatformOpenLabel, getStudioCommentUrl } from '../../utils/studioLinks';
import { PlatformBadge } from '../common/PlatformBadge';
import { useMobileFilterSlot } from '../layout/MobileFilterSlotContext';
import type { KpiPopupId } from './KpiDetailPopup';
import { QueuedVideosWidget } from './QueuedVideosWidget';

const LazyKpiDetailPopup = lazy(() =>
  import('./KpiDetailPopup').then((m) => ({ default: m.KpiDetailPopup })),
);
import { SubscriberWidget } from './SubscriberWidget';
import { UploadPulseWidget } from './UploadPulseWidget';
import { VelocityWatchlist } from './VelocityWatchlist';
import { VideoScoreboardWidget } from './VideoScoreboardWidget';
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
  platform: PlatformFilter;
  connectedPlatforms?: Set<string>;
  onChangePlatform?: (p: PlatformFilter) => void;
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
  { id: 'video_scoreboard', label: 'Video Scoreboard' },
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
  { id: 'kpi_metric_subs_gained', label: 'Subscribers' },
  { id: 'kpi_metric_hook', label: 'Avg CTR / VVSA' },
  { id: 'kpi_metric_retention', label: 'Retention' },
  { id: 'kpi_metric_breakouts', label: 'Breakouts' },
];

const ALL_LAYOUT_SPECS: SectionSpec[] = [...CURATED_SECTIONS, ...KPI_METRIC_SPECS];
const DEFAULT_HIDDEN_SECTIONS = new Set(['chart_daily_views', 'chart_watch_hours']);

const TopOutlierRow: React.FC<{
  video: VideoRow;
  showPlatformBadge?: boolean;
  onSelectVideo: (videoId: string) => void;
  onPrefetchVideo?: (videoId: string) => void;
}> = React.memo(({ video: v, showPlatformBadge, onSelectVideo, onPrefetchVideo }) => {
  const tick = useLiveMetricTick(
    { kind: 'video', videoId: v.video_id, field: 'views' },
    v.views,
  );
  return (
    <button
      type="button"
      className="bys-list-row-btn bys-live-container"
      onClick={() => onSelectVideo(v.video_id)}
      onMouseEnter={() => onPrefetchVideo?.(v.video_id)}
      onFocus={() => onPrefetchVideo?.(v.video_id)}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="bys-truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>
          {v.title}
        </div>
        <HStack gap={1.5} vAlign="center">
          {showPlatformBadge && <PlatformBadge platform={v.platform} compact />}
          <Text type="supporting" color="secondary" size="xsm">
            {v.channel_name} · {getContentTypeLabel(v.content_type, v.platform)}
          </Text>
        </HStack>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0 }}>
        <div
          className="tabular-nums"
          style={{
            fontSize: 13.5,
            fontWeight: 500,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            justifyContent: 'flex-end',
          }}
        >
          <LiveDeltaChip delta={tick.delta} deltaKey={tick.deltaKey} />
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
      <LiveSweep sweepKey={tick.sweepKey} />
    </button>
  );
});

TopOutlierRow.displayName = 'TopOutlierRow';

export const OverviewView: React.FC<OverviewViewProps> = React.memo(({
  data,
  monetizationData,
  queueData,
  videos,
  comments,
  loading,
  videosLoading,
  monetizationLoading,
  platform,
  connectedPlatforms,
  onChangePlatform,
  contentType,
  dateRange,
  onSelectVideo,
  onPrefetchVideo,
  onNavigateComments,
  onNavigateQueue,
}) => {
  const isMobile = useIsMobile();
  const mobileFilterSlot = useMobileFilterSlot();
  const shouldFade = useLoadedFade(loading && !data);
  const layoutQuery = useOverviewLayout();
  const saveLayout = useSaveOverviewLayout();
  const settingsQuery = useSettings();
  const totalViewsTick = useLiveMetricTick(
    { kind: 'total_views' },
    data?.kpis?.total_views ?? 0,
  );
  const views24hTick = useLiveMetricTick(
    { kind: 'total_views' },
    data?.kpis?.views_last_24h ?? 0,
  );
  const subscribersTick = useLiveMetricTick(
    { kind: 'subscribers' },
    data?.kpis?.total_subscribers,
  );

  const [activeKpiPopup, setActiveKpiPopup] = useState<KpiPopupId | null>(null);
  const lastActiveKpiRef = useRef<KpiPopupId | null>(null);
  const triggerElRef = useRef<HTMLElement | null>(null);
  if (activeKpiPopup) {
    lastActiveKpiRef.current = activeKpiPopup;
  }
  const kpiPopup = useAnimatedOpen(activeKpiPopup !== null, 180);
  useBodyScrollLock(kpiPopup.shouldRender);

  const openKpiPopup = (id: KpiPopupId) => {
    if (document.activeElement instanceof HTMLElement) {
      triggerElRef.current = document.activeElement;
    }
    setActiveKpiPopup(id);
  };

  const closeKpiPopup = () => {
    setActiveKpiPopup(null);
    const el = triggerElRef.current;
    triggerElRef.current = null;
    if (el && el.isConnected) {
      requestAnimationFrame(() => el.focus());
    }
  };

  useEffect(() => {
    if (!activeKpiPopup) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeKpiPopup();
      }
    };
    const onDismiss = () => setActiveKpiPopup(null);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('bys:dismiss-overlays', onDismiss);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('bys:dismiss-overlays', onDismiss);
    };
  }, [activeKpiPopup]);

  const visibilityMap = useMemo(() => {
    const saved = layoutQuery.data?.widgets ?? [];
    const savedById = new Map(saved.map((w) => [w.id, w.visible]));
    const result = new Map<string, boolean>();
    for (const sec of ALL_LAYOUT_SPECS) {
      result.set(sec.id, savedById.get(sec.id) ?? !DEFAULT_HIDDEN_SECTIONS.has(sec.id));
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
        visible:
          sec.id in overrides
            ? overrides[sec.id]
            : (visibilityMap.get(sec.id) ?? !DEFAULT_HIDDEN_SECTIONS.has(sec.id)),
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
          visible: !DEFAULT_HIDDEN_SECTIONS.has(sec.id),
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
  const isSocialOnly = platform === 'tiktok' || platform === 'instagram';
  const isMixedAll = platform === 'all' && (connectedPlatforms?.size ?? 0) >= 2;
  const platformBreakdown = kpis?.platform_breakdown ?? [];
  const showPlatformBreakdown = platform === 'all' && platformBreakdown.length >= 2;
  const showYppWidget = isVisible('ypp_progress') && !isSocialOnly;
  const audienceLabel = isSocialOnly ? 'Followers' : isMixedAll ? 'Audience' : 'Subscribers';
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
  const hasCustomVisibility = ALL_LAYOUT_SPECS.some(
    (s) => isVisible(s.id) !== !DEFAULT_HIDDEN_SECTIONS.has(s.id),
  );
  const anyVisible = hiddenSectionCount < CURATED_SECTIONS.length;

  const kpiCells: Array<{
    id: KpiPopupId;
    label: string;
    value: string;
    numericValue?: number | null;
    sub: string;
    tooltip?: string;
    accent?: boolean;
    onClick?: () => void;
  }> = [
    {
      id: 'kpi_metric_views',
      label: 'Views',
      value: formatCompactNumber(kpis?.total_views ?? 0),
      numericValue: kpis?.total_views ?? 0,
      sub: `${kpis?.video_count ?? 0} videos in window`,
      tooltip: undefined,
      onClick: () => setActiveKpiPopup('kpi_metric_views'),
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
      onClick: () => setActiveKpiPopup('kpi_metric_views_24h'),
    },
    isSocialOnly && (kpis?.total_watch_hours ?? 0) === 0
      ? {
          id: 'kpi_metric_watch_hours',
          label: 'Comments',
          value: formatCompactNumber(kpis?.total_comments ?? 0),
          numericValue: kpis?.total_comments ?? 0,
          sub: 'Total comments',
          tooltip: METRIC_TOOLTIPS.comments,
        }
      : {
          id: 'kpi_metric_watch_hours',
          label: 'Watch Hours',
          value: formatCompactNumber(kpis?.total_watch_hours ?? 0),
          numericValue: kpis?.total_watch_hours ?? 0,
          sub: 'Total watch time',
          tooltip: METRIC_TOOLTIPS.watchHours,
          onClick: () => setActiveKpiPopup('kpi_metric_watch_hours'),
        },
    {
      id: 'kpi_metric_subs_gained',
      label: audienceLabel,
      value: formatCompactNumber(kpis?.total_subscribers),
      numericValue: kpis?.total_subscribers ?? null,
      sub: `${formatSignedCompact(kpis?.total_subs_gained ?? 0)} ${(kpis?.total_subs_gained ?? 0) < 0 ? 'net' : 'gained'}`,
      tooltip: `Total ${audienceLabel.toLowerCase()} and net gained in the selected window`,
      onClick: () => setActiveKpiPopup('kpi_metric_subs_gained'),
    },
    isSocialOnly
      ? {
          id: 'kpi_metric_hook',
          label: 'Shares & Saves',
          value: formatCompactNumber((kpis?.total_shares ?? 0) + (kpis?.total_saves ?? 0)),
          numericValue: (kpis?.total_shares ?? 0) + (kpis?.total_saves ?? 0),
          sub: `${formatCompactNumber(kpis?.total_shares ?? 0)} shares · ${formatCompactNumber(kpis?.total_saves ?? 0)} saves`,
          tooltip: 'Combined shares and saves across posts and videos',
        }
      : {
          id: 'kpi_metric_hook',
          label: isLong ? 'Avg CTR' : 'Avg VVSA',
          value: formatPercent(hookVal),
          numericValue: hookVal ?? null,
          sub: isLong ? 'Impressions CTR' : 'Viewed vs swiped',
          tooltip: hookTooltip,
          onClick: () => setActiveKpiPopup('kpi_metric_hook'),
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
      onClick: () => setActiveKpiPopup('kpi_metric_retention'),
    },
    {
      id: 'kpi_metric_breakouts',
      label: 'Breakouts',
      value: String(kpis?.breakout_count ?? 0),
      numericValue: kpis?.breakout_count ?? 0,
      sub: 'Above outlier median',
      tooltip: METRIC_TOOLTIPS.breakouts,
      accent: (kpis?.breakout_count ?? 0) > 0,
      onClick: () => setActiveKpiPopup('kpi_metric_breakouts'),
    },
  ];
  const visibleKpiCells = kpiCells.filter((cell) => isVisible(cell.id));
  const showKpiStrip = isVisible('kpi_views') && visibleKpiCells.length > 0;

  const showRowGrowth = isVisible('subscribers') || showYppWidget;
  const showRowTrends = isVisible('chart_daily_views') || isVisible('chart_watch_hours');
  const showRowPerf = isVisible('live_watchlist') || isVisible('top_performers');
  const showRowOps = isVisible('queued_videos') || isVisible('kpi_comments');

  const sectionsLabel = !hasCustomVisibility
    ? 'Sections'
    : hiddenSectionCount > 0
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
            const liveTick =
              cell.id === 'kpi_metric_views'
                ? totalViewsTick
                : cell.id === 'kpi_metric_views_24h'
                  ? views24hTick
                  : cell.id === 'kpi_metric_subs_gained'
                    ? subscribersTick
                    : null;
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
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {cell.accent && <StatusDot variant="success" label="Active breakouts" />}
                    {cell.onClick ? (
                      <span className="bys-stat-action-chip" aria-hidden="true">
                        <ArrowUpRight size={13} strokeWidth={2} />
                      </span>
                    ) : (
                      isLead && <span className="bys-stat-tally-dot" aria-hidden="true" />
                    )}
                  </span>
                </div>
                <div className="bys-stat-value" style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
                  <RollingNumber
                    value={cell.value}
                    numericValue={cell.numericValue}
                    resetKey={`${contentType}|${dateRange}`}
                  />
                  {liveTick && (
                    <LiveDeltaChip
                      delta={liveTick.delta}
                      deltaKey={liveTick.deltaKey}
                    />
                  )}
                </div>
                <div className="bys-stat-sub">{cell.sub}</div>
                {liveTick && <LiveSweep sweepKey={liveTick.sweepKey} />}
              </>
            );
            const leadClass = isLead ? ' bys-stat-cell-lead' : '';
            return cell.onClick ? (
              <button
                key={cell.id}
                type="button"
                className={`bys-stat-cell bys-stat-cell-btn${leadClass}`}
                aria-haspopup="dialog"
                onClick={() => openKpiPopup(cell.id)}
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

      {/* 1b. Platform Breakdown Strip (mixed multi-platform All view) */}
      {showPlatformBreakdown && (
        <div
          className="bys-stat-strip"
          style={
            {
              '--bys-kpi-cols': platformBreakdown.length,
              '--bys-kpi-cols-tablet': platformBreakdown.length,
              '--bys-kpi-cols-mobile': Math.min(platformBreakdown.length, 2),
            } as React.CSSProperties
          }
        >
          {platformBreakdown.map((item) => (
            <button
              key={item.platform}
              type="button"
              className="bys-stat-cell bys-stat-cell-btn"
              onClick={() => onChangePlatform?.(item.platform)}
            >
              <div className="bys-stat-label">
                <PlatformBadge platform={item.platform} compact />
                <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                  {item.video_count} clips
                </Text>
              </div>
              <div className="bys-stat-value">
                <RollingNumber
                  value={formatCompactNumber(item.total_views)}
                  numericValue={item.total_views}
                  resetKey={dateRange}
                />
              </div>
              <div className="bys-stat-sub">
                {formatCompactNumber(item.subscribers)}{' '}
                {item.platform === 'youtube' ? 'subs' : 'followers'}
              </div>
            </button>
          ))}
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

      {/* 2b. Video Scoreboard */}
      {isVisible('video_scoreboard') && (
        <VideoScoreboardWidget
          videos={videos}
          streak={data?.scoreboard_streak}
          loading={Boolean(videosLoading && videos.length === 0)}
          onSelectVideo={onSelectVideo}
          onPrefetchVideo={onPrefetchVideo}
        />
      )}

      {/* 3. Growth & Monetization */}
      {showRowGrowth && (
        <div className={isVisible('subscribers') && showYppWidget ? 'bys-grid-2' : undefined}>
          {isVisible('subscribers') && (
            <SubscriberWidget
              totalSubscribers={kpis?.total_subscribers}
              subsGained={kpis?.total_subs_gained ?? 0}
              dateRange={dateRange}
              trends={trends}
              audienceLabel={audienceLabel}
            />
          )}
          {showYppWidget && (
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
                  <div style={{ width: '100%', height: 215, marginTop: 'auto' }}>
                    <StudioAreaChart<DailyTrendPoint>
                      data={trends}
                      height={215}
                      xKey="date"
                      yKey="views"
                      stroke={CHART_TOKENS.primaryStroke}
                      fillColor={CHART_TOKENS.primaryFill}
                      yTickFormatter={(val) => formatCompactNumber(val)}
                      renderTooltip={(row) => (
                        <div>
                          <div style={{ color: 'var(--color-text-secondary)', fontWeight: 500, marginBottom: 2 }}>
                            {row.date}
                          </div>
                          <div className="tabular-nums">Views: {formatCompactNumber(row.views)}</div>
                        </div>
                      )}
                      ariaLabel="Daily Views"
                    />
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
                    <StudioBarChart<DailyTrendPoint>
                      data={trends}
                      height={215}
                      xKey="date"
                      yTickFormatter={(val) => formatCompactNumber(val)}
                      series={[
                        {
                          dataKey: 'watch_time_hours',
                          name: 'Watch Hours',
                          color: CHART_TOKENS.mutedBar,
                          radius: 3,
                        },
                      ]}
                      renderTooltip={(row) => (
                        <div>
                          <div style={{ color: 'var(--color-text-secondary)', fontWeight: 500, marginBottom: 2 }}>
                            {row.date}
                          </div>
                          <div className="tabular-nums">
                            Watch Hours: {Number(row.watch_time_hours).toFixed(1)}h
                          </div>
                        </div>
                      )}
                      ariaLabel="Daily Watch Hours"
                    />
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
                      <TopOutlierRow
                        key={v.video_id}
                        video={v}
                        showPlatformBadge={isMixedAll || isSocialOnly}
                        onSelectVideo={onSelectVideo}
                        onPrefetchVideo={onPrefetchVideo}
                      />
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
                    {shownComments.map((c) => (
                        <div key={c.comment_id} className="bys-list-row" style={{ alignItems: 'flex-start' }}>
                          <HStack gap={3} vAlign="start" style={{ minWidth: 0, flex: 1 }}>
                            <Avatar
                              src={c.author_avatar_url ?? undefined}
                              name={c.author_name}
                              size="sm"
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <HStack gap={1.5} vAlign="center">
                                {(isMixedAll || isSocialOnly) && c.platform && (
                                  <PlatformBadge platform={c.platform} compact />
                                )}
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

                          <HStack gap={1.5} vAlign="center">
                            {c.is_hearted && (
                              <Heart
                                size={13}
                                fill="var(--color-error)"
                                color="var(--color-error)"
                                aria-label="Hearted"
                              />
                            )}
                            <IconButton
                              size="sm"
                              variant="ghost"
                              label={`Open on ${getPlatformOpenLabel(c.platform)}`}
                              tooltip={
                                c.platform && c.platform !== 'youtube'
                                  ? `Open on ${getPlatformOpenLabel(c.platform)}`
                                  : 'Open in YouTube Studio to heart or reply'
                              }
                              icon={<ExternalLink size={14} />}
                              href={getStudioCommentUrl(c.video_id, c.platform)}
                              target="_blank"
                              rel="noopener noreferrer"
                            />
                          </HStack>
                        </div>
                    ))}
                  </div>
                )}
              </VStack>
            </Card>
          )}
        </div>
      )}
      {kpiPopup.shouldRender && (
        <Suspense fallback={null}>
          <LazyKpiDetailPopup
            activeId={activeKpiPopup ?? lastActiveKpiRef.current}
            state={kpiPopup.state}
            onClose={closeKpiPopup}
            onSelectVideo={onSelectVideo}
            data={data}
            videos={videos}
            monetizationData={monetizationData}
            contentType={contentType}
            audienceLabel={audienceLabel}
            breakoutThreshold={settingsQuery.data?.outlier_breakout_threshold ?? 1.8}
          />
        </Suspense>
      )}
    </VStack>
  );
});
