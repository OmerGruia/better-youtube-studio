import React, { useEffect, useId, useMemo, useRef } from 'react';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { IconButton } from '@astryxdesign/core/IconButton';
import { X } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ContentFilter,
  MonetizationResponse,
  OverviewResponse,
  VideoRow,
} from '../../api/types';
import {
  CHART_TOKENS,
  RECHARTS_TOOLTIP_ITEM_STYLE,
  RECHARTS_TOOLTIP_LABEL_STYLE,
  RECHARTS_TOOLTIP_STYLE,
} from '../../theme';
import {
  formatCompactNumber,
  formatDuration,
  formatExactNumber,
  formatOutlier,
  formatPercent,
  formatShortDate,
  formatSignedCompact,
  formatSignedExact,
  toCompactThumbnailUrl,
} from '../../utils/format';

export type KpiPopupId =
  | 'kpi_metric_views'
  | 'kpi_metric_views_24h'
  | 'kpi_metric_watch_hours'
  | 'kpi_metric_subs_gained'
  | 'kpi_metric_hook'
  | 'kpi_metric_retention'
  | 'kpi_metric_breakouts';

export interface KpiDetailPopupProps {
  activeId: KpiPopupId | null;
  state: 'open' | 'closing';
  onClose: () => void;
  onSelectVideo: (videoId: string) => void;
  data: OverviewResponse | undefined;
  videos: VideoRow[];
  monetizationData: MonetizationResponse | undefined;
  contentType: ContentFilter;
  breakoutThreshold?: number;
  prefersReducedMotion: boolean;
}

export interface HookScatterPoint {
  video_id: string;
  title: string;
  published_at: string | null;
  hookPct: number;
  views: number;
  status_badge: VideoRow['status_badge'];
}

export interface RetentionScatterPoint {
  video_id: string;
  title: string;
  published_at: string | null;
  duration_seconds: number;
  avg_pct_viewed: number;
  avd_seconds: number | null;
  views: number;
  status_badge: VideoRow['status_badge'];
}

export interface OutlierScatterPoint {
  index: number;
  video_id: string;
  title: string;
  published_at: string | null;
  shortDate: string;
  outlier_score: number;
  views: number;
  status_badge: VideoRow['status_badge'];
}

export interface BreakoutDnaGroup {
  count: number;
  avgHookPct: number | null;
  avgRetentionPct: number | null;
  avgDurationSeconds: number | null;
}

export interface BreakoutDnaResult {
  breakouts: BreakoutDnaGroup;
  rest: BreakoutDnaGroup;
}

function meanOf(values: Array<number | null | undefined>): number | null {
  let sum = 0;
  let count = 0;
  for (const v of values) {
    if (v != null && Number.isFinite(v)) {
      sum += v;
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function formatAxisDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total}s`;
  return formatDuration(total);
}

function formatAxisShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function statusColor(badge: VideoRow['status_badge'], normalColor: string): string {
  if (badge === 'breakout') return CHART_TOKENS.success;
  if (badge === 'flatlined') return CHART_TOKENS.error;
  return normalColor;
}

export function buildHookScatterData(
  videos: VideoRow[],
  contentType: ContentFilter,
  minViews: number,
): { points: HookScatterPoint[]; excludedLowViewCount: number } {
  const isLong = contentType === 'long_form';
  const points: HookScatterPoint[] = [];
  let excludedLowViewCount = 0;

  for (const v of videos) {
    if (minViews > 0 && v.views < minViews) {
      excludedLowViewCount += 1;
      continue;
    }
    const raw = isLong ? v.ctr_pct : v.viewed_pct;
    if (raw == null || !Number.isFinite(raw)) continue;
    points.push({
      video_id: v.video_id,
      title: v.title,
      published_at: v.published_at,
      hookPct: raw,
      views: v.views,
      status_badge: v.status_badge,
    });
  }

  return { points, excludedLowViewCount };
}

export function buildRetentionScatterData(
  videos: VideoRow[],
  minViews: number,
): { points: RetentionScatterPoint[]; excludedLowViewCount: number } {
  const points: RetentionScatterPoint[] = [];
  let excludedLowViewCount = 0;

  for (const v of videos) {
    if (minViews > 0 && v.views < minViews) {
      excludedLowViewCount += 1;
      continue;
    }
    if (
      v.avg_pct_viewed == null ||
      !Number.isFinite(v.avg_pct_viewed) ||
      v.duration_seconds == null ||
      !Number.isFinite(v.duration_seconds)
    ) {
      continue;
    }
    points.push({
      video_id: v.video_id,
      title: v.title,
      published_at: v.published_at,
      duration_seconds: v.duration_seconds,
      avg_pct_viewed: v.avg_pct_viewed,
      avd_seconds: v.avd_seconds,
      views: v.views,
      status_badge: v.status_badge,
    });
  }

  return { points, excludedLowViewCount };
}

export function buildOutlierDistributionData(videos: VideoRow[]): OutlierScatterPoint[] {
  const withScore = videos.filter(
    (v): v is VideoRow & { outlier_score: number } =>
      v.outlier_score != null && Number.isFinite(v.outlier_score),
  );

  const sorted = [...withScore].sort((a, b) => {
    const ta = a.published_at ? Date.parse(a.published_at) : 0;
    const tb = b.published_at ? Date.parse(b.published_at) : 0;
    const na = Number.isNaN(ta) ? 0 : ta;
    const nb = Number.isNaN(tb) ? 0 : tb;
    return na - nb;
  });

  return sorted.map((v, index) => ({
    index,
    video_id: v.video_id,
    title: v.title,
    published_at: v.published_at,
    shortDate: formatAxisShortDate(v.published_at),
    outlier_score: v.outlier_score,
    views: v.views,
    status_badge: v.status_badge,
  }));
}

export function computeBreakoutDna(
  videos: VideoRow[],
  contentType: ContentFilter,
  minRateViews = 0,
): BreakoutDnaResult {
  const isLong = contentType === 'long_form';
  const breakouts: VideoRow[] = [];
  const rest: VideoRow[] = [];

  for (const v of videos) {
    if (v.status_badge === 'breakout') {
      breakouts.push(v);
    } else {
      rest.push(v);
    }
  }

  const summarize = (group: VideoRow[]): BreakoutDnaGroup => {
    const rateGroup = minRateViews > 0 ? group.filter((v) => v.views >= minRateViews) : group;
    return {
      count: group.length,
      avgHookPct: meanOf(rateGroup.map((v) => (isLong ? v.ctr_pct : v.viewed_pct))),
      avgRetentionPct: meanOf(rateGroup.map((v) => v.avg_pct_viewed)),
      avgDurationSeconds: meanOf(group.map((v) => v.duration_seconds)),
    };
  };

  return {
    breakouts: summarize(breakouts),
    rest: summarize(rest),
  };
}

function extractScatterPayload<T>(node: unknown): T | null {
  if (!node || typeof node !== 'object') return null;
  const rec = node as { payload?: T };
  return (rec.payload ?? node) as T;
}

export const KpiDetailPopup: React.FC<KpiDetailPopupProps> = ({
  activeId,
  state,
  onClose,
  onSelectVideo,
  data,
  videos,
  monetizationData,
  contentType,
  breakoutThreshold = 1.8,
  prefersReducedMotion,
}) => {
  const viewsGradId = `bysPopupViewsFill-${useId().replace(/:/g, '')}`;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const kpis = data?.kpis;
  const trends = data?.daily_trends ?? [];
  const breakdown = data?.views_24h_breakdown ?? [];
  const totalViews24h = kpis?.views_last_24h ?? 0;
  const minRateViews = kpis?.rate_metrics_min_views ?? 100;
  const isLong = contentType === 'long_form';

  useEffect(() => {
    if (state === 'open') {
      dialogRef.current?.focus();
    }
  }, [state, activeId]);

  const hookData = useMemo(
    () => buildHookScatterData(videos, contentType, minRateViews),
    [videos, contentType, minRateViews],
  );
  const retData = useMemo(
    () => buildRetentionScatterData(videos, minRateViews),
    [videos, minRateViews],
  );
  const outlierPoints = useMemo(() => buildOutlierDistributionData(videos), [videos]);
  const dna = useMemo(
    () => computeBreakoutDna(videos, contentType, minRateViews),
    [videos, contentType, minRateViews],
  );

  if (!activeId) return null;

  const openVideo = (videoId: string) => {
    onClose();
    onSelectVideo(videoId);
  };

  let title = '';
  let subtitle = '';
  let body: React.ReactNode = null;
  let extraHeader: React.ReactNode = null;

  if (activeId === 'kpi_metric_views') {
    title = 'Views Breakdown';
    const videoCount = kpis?.video_count ?? videos.length;
    subtitle = `${formatExactNumber(kpis?.total_views ?? 0)} views across ${videoCount} video${videoCount === 1 ? '' : 's'}`;

    const peakDay = trends.reduce(
      (best, cur) => (cur.views > best.views ? cur : best),
      { date: '—', views: 0 },
    );
    const seededCount = videos.filter((v) => v.views >= minRateViews).length;
    const seedingPct = videos.length > 0 ? Math.round((seededCount / videos.length) * 100) : 0;
    const videoViews = videos.map((v) => v.views);
    const medianViews = medianOf(videoViews);
    const avgViews =
      videos.length > 0
        ? Math.round(videos.reduce((acc, v) => acc + v.views, 0) / videos.length)
        : null;

    const showFormatSplit =
      (kpis?.shorts_count ?? 0) > 0 && (kpis?.long_form_count ?? 0) > 0;
    const shortsViews = videos
      .filter((v) => v.content_type === 'short')
      .reduce((acc, v) => acc + v.views, 0);
    const longViews = videos
      .filter((v) => v.content_type === 'long_form')
      .reduce((acc, v) => acc + v.views, 0);
    const splitTotal = shortsViews + longViews;
    const shortsShare = splitTotal > 0 ? (shortsViews / splitTotal) * 100 : 0;
    const longShare = splitTotal > 0 ? (longViews / splitTotal) * 100 : 0;

    body = (
      <>
        <div className="bys-popup-kpi-strip">
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Peak Day</div>
            <div className="bys-popup-kpi-value mono">
              {peakDay.views > 0 ? formatCompactNumber(peakDay.views) : '—'}
            </div>
            <div className="bys-popup-kpi-sub mono">{peakDay.views > 0 ? peakDay.date : '—'}</div>
          </div>
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">
              Seeding Rate ≥{formatCompactNumber(minRateViews)}v
            </div>
            <div className="bys-popup-kpi-value mono">
              {videos.length > 0 ? `${seededCount}/${videos.length} · ${seedingPct}%` : '—'}
            </div>
            <div className="bys-popup-kpi-sub">Qualified videos</div>
          </div>
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Median / Avg</div>
            <div className="bys-popup-kpi-value mono">
              {formatCompactNumber(medianViews)} / {formatCompactNumber(avgViews)}
            </div>
            <div className="bys-popup-kpi-sub">Views per video</div>
          </div>
        </div>

        {trends.length === 0 ? (
          <EmptyState isCompact title="No daily views data" />
        ) : (
          <div
            className="bys-popup-chart-wrap"
            style={{ height: 210, color: CHART_TOKENS.primaryFill }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trends} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={viewsGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity={0.18} />
                    <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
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
                  formatter={(value: number) => [formatExactNumber(value), 'Views']}
                />
                <Area
                  type="monotone"
                  dataKey="views"
                  stroke={CHART_TOKENS.primaryStroke}
                  strokeWidth={1.75}
                  fill={`url(#${viewsGradId})`}
                  isAnimationActive={!prefersReducedMotion}
                  animationDuration={280}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}

        {showFormatSplit && splitTotal > 0 && (
          <div className="bys-popup-ypp-wrap">
            <div className="bys-popup-ypp-head">
              <span>Shorts vs Long-Form Views</span>
              <span className="mono">
                Shorts {formatPercent(shortsShare, 0)} ({formatCompactNumber(shortsViews)}) · Long{' '}
                {formatPercent(longShare, 0)} ({formatCompactNumber(longViews)})
              </span>
            </div>
            <div className="bys-breakdown-share-strip">
              <div
                className="bys-breakdown-share-seg"
                style={{
                  width: `${Math.max(shortsShare, 2)}%`,
                  backgroundColor: 'var(--color-info)',
                }}
              />
              <div
                className="bys-breakdown-share-seg"
                style={{
                  width: `${Math.max(longShare, 2)}%`,
                  backgroundColor: 'var(--taste-accent)',
                }}
              />
            </div>
          </div>
        )}
      </>
    );
  } else if (activeId === 'kpi_metric_views_24h') {
    title = 'Views (24h) Breakdown';
    subtitle =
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

    if (breakdown.length > 0) {
      extraHeader = (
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
      );
    }

    body =
      breakdown.length === 0 ? (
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
                onClick={() => openVideo(item.video_id)}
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
      );
  } else if (activeId === 'kpi_metric_watch_hours') {
    title = 'Watch Hours Breakdown';
    subtitle = `${formatExactNumber(kpis?.total_watch_hours ?? 0)} watch hours in window`;

    const channels = monetizationData?.channels ?? [];
    const singleYppChannel = channels.length === 1 ? channels[0] : null;
    const watchHoursCurrent = singleYppChannel?.longform_watch_hours_365d ?? 0;
    const watchHoursTarget = singleYppChannel?.watch_hours_target ?? 4000;
    const yppPct =
      watchHoursTarget > 0
        ? Math.min(100, Math.max(0, (watchHoursCurrent / watchHoursTarget) * 100))
        : 0;

    const shortsHours = videos
      .filter((v) => v.content_type === 'short')
      .reduce((acc, v) => acc + v.watch_time_hours, 0);
    const longHours = videos
      .filter((v) => v.content_type === 'long_form')
      .reduce((acc, v) => acc + v.watch_time_hours, 0);
    const totalHoursSplit = shortsHours + longHours;

    body = (
      <>
        {(singleYppChannel || totalHoursSplit > 0) && (
          <div className="bys-popup-ypp-wrap">
            {singleYppChannel && (
              <>
                <div className="bys-popup-ypp-head">
                  <span>YPP Watch Hours Target</span>
                  <span className="mono">
                    {formatExactNumber(watchHoursCurrent)} / {formatExactNumber(watchHoursTarget)}h (
                    {formatPercent(yppPct, 1)})
                  </span>
                </div>
                <div className="bys-popup-ypp-track">
                  <div
                    className="bys-popup-ypp-fill"
                    style={{
                      width: `${yppPct}%`,
                      backgroundColor:
                        yppPct >= 100 ? CHART_TOKENS.success : 'var(--taste-accent)',
                    }}
                  />
                </div>
              </>
            )}
            {totalHoursSplit > 0 && (
              <div className="bys-popup-ypp-sub mono">
                Window split: Long-Form {formatCompactNumber(longHours)}h (
                {formatPercent((longHours / totalHoursSplit) * 100, 0)}) · Shorts{' '}
                {formatCompactNumber(shortsHours)}h (
                {formatPercent((shortsHours / totalHoursSplit) * 100, 0)})
              </div>
            )}
          </div>
        )}

        {trends.length === 0 ? (
          <EmptyState isCompact title="No daily watch hours data" />
        ) : (
          <div className="bys-popup-chart-wrap" style={{ height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trends} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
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
                  cursor={{ fill: CHART_TOKENS.cursorFill }}
                  contentStyle={RECHARTS_TOOLTIP_STYLE}
                  itemStyle={RECHARTS_TOOLTIP_ITEM_STYLE}
                  labelStyle={RECHARTS_TOOLTIP_LABEL_STYLE}
                  formatter={(value: number) => [`${Number(value).toFixed(1)}h`, 'Watch Hours']}
                />
                <Bar
                  dataKey="watch_time_hours"
                  fill={CHART_TOKENS.mutedBar}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={!prefersReducedMotion}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </>
    );
  } else if (activeId === 'kpi_metric_subs_gained') {
    title = 'Subscribers Gained';
    const netSubs = kpis?.total_subs_gained ?? 0;
    subtitle = `${formatSignedExact(netSubs)} net subscribers in window`;

    const channels = monetizationData?.channels ?? [];
    const singleYppChannel = channels.length === 1 ? channels[0] : null;
    const subsCurrent = singleYppChannel?.subscribers ?? 0;
    const subsTarget = singleYppChannel?.subscribers_target ?? 1000;
    const subsPct =
      subsTarget > 0 ? Math.min(100, Math.max(0, (subsCurrent / subsTarget) * 100)) : 0;

    const totalViews = kpis?.total_views ?? 0;
    const viewsPerSub =
      netSubs > 0 && totalViews > 0 ? Math.max(1, Math.round(totalViews / netSubs)) : null;

    const shortsSubs = videos
      .filter((v) => v.content_type === 'short')
      .reduce((acc, v) => acc + v.subs_gained, 0);
    const shortsViews = videos
      .filter((v) => v.content_type === 'short')
      .reduce((acc, v) => acc + v.views, 0);
    const longSubs = videos
      .filter((v) => v.content_type === 'long_form')
      .reduce((acc, v) => acc + v.subs_gained, 0);
    const longViews = videos
      .filter((v) => v.content_type === 'long_form')
      .reduce((acc, v) => acc + v.views, 0);

    const shortsConv =
      shortsSubs > 0 && shortsViews > 0 ? Math.max(1, Math.round(shortsViews / shortsSubs)) : null;
    const longConv =
      longSubs > 0 && longViews > 0 ? Math.max(1, Math.round(longViews / longSubs)) : null;

    body = (
      <>
        <div className="bys-popup-ypp-wrap">
          {singleYppChannel && (
            <>
              <div className="bys-popup-ypp-head">
                <span>YPP {formatExactNumber(subsTarget)}-Sub Milestone</span>
                <span className="mono">
                  {formatExactNumber(subsCurrent)} / {formatExactNumber(subsTarget)} (
                  {formatPercent(subsPct, 1)})
                </span>
              </div>
              <div className="bys-popup-ypp-track">
                <div
                  className="bys-popup-ypp-fill"
                  style={{
                    width: `${subsPct}%`,
                    backgroundColor:
                      subsPct >= 100 ? CHART_TOKENS.success : 'var(--taste-accent)',
                  }}
                />
              </div>
            </>
          )}
          <div className="bys-popup-ypp-sub mono">
            {viewsPerSub != null
              ? `Conversion: 1 sub / ${formatCompactNumber(viewsPerSub)} views`
              : 'Conversion: —'}
            {shortsConv != null && longConv != null
              ? ` · Shorts 1/${formatCompactNumber(shortsConv)} · Long 1/${formatCompactNumber(longConv)}`
              : ''}
          </div>
        </div>

        {trends.length === 0 ? (
          <EmptyState isCompact title="No daily subscriber data" />
        ) : (
          <div className="bys-popup-chart-wrap" style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trends} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(val) => formatSignedCompact(Number(val))}
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                />
                <ReferenceLine y={0} stroke={CHART_TOKENS.axisStroke} />
                <RechartsTooltip
                  cursor={{ fill: CHART_TOKENS.cursorFill }}
                  contentStyle={RECHARTS_TOOLTIP_STYLE}
                  itemStyle={RECHARTS_TOOLTIP_ITEM_STYLE}
                  labelStyle={RECHARTS_TOOLTIP_LABEL_STYLE}
                  formatter={(value: number) => [formatSignedExact(value), 'Subs Gained']}
                />
                <Bar
                  dataKey="subs_gained"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={!prefersReducedMotion}
                >
                  {trends.map((entry) => (
                    <Cell
                      key={entry.date}
                      fill={entry.subs_gained >= 0 ? CHART_TOKENS.success : CHART_TOKENS.error}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </>
    );
  } else if (activeId === 'kpi_metric_hook') {
    const metricName = isLong ? 'CTR' : 'VVSA';
    const target = isLong ? 6 : 65;
    title = isLong ? 'Avg CTR' : 'Avg VVSA';
    subtitle =
      minRateViews > 0
        ? `Target ≥ ${target}% ${metricName} · ${hookData.points.length} qualified · ${hookData.excludedLowViewCount} <${formatCompactNumber(minRateViews)}v excluded`
        : `Target ≥ ${target}% ${metricName} · ${hookData.points.length} qualified`;

    const hitCount = hookData.points.filter((p) => p.hookPct >= target).length;
    const hitPct =
      hookData.points.length > 0
        ? Math.round((hitCount / hookData.points.length) * 100)
        : 0;
    const hookValues = hookData.points.map((p) => p.hookPct);
    const bestHook = hookValues.length > 0 ? Math.max(...hookValues) : null;
    const medianHook = medianOf(hookValues);

    body = (
      <>
        <div className="bys-popup-kpi-strip">
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Hit Target (≥{target}%)</div>
            <div className="bys-popup-kpi-value mono">
              {hookData.points.length > 0 ? `${hitCount}/${hookData.points.length}` : '—'}
            </div>
            <div className="bys-popup-kpi-sub mono">
              {hookData.points.length > 0 ? `${hitPct}% of qualified` : 'No qualified'}
            </div>
          </div>
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Best {metricName}</div>
            <div className="bys-popup-kpi-value mono">{formatPercent(bestHook)}</div>
            <div className="bys-popup-kpi-sub">Window peak</div>
          </div>
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Median {metricName}</div>
            <div className="bys-popup-kpi-value mono">{formatPercent(medianHook)}</div>
            <div className="bys-popup-kpi-sub">Qualified median</div>
          </div>
        </div>

        {hookData.points.length === 0 ? (
          <EmptyState isCompact title={`No qualified ${metricName} data`} />
        ) : (
          <div className="bys-popup-chart-wrap" style={{ height: 230 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 18, right: 14, left: 0, bottom: 4 }}>
                <CartesianGrid stroke={CHART_TOKENS.gridStroke} />
                <XAxis
                  type="number"
                  dataKey="hookPct"
                  domain={['auto', 'auto']}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="views"
                  tickFormatter={(v) => formatCompactNumber(Number(v))}
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                />
                <ReferenceLine
                  x={target}
                  ifOverflow="extendDomain"
                  stroke={CHART_TOKENS.baselineStroke}
                  strokeDasharray="4 4"
                  label={{
                    value: `Target ${target}%`,
                    position: 'top',
                    fill: CHART_TOKENS.axisTick,
                    fontSize: 11,
                  }}
                />
                <RechartsTooltip
                  cursor={{ strokeDasharray: '3 3', stroke: CHART_TOKENS.gridStroke }}
                  content={({ active, payload }) => {
                    const pt = payload?.[0]?.payload as HookScatterPoint | undefined;
                    if (!active || !pt) return null;
                    return (
                      <div className="bys-popup-tooltip" style={RECHARTS_TOOLTIP_STYLE}>
                        <div className="bys-popup-tooltip-title">{pt.title}</div>
                        <div className="bys-popup-tooltip-meta mono">
                          {formatShortDate(pt.published_at)} · {metricName}{' '}
                          {formatPercent(pt.hookPct)} · {formatCompactNumber(pt.views)} views
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={hookData.points}
                  isAnimationActive={!prefersReducedMotion}
                  cursor="pointer"
                  onClick={(node) => {
                    const pt = extractScatterPayload<HookScatterPoint>(node);
                    if (pt?.video_id) openVideo(pt.video_id);
                  }}
                >
                  {hookData.points.map((pt) => (
                    <Cell
                      key={pt.video_id}
                      fill={statusColor(pt.status_badge, 'var(--color-info)')}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )}
      </>
    );
  } else if (activeId === 'kpi_metric_retention') {
    const target = isLong ? 40 : 90;
    title = 'Retention Curve';
    subtitle =
      minRateViews > 0
        ? `Target ≥ ${target}% APV · ${retData.points.length} qualified · ${retData.excludedLowViewCount} <${formatCompactNumber(minRateViews)}v excluded`
        : `Target ≥ ${target}% APV · ${retData.points.length} qualified`;

    const hitCount = retData.points.filter((p) => p.avg_pct_viewed >= target).length;
    const hitPct =
      retData.points.length > 0 ? Math.round((hitCount / retData.points.length) * 100) : 0;
    const bestApv =
      retData.points.length > 0
        ? Math.max(...retData.points.map((p) => p.avg_pct_viewed))
        : null;
    const avgAvd = meanOf(retData.points.map((p) => p.avd_seconds));

    body = (
      <>
        <div className="bys-popup-kpi-strip">
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Hit Target (≥{target}%)</div>
            <div className="bys-popup-kpi-value mono">
              {retData.points.length > 0 ? `${hitCount}/${retData.points.length}` : '—'}
            </div>
            <div className="bys-popup-kpi-sub mono">
              {retData.points.length > 0 ? `${hitPct}% of qualified` : 'No qualified'}
            </div>
          </div>
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Best APV</div>
            <div className="bys-popup-kpi-value mono">{formatPercent(bestApv)}</div>
            <div className="bys-popup-kpi-sub">Window peak</div>
          </div>
          <div className="bys-popup-kpi-tile">
            <div className="bys-popup-kpi-label">Avg AVD</div>
            <div className="bys-popup-kpi-value mono">{formatDuration(avgAvd)}</div>
            <div className="bys-popup-kpi-sub">Qualified average</div>
          </div>
        </div>

        {retData.points.length === 0 ? (
          <EmptyState isCompact title="No qualified retention data" />
        ) : (
          <div className="bys-popup-chart-wrap" style={{ height: 230 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 12, right: 14, left: 0, bottom: 4 }}>
                <CartesianGrid stroke={CHART_TOKENS.gridStroke} />
                <XAxis
                  type="number"
                  dataKey="duration_seconds"
                  tickFormatter={(v) => formatAxisDuration(Number(v))}
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="avg_pct_viewed"
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <ReferenceLine
                  y={target}
                  ifOverflow="extendDomain"
                  stroke={CHART_TOKENS.baselineStroke}
                  strokeDasharray="4 4"
                  label={{
                    value: `Target ${target}%`,
                    position: 'insideTopRight',
                    fill: CHART_TOKENS.axisTick,
                    fontSize: 11,
                  }}
                />
                <RechartsTooltip
                  cursor={{ strokeDasharray: '3 3', stroke: CHART_TOKENS.gridStroke }}
                  content={({ active, payload }) => {
                    const pt = payload?.[0]?.payload as RetentionScatterPoint | undefined;
                    if (!active || !pt) return null;
                    return (
                      <div className="bys-popup-tooltip" style={RECHARTS_TOOLTIP_STYLE}>
                        <div className="bys-popup-tooltip-title">{pt.title}</div>
                        <div className="bys-popup-tooltip-meta mono">
                          {formatAxisDuration(pt.duration_seconds)} · APV{' '}
                          {formatPercent(pt.avg_pct_viewed)} · AVD {formatDuration(pt.avd_seconds)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={retData.points}
                  isAnimationActive={!prefersReducedMotion}
                  cursor="pointer"
                  onClick={(node) => {
                    const pt = extractScatterPayload<RetentionScatterPoint>(node);
                    if (pt?.video_id) openVideo(pt.video_id);
                  }}
                >
                  {retData.points.map((pt) => (
                    <Cell
                      key={pt.video_id}
                      fill={statusColor(pt.status_badge, 'var(--color-info)')}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )}
      </>
    );
  } else if (activeId === 'kpi_metric_breakouts') {
    title = 'Outlier Distribution & Breakout DNA';
    const breakoutCount = kpis?.breakout_count ?? dna.breakouts.count;
    subtitle = `${breakoutCount} breakout${breakoutCount === 1 ? '' : 's'} across ${outlierPoints.length} scored videos`;

    body = (
      <>
        {outlierPoints.length === 0 ? (
          <EmptyState isCompact title="No outlier score data" />
        ) : (
          <div className="bys-popup-chart-wrap" style={{ height: 195 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 14, left: 0, bottom: 4 }}>
                <CartesianGrid stroke={CHART_TOKENS.gridStroke} />
                <XAxis
                  type="number"
                  dataKey="index"
                  domain={outlierPoints.length <= 1 ? [-1, 1] : [0, outlierPoints.length - 1]}
                  allowDecimals={false}
                  tickFormatter={(idx) => outlierPoints[Number(idx)]?.shortDate ?? ''}
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="outlier_score"
                  tickFormatter={(v) => `${v}x`}
                  tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                />
                <ReferenceLine
                  y={1}
                  ifOverflow="extendDomain"
                  stroke={CHART_TOKENS.axisTick}
                  strokeDasharray="4 4"
                  label={{
                    value: '1.0x median',
                    position: 'insideTopRight',
                    fill: CHART_TOKENS.axisTick,
                    fontSize: 10,
                  }}
                />
                <ReferenceLine
                  y={breakoutThreshold}
                  ifOverflow="extendDomain"
                  stroke={CHART_TOKENS.success}
                  strokeDasharray="4 4"
                  label={{
                    value: `${breakoutThreshold}x breakout`,
                    position: 'insideTopRight',
                    fill: CHART_TOKENS.successText,
                    fontSize: 10,
                  }}
                />
                <RechartsTooltip
                  cursor={{ strokeDasharray: '3 3', stroke: CHART_TOKENS.gridStroke }}
                  content={({ active, payload }) => {
                    const pt = payload?.[0]?.payload as OutlierScatterPoint | undefined;
                    if (!active || !pt) return null;
                    return (
                      <div className="bys-popup-tooltip" style={RECHARTS_TOOLTIP_STYLE}>
                        <div className="bys-popup-tooltip-title">{pt.title}</div>
                        <div className="bys-popup-tooltip-meta mono">
                          {formatOutlier(pt.outlier_score)} · {formatCompactNumber(pt.views)} views
                          {' · '}
                          {formatShortDate(pt.published_at)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={outlierPoints}
                  isAnimationActive={!prefersReducedMotion}
                  cursor="pointer"
                  onClick={(node) => {
                    const pt = extractScatterPayload<OutlierScatterPoint>(node);
                    if (pt?.video_id) openVideo(pt.video_id);
                  }}
                >
                  {outlierPoints.map((pt) => (
                    <Cell
                      key={pt.video_id}
                      fill={statusColor(pt.status_badge, CHART_TOKENS.mutedBar)}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )}

        <div className="bys-popup-dna-wrap">
          <div className="bys-popup-dna-heading">Breakout DNA</div>
          <div className="bys-popup-dna-grid">
            <div className="bys-popup-dna-head">Metric</div>
            <div className="bys-popup-dna-head mono bys-text-success">
              Breakouts (n={dna.breakouts.count})
            </div>
            <div className="bys-popup-dna-head mono">Rest (n={dna.rest.count})</div>

            <div className="bys-popup-dna-label">Avg {isLong ? 'CTR' : 'VVSA'}</div>
            <div className="bys-popup-dna-val mono">{formatPercent(dna.breakouts.avgHookPct)}</div>
            <div className="bys-popup-dna-val mono">{formatPercent(dna.rest.avgHookPct)}</div>

            <div className="bys-popup-dna-label">Avg Retention</div>
            <div className="bys-popup-dna-val mono">
              {formatPercent(dna.breakouts.avgRetentionPct)}
            </div>
            <div className="bys-popup-dna-val mono">
              {formatPercent(dna.rest.avgRetentionPct)}
            </div>

            <div className="bys-popup-dna-label">Avg Duration</div>
            <div className="bys-popup-dna-val mono">
              {formatDuration(dna.breakouts.avgDurationSeconds)}
            </div>
            <div className="bys-popup-dna-val mono">
              {formatDuration(dna.rest.avgDurationSeconds)}
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <div
      className="bys-popup-backdrop"
      data-state={state}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`bys-popup-dialog${activeId !== 'kpi_metric_views_24h' ? ' bys-popup-dialog--wide' : ''}`}
        data-state={state}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bys-popup-header">
          <div style={{ minWidth: 0 }}>
            <div className="bys-popup-title">{title}</div>
            <div className="bys-popup-sub mono">{subtitle}</div>
          </div>
          <IconButton
            size="sm"
            variant="ghost"
            label="Close"
            icon={<X size={16} />}
            onClick={onClose}
          />
        </div>
        {extraHeader}
        <div className="bys-popup-body">{body}</div>
      </div>
    </div>
  );
};
