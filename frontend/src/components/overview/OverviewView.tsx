import React, { useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  LinearProgress,
  Menu,
  MenuItem,
  Skeleton,
  Tooltip as MuiTooltip,
  Typography,
} from '@mui/material';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Eye,
  Flame,
  GripVertical,
  Heart,
  LayoutGrid,
  MessageSquare,
  MousePointerClick,
  Percent,
  Plus,
  RotateCcw,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  CommentItem,
  ContentFilter,
  DateRangeFilter,
  MonetizationResponse,
  OverviewResponse,
  OverviewWidgetConfig,
  QueueFeedResponse,
  VideoRow,
  WidgetHeight,
  WidgetSize,
} from '../../api/types';
import {
  useHeartComment,
  useOverviewLayout,
  useSaveOverviewLayout,
} from '../../hooks/useDashboardData';
import {
  formatCompactNumber,
  formatDuration,
  formatOutlier,
  formatPercent,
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
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  onSelectVideo: (videoId: string) => void;
  onNavigateComments: () => void;
}

const DEFAULT_WIDGETS: OverviewWidgetConfig[] = [
  { id: 'subscribers', size: 'half', height: 'sm', visible: true },
  { id: 'ypp_progress', size: 'half', height: 'md', visible: true },
  { id: 'chart_upload_pulse', size: 'full', height: 'md', visible: true },
  { id: 'kpi_views', size: 'compact', height: 'sm', visible: true },
  { id: 'kpi_watch_hours', size: 'compact', height: 'sm', visible: true },
  { id: 'kpi_subs_gained', size: 'compact', height: 'sm', visible: true },
  { id: 'kpi_vvsa_ctr', size: 'compact', height: 'sm', visible: true },
  { id: 'kpi_avg_pct_viewed', size: 'compact', height: 'sm', visible: true },
  { id: 'kpi_breakouts', size: 'compact', height: 'sm', visible: true },
  { id: 'kpi_comments', size: 'half', height: 'md', visible: true },
  { id: 'chart_daily_views', size: 'half', height: 'md', visible: true },
  { id: 'chart_watch_hours', size: 'half', height: 'md', visible: true },
  { id: 'live_watchlist', size: 'half', height: 'md', visible: true },
  { id: 'queued_videos', size: 'half', height: 'md', visible: true },
  { id: 'top_performers', size: 'half', height: 'md', visible: true },
];

const DEFAULT_HEIGHT_BY_ID: Record<string, WidgetHeight> = Object.fromEntries(
  DEFAULT_WIDGETS.map((w) => [w.id, w.height ?? 'sm']),
);

const WIDGET_LABELS: Record<string, string> = {
  subscribers: 'Subscriber Count & Milestone',
  ypp_progress: 'YPP & Monetization Tracker',
  chart_upload_pulse: 'Upload Views (Chronological)',
  kpi_views: 'Views',
  kpi_watch_hours: 'Watch Hours',
  kpi_subs_gained: 'Subs Gained',
  kpi_vvsa_ctr: 'Avg VVSA / CTR',
  kpi_avg_pct_viewed: 'Retention',
  kpi_breakouts: 'Breakouts',
  kpi_comments: 'Comments',
  chart_daily_views: 'Daily Views Trend',
  chart_watch_hours: 'Watch Hours Chart',
  live_watchlist: 'Live Watchlist (<24h)',
  queued_videos: 'Queued Videos',
  top_performers: 'Top Outliers',
};

function resolveHeight(w: OverviewWidgetConfig): WidgetHeight {
  return w.height ?? DEFAULT_HEIGHT_BY_ID[w.id] ?? 'sm';
}

function cssGridSpan(w: OverviewWidgetConfig) {
  const h = resolveHeight(w);
  const isWideDefault =
    w.id === 'subscribers' ||
    w.id === 'ypp_progress' ||
    w.id.startsWith('chart_') ||
    w.id === 'live_watchlist' ||
    w.id === 'queued_videos' ||
    w.id === 'top_performers' ||
    (w.id === 'kpi_comments' && h !== 'sm');

  const colSpanXs = w.size === 'compact' && !isWideDefault ? 'span 1' : 'span 2';
  const colSpanSm = w.size === 'compact' ? 'span 3' : 'span 6';
  const colSpanMd = w.size === 'full' ? 'span 12' : w.size === 'half' ? 'span 6' : 'span 3';
  const rowSpanMd = h === 'lg' ? 'span 3' : h === 'md' ? 'span 2' : 'span 1';

  return {
    gridColumn: { xs: colSpanXs, sm: colSpanSm, md: colSpanMd },
    gridRow: { xs: 'auto', md: rowSpanMd },
  };
}

interface KpiShellProps {
  label: string;
  tooltip?: string;
  value: string;
  sublabel?: string;
  icon: React.ReactNode;
  headerRight?: React.ReactNode;
  children?: React.ReactNode;
}

const KpiShell: React.FC<KpiShellProps> = ({
  label,
  tooltip,
  value,
  sublabel,
  icon,
  headerRight,
  children,
}) => (
  <Card sx={{ height: '100%' }}>
    <CardContent
      sx={{
        p: 2,
        height: '100%',
        '&:last-child': { pb: 2 },
        display: 'flex',
        flexDirection: 'column',
        gap: 1.25,
      }}
    >
      <Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.75, gap: 1 }}>
          <MuiTooltip title={tooltip ?? ''} disableHoverListener={!tooltip} arrow placement="top">
            <Typography
              variant="caption"
              sx={{
                color: '#A1A1AA',
                fontWeight: 500,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                fontSize: '0.68rem',
                cursor: tooltip ? 'help' : 'default',
                textDecoration: tooltip ? 'underline dotted rgba(161, 161, 170, 0.45)' : 'none',
                textUnderlineOffset: '3px',
              }}
            >
              {label}
            </Typography>
          </MuiTooltip>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            {headerRight}
            <Box sx={{ color: '#71717A', display: 'flex' }} aria-hidden="true">
              {icon}
            </Box>
          </Box>
        </Box>
        <Typography
          className="tabular-nums"
          sx={{ fontSize: { xs: '1.35rem', sm: '1.55rem' }, fontWeight: 600, letterSpacing: '-0.02em', color: '#FAFAFA' }}
        >
          {value}
        </Typography>
        {sublabel && (
          <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mt: 0.35 }}>
            {sublabel}
          </Typography>
        )}
      </Box>
      {children}
    </CardContent>
  </Card>
);

export const OverviewView: React.FC<OverviewViewProps> = ({
  data,
  monetizationData,
  queueData,
  videos,
  comments,
  loading,
  contentType,
  dateRange,
  onSelectVideo,
  onNavigateComments,
}) => {
  const layoutQuery = useOverviewLayout();
  const saveLayout = useSaveOverviewLayout();
  const heartMutation = useHeartComment();

  const [editMode, setEditMode] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [addMenuAnchor, setAddMenuAnchor] = useState<null | HTMLElement>(null);
  const [heartBusyIds, setHeartBusyIds] = useState<Set<string>>(() => new Set());
  const [heartError, setHeartError] = useState<string | null>(null);

  const widgets = useMemo<OverviewWidgetConfig[]>(() => {
    const saved = layoutQuery.data?.widgets;
    if (!saved || saved.length === 0) return DEFAULT_WIDGETS;
    const knownIds = new Set(DEFAULT_WIDGETS.map((w) => w.id));
    const seen = new Set<string>();
    const filtered: OverviewWidgetConfig[] = [];
    for (const w of saved) {
      if (knownIds.has(w.id) && !seen.has(w.id)) {
        seen.add(w.id);
        filtered.push({ ...w, height: resolveHeight(w) });
      }
    }
    const missing = DEFAULT_WIDGETS.filter((w) => !seen.has(w.id));
    return [...filtered, ...missing];
  }, [layoutQuery.data]);

  const visibleWidgets = useMemo(() => widgets.filter((w) => w.visible), [widgets]);
  const hiddenWidgets = useMemo(() => widgets.filter((w) => !w.visible), [widgets]);

  const commitLayout = (next: OverviewWidgetConfig[]) => {
    saveLayout.mutate({ widgets: next });
  };

  const handleResizeWidth = (id: string, size: WidgetSize) => {
    commitLayout(widgets.map((w) => (w.id === id ? { ...w, size } : w)));
  };

  const handleResizeHeight = (id: string, height: WidgetHeight) => {
    commitLayout(widgets.map((w) => (w.id === id ? { ...w, height } : w)));
  };

  const handleHide = (id: string) => {
    commitLayout(widgets.map((w) => (w.id === id ? { ...w, visible: false } : w)));
  };

  const handleShow = (id: string) => {
    commitLayout(widgets.map((w) => (w.id === id ? { ...w, visible: true } : w)));
    setAddMenuAnchor(null);
  };

  const handleMove = (id: string, direction: -1 | 1) => {
    const visIdx = visibleWidgets.findIndex((w) => w.id === id);
    const targetVisIdx = visIdx + direction;
    if (visIdx < 0 || targetVisIdx < 0 || targetVisIdx >= visibleWidgets.length) return;
    const targetId = visibleWidgets[targetVisIdx].id;
    const next = [...widgets];
    const fromIdx = next.findIndex((w) => w.id === id);
    const toIdx = next.findIndex((w) => w.id === targetId);
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitLayout(next);
  };

  const handleDrop = (targetId: string) => {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setDragOverId(null);
      return;
    }
    const next = [...widgets];
    const fromIdx = next.findIndex((w) => w.id === dragId);
    const toIdx = next.findIndex((w) => w.id === targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      commitLayout(next);
    }
    setDragId(null);
    setDragOverId(null);
  };

  if (loading && !data) {
    return (
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(12, 1fr)' },
          gap: 1.75,
        }}
      >
        {[1, 2, 3, 4].map((i) => (
          <Skeleton
            key={i}
            variant="rounded"
            height={116}
            sx={{ bgcolor: '#141418', gridColumn: { xs: 'span 1', md: 'span 3' } }}
          />
        ))}
        <Skeleton
          variant="rounded"
          height={280}
          sx={{ bgcolor: '#141418', gridColumn: { xs: 'span 2', md: 'span 12' } }}
        />
      </Box>
    );
  }

  const kpis = data?.kpis;
  const minRateViews = kpis?.rate_metrics_min_views ?? 100;
  const excludedLowViewCount = kpis?.rate_metrics_excluded_count ?? 0;
  const trends = data?.daily_trends ?? [];
  const breakouts = videos
    .filter((v) => v.status_badge === 'breakout')
    .sort((a, b) => (b.outlier_score ?? 0) - (a.outlier_score ?? 0));

  const renderMiniVideoRow = (v: VideoRow, rightText: string, accent = '#FAFAFA') => (
    <Box
      key={v.video_id}
      role="button"
      tabIndex={0}
      onClick={() => onSelectVideo(v.video_id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelectVideo(v.video_id);
      }}
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        minWidth: 0,
        overflow: 'hidden',
        px: 1.1,
        py: 0.75,
        borderRadius: 1.25,
        backgroundColor: '#0D0D10',
        border: '1px solid rgba(255,255,255,0.06)',
        cursor: 'pointer',
        '&:hover': { borderColor: 'rgba(255,255,255,0.16)', backgroundColor: '#141418' },
      }}
    >
      <Typography variant="caption" noWrap sx={{ color: '#E4E4E7', fontWeight: 500, flex: 1, minWidth: 0 }}>
        {v.title}
      </Typography>
      <Typography
        variant="caption"
        className="tabular-nums"
        sx={{ color: accent, fontWeight: 600, flexShrink: 0 }}
      >
        {rightText}
      </Typography>
    </Box>
  );

  const renderWidgetBody = (w: OverviewWidgetConfig): React.ReactNode => {
    const h = resolveHeight(w);
    const expanded = h !== 'sm' || w.size === 'full';
    const tall = h === 'lg';

    switch (w.id) {
      case 'subscribers':
        return (
          <SubscriberWidget
            totalSubscribers={kpis?.total_subscribers}
            subsGained={kpis?.total_subs_gained ?? 0}
            dateRange={dateRange}
            trends={trends}
            size={w.size}
            height={h}
          />
        );

      case 'kpi_views': {
        const hasViewTrend = trends.length > 1 && trends.some((t) => t.views > 0);
        const maxBest = tall ? (w.size === 'full' ? 8 : 6) : w.size === 'full' ? 6 : 4;
        const bestDoing: VideoRow[] = expanded
          ? (() => {
              const eligible = videos.filter((v) => v.views >= minRateViews);
              const pool = eligible.length > 0 ? eligible : videos.filter((v) => v.views > 0);
              const scoreVideo = (v: VideoRow): number => {
                let weightedSum = 0;
                let weightTotal = 0;
                if (v.outlier_score != null && v.outlier_score > 0) {
                  const outlierNorm = Math.min(Math.log2(1 + v.outlier_score) / Math.log2(4), 1.5);
                  weightedSum += outlierNorm * 0.45;
                  weightTotal += 0.45;
                }
                if (v.avg_pct_viewed != null && v.avg_pct_viewed > 0) {
                  const retTarget = v.content_type === 'short' ? 100 : 50;
                  const retNorm = Math.min(v.avg_pct_viewed / retTarget, 1.4);
                  weightedSum += retNorm * 0.3;
                  weightTotal += 0.3;
                }
                const hookVal = v.content_type === 'short' ? v.viewed_pct : v.ctr_pct;
                if (hookVal != null && hookVal > 0) {
                  const hookTarget = v.content_type === 'short' ? 70 : 8;
                  const hookNorm = Math.min(hookVal / hookTarget, 1.4);
                  weightedSum += hookNorm * 0.25;
                  weightTotal += 0.25;
                }
                if (weightTotal === 0) return Math.log10(1 + v.views) * 0.05;
                return weightedSum / weightTotal;
              };
              return pool
                .map((v) => ({ v, score: scoreVideo(v) }))
                .sort((a, b) => b.score - a.score)
                .slice(0, maxBest)
                .map((x) => x.v);
            })()
          : [];
        const formatBestSignal = (v: VideoRow): string => {
          const parts: string[] = [];
          if (v.outlier_score != null && v.outlier_score > 0) {
            parts.push(`${v.outlier_score.toFixed(1)}x`);
          }
          if (v.avg_pct_viewed != null && v.avg_pct_viewed > 0) {
            parts.push(`${Math.round(v.avg_pct_viewed)}% ret`);
          } else if (v.content_type === 'short' && v.viewed_pct != null) {
            parts.push(`${Math.round(v.viewed_pct)}% VVSA`);
          } else if (v.content_type === 'long_form' && v.ctr_pct != null) {
            parts.push(`${v.ctr_pct.toFixed(1)}% CTR`);
          }
          return parts.join(' · ');
        };
        const twoCol = w.size === 'full' && bestDoing.length > 1;
        return (
          <KpiShell
            label="Views"
            value={formatCompactNumber(kpis?.total_views ?? 0)}
            sublabel={`${kpis?.video_count ?? 0} videos in window`}
            icon={<Eye size={15} strokeWidth={1.75} />}
          >
            {expanded && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.1, mt: 0.75, flex: 1 }}>
                {hasViewTrend && (
                  <Box sx={{ width: '100%', height: tall ? 70 : 44 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={trends.slice(-28)} margin={{ top: 2, right: 2, left: 2, bottom: 0 }}>
                        <Area type="monotone" dataKey="views" stroke="#7C86E3" fill="rgba(94,106,210,0.22)" strokeWidth={1.75} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </Box>
                )}
                {bestDoing.length > 0 && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
                    <Typography
                      variant="caption"
                      sx={{
                        color: '#71717A',
                        fontSize: '0.66rem',
                        fontWeight: 600,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                      }}
                    >
                      Best Performing
                    </Typography>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: twoCol
                          ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                          : 'minmax(0, 1fr)',
                        gap: 0.6,
                      }}
                    >
                      {bestDoing.map((v) => {
                        const signal = formatBestSignal(v);
                        return (
                          <Box
                            key={v.video_id}
                            role="button"
                            tabIndex={0}
                            onClick={() => onSelectVideo(v.video_id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') onSelectVideo(v.video_id);
                            }}
                            sx={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 1,
                              minWidth: 0,
                              px: 1.1,
                              py: 0.65,
                              borderRadius: 1.25,
                              backgroundColor: '#0D0D10',
                              border: '1px solid rgba(255,255,255,0.06)',
                              cursor: 'pointer',
                              '&:hover': {
                                borderColor: 'rgba(255,255,255,0.16)',
                                backgroundColor: '#141418',
                              },
                            }}
                          >
                            <Typography
                              variant="caption"
                              noWrap
                              sx={{ color: '#E4E4E7', fontWeight: 500, flex: 1, minWidth: 0 }}
                            >
                              {v.title}
                            </Typography>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
                              {signal && (
                                <Typography
                                  variant="caption"
                                  className="tabular-nums"
                                  sx={{
                                    fontSize: '0.66rem',
                                    fontWeight: 600,
                                    color: '#4ADE80',
                                    backgroundColor: 'rgba(34, 197, 94, 0.1)',
                                    border: '1px solid rgba(34, 197, 94, 0.22)',
                                    borderRadius: 1,
                                    px: 0.65,
                                    py: 0.1,
                                  }}
                                >
                                  {signal}
                                </Typography>
                              )}
                              <Typography
                                variant="caption"
                                className="tabular-nums"
                                sx={{ color: '#FAFAFA', fontWeight: 600 }}
                              >
                                {formatCompactNumber(v.views)}
                              </Typography>
                            </Box>
                          </Box>
                        );
                      })}
                    </Box>
                  </Box>
                )}
              </Box>
            )}
          </KpiShell>
        );
      }

      case 'kpi_watch_hours': {
        const avgPerVideo =
          (kpis?.video_count ?? 0) > 0
            ? (kpis?.total_watch_hours ?? 0) / (kpis?.video_count ?? 1)
            : 0;
        const hasWtTrend = trends.length > 1 && trends.some((t) => t.watch_time_hours > 0);
        const maxWt = tall ? (w.size === 'full' ? 10 : 7) : w.size === 'full' ? 6 : 4;
        const topByWt = expanded
          ? [...videos]
              .filter((v) => v.watch_time_hours > 0)
              .sort((a, b) => b.watch_time_hours - a.watch_time_hours)
              .slice(0, maxWt)
          : [];
        const twoCol = w.size === 'full' && topByWt.length > 1;
        return (
          <KpiShell
            label="Watch Hours"
            tooltip={METRIC_TOOLTIPS.watchHours}
            value={formatCompactNumber(kpis?.total_watch_hours ?? 0)}
            sublabel={expanded ? `${avgPerVideo.toFixed(1)} hrs / video avg` : 'Total watch time'}
            icon={<Clock size={15} strokeWidth={1.75} />}
          >
            {expanded && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 0.75, flex: 1 }}>
                {hasWtTrend && (
                  <Box sx={{ width: '100%', height: tall ? 64 : 44 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={trends.slice(-28)} margin={{ top: 2, right: 2, left: 2, bottom: 0 }}>
                        <Bar dataKey="watch_time_hours" fill="#38BDF8" radius={[2, 2, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                )}
                {topByWt.length > 0 && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
                    <Typography
                      variant="caption"
                      sx={{
                        color: '#71717A',
                        fontSize: '0.66rem',
                        fontWeight: 600,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                      }}
                    >
                      Top Watch Time
                    </Typography>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: twoCol
                          ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                          : 'minmax(0, 1fr)',
                        gap: 0.6,
                      }}
                    >
                      {topByWt.map((v) =>
                        renderMiniVideoRow(v, `${v.watch_time_hours.toFixed(1)}h`, '#38BDF8'),
                      )}
                    </Box>
                  </Box>
                )}
              </Box>
            )}
          </KpiShell>
        );
      }

      case 'kpi_subs_gained': {
        const subsPer1k =
          (kpis?.total_views ?? 0) > 0
            ? ((kpis?.total_subs_gained ?? 0) / (kpis?.total_views ?? 1)) * 1000
            : 0;
        const maxSubs = tall ? (w.size === 'full' ? 10 : 7) : w.size === 'full' ? 6 : 4;
        const topSubs = expanded
          ? [...videos]
              .filter((v) => v.subs_gained > 0)
              .sort((a, b) => b.subs_gained - a.subs_gained)
              .slice(0, maxSubs)
          : [];
        const twoCol = w.size === 'full' && topSubs.length > 1;
        return (
          <KpiShell
            label="Subs Gained"
            tooltip={METRIC_TOOLTIPS.subs}
            value={`+${formatCompactNumber(kpis?.total_subs_gained ?? 0)}`}
            sublabel={expanded ? `${subsPer1k.toFixed(2)} subs per 1K views` : 'Net new subscribers'}
            icon={<UserPlus size={15} strokeWidth={1.75} />}
          >
            {expanded && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6, mt: 0.75, flex: 1 }}>
                {topSubs.length > 0 ? (
                  <>
                    <Typography
                      variant="caption"
                      sx={{
                        color: '#71717A',
                        fontSize: '0.66rem',
                        fontWeight: 600,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                      }}
                    >
                      Top Sub Drivers
                    </Typography>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: twoCol
                          ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                          : 'minmax(0, 1fr)',
                        gap: 0.6,
                      }}
                    >
                      {topSubs.map((v) => renderMiniVideoRow(v, `+${v.subs_gained}`, '#4ADE80'))}
                    </Box>
                  </>
                ) : (
                  <Typography variant="caption" sx={{ color: '#71717A' }}>
                    No per-video subscriber gains attributed in this window yet.
                  </Typography>
                )}
              </Box>
            )}
          </KpiShell>
        );
      }

      case 'kpi_vvsa_ctr': {
        const isLong = contentType === 'long_form';
        const metricVal = isLong ? kpis?.avg_ctr_pct : kpis?.avg_viewed_pct;
        const maxHook = tall ? (w.size === 'full' ? 10 : 7) : w.size === 'full' ? 6 : 4;
        const topHook = expanded
          ? [...videos]
              .filter(
                (v) =>
                  v.views >= minRateViews &&
                  (isLong ? v.ctr_pct !== null : v.viewed_pct !== null),
              )
              .sort((a, b) =>
                isLong
                  ? (b.ctr_pct ?? 0) - (a.ctr_pct ?? 0)
                  : (b.viewed_pct ?? 0) - (a.viewed_pct ?? 0),
              )
              .slice(0, maxHook)
          : [];
        const twoCol = w.size === 'full' && topHook.length > 1;
        const baseTooltip = isLong ? METRIC_TOOLTIPS.ctr : METRIC_TOOLTIPS.vvsa;
        const hookTooltip =
          minRateViews > 0
            ? `${baseTooltip} Only videos with ≥${formatCompactNumber(minRateViews)} views are included${
                excludedLowViewCount > 0 ? ` (${excludedLowViewCount} low-view excluded)` : ''
              }.`
            : baseTooltip;
        const hookSublabel = `${isLong ? 'Impressions CTR' : 'Viewed vs Swiped'}${
          minRateViews > 0 && excludedLowViewCount > 0
            ? ` · ≥${formatCompactNumber(minRateViews)} views`
            : ''
        }`;
        return (
          <KpiShell
            label={isLong ? 'Avg CTR' : 'Avg VVSA'}
            tooltip={hookTooltip}
            value={formatPercent(metricVal)}
            sublabel={hookSublabel}
            icon={<MousePointerClick size={15} strokeWidth={1.75} />}
          >
            {expanded && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 0.75, flex: 1 }}>
                {!isLong && metricVal !== null && metricVal !== undefined && (
                  <Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.4 }}>
                      <Typography variant="caption" sx={{ color: '#4ADE80', fontSize: '0.68rem' }}>
                        Stayed {metricVal.toFixed(1)}%
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#FB7185', fontSize: '0.68rem' }}>
                        Swiped {(100 - metricVal).toFixed(1)}%
                      </Typography>
                    </Box>
                    <LinearProgress
                      variant="determinate"
                      value={Math.min(100, Math.max(0, metricVal))}
                      sx={{
                        height: 6,
                        borderRadius: 99,
                        backgroundColor: 'rgba(244, 63, 94, 0.35)',
                        '& .MuiLinearProgress-bar': { backgroundColor: '#22C55E', borderRadius: 99 },
                      }}
                    />
                  </Box>
                )}
                {topHook.length > 0 ? (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                      <Typography
                        variant="caption"
                        sx={{
                          color: '#71717A',
                          fontSize: '0.66rem',
                          fontWeight: 600,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                        }}
                      >
                        Top Hooks
                      </Typography>
                      {minRateViews > 0 && (
                        <Typography variant="caption" sx={{ color: '#52525B', fontSize: '0.64rem' }}>
                          ≥{formatCompactNumber(minRateViews)} views
                        </Typography>
                      )}
                    </Box>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: twoCol
                          ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                          : 'minmax(0, 1fr)',
                        gap: 0.6,
                      }}
                    >
                      {topHook.map((v) =>
                        renderMiniVideoRow(
                          v,
                          formatPercent(isLong ? v.ctr_pct : v.viewed_pct),
                          isLong ? '#A78BFA' : '#4ADE80',
                        ),
                      )}
                    </Box>
                  </Box>
                ) : (
                  minRateViews > 0 && (
                    <Typography variant="caption" sx={{ color: '#71717A' }}>
                      No videos with ≥{formatCompactNumber(minRateViews)} views in this window.
                    </Typography>
                  )
                )}
              </Box>
            )}
          </KpiShell>
        );
      }

      case 'kpi_avg_pct_viewed': {
        const retVal = kpis?.avg_pct_viewed;
        const maxRet = tall ? (w.size === 'full' ? 10 : 7) : w.size === 'full' ? 6 : 4;
        const topRet = expanded
          ? [...videos]
              .filter((v) => v.views >= minRateViews && v.avg_pct_viewed !== null)
              .sort((a, b) => (b.avg_pct_viewed ?? 0) - (a.avg_pct_viewed ?? 0))
              .slice(0, maxRet)
          : [];
        const twoCol = w.size === 'full' && topRet.length > 1;
        const retTooltip =
          minRateViews > 0
            ? `${METRIC_TOOLTIPS.avgPctViewed} Only videos with ≥${formatCompactNumber(minRateViews)} views are included${
                excludedLowViewCount > 0 ? ` (${excludedLowViewCount} low-view excluded)` : ''
              }.`
            : METRIC_TOOLTIPS.avgPctViewed;
        const baseRetSub =
          kpis?.avg_avd_seconds != null
            ? `Avg AVD ${formatDuration(kpis.avg_avd_seconds)}`
            : 'Average % viewed';
        const retSublabel =
          minRateViews > 0 && excludedLowViewCount > 0
            ? `${baseRetSub} · ≥${formatCompactNumber(minRateViews)} views`
            : baseRetSub;
        return (
          <KpiShell
            label="Retention"
            tooltip={retTooltip}
            value={formatPercent(retVal)}
            sublabel={retSublabel}
            icon={<Percent size={15} strokeWidth={1.75} />}
          >
            {expanded && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 0.75, flex: 1 }}>
                {retVal !== null && retVal !== undefined && (
                  <Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.4 }}>
                      <Typography variant="caption" sx={{ color: '#38BDF8', fontSize: '0.68rem' }}>
                        Avg Viewed {retVal.toFixed(1)}%
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.68rem' }}>
                        100% target
                      </Typography>
                    </Box>
                    <LinearProgress
                      variant="determinate"
                      value={Math.min(100, Math.max(0, retVal))}
                      sx={{
                        height: 6,
                        borderRadius: 99,
                        backgroundColor: 'rgba(56, 189, 248, 0.16)',
                        '& .MuiLinearProgress-bar': { backgroundColor: '#38BDF8', borderRadius: 99 },
                      }}
                    />
                  </Box>
                )}
                {topRet.length > 0 ? (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                      <Typography
                        variant="caption"
                        sx={{
                          color: '#71717A',
                          fontSize: '0.66rem',
                          fontWeight: 600,
                          letterSpacing: '0.06em',
                          textTransform: 'uppercase',
                        }}
                      >
                        Top Retention
                      </Typography>
                      {minRateViews > 0 && (
                        <Typography variant="caption" sx={{ color: '#52525B', fontSize: '0.64rem' }}>
                          ≥{formatCompactNumber(minRateViews)} views
                        </Typography>
                      )}
                    </Box>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: twoCol
                          ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                          : 'minmax(0, 1fr)',
                        gap: 0.6,
                      }}
                    >
                      {topRet.map((v) => renderMiniVideoRow(v, formatPercent(v.avg_pct_viewed), '#38BDF8'))}
                    </Box>
                  </Box>
                ) : (
                  minRateViews > 0 && (
                    <Typography variant="caption" sx={{ color: '#71717A' }}>
                      No videos with ≥{formatCompactNumber(minRateViews)} views in this window.
                    </Typography>
                  )
                )}
              </Box>
            )}
          </KpiShell>
        );
      }

      case 'kpi_breakouts': {
        const maxRows = tall ? (w.size === 'full' ? 10 : 7) : w.size === 'full' ? 6 : 4;
        const twoCol = w.size === 'full' && breakouts.length > 1;
        return (
          <KpiShell
            label="Breakouts"
            tooltip={METRIC_TOOLTIPS.breakouts}
            value={String(kpis?.breakout_count ?? 0)}
            sublabel="Above outlier median"
            icon={<Flame size={15} strokeWidth={1.75} color="#22C55E" />}
          >
            {expanded && breakouts.length > 0 && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6, mt: 0.75, flex: 1 }}>
                <Typography
                  variant="caption"
                  sx={{
                    color: '#71717A',
                    fontSize: '0.66rem',
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                  }}
                >
                  Breakout Videos
                </Typography>
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: twoCol
                      ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                      : 'minmax(0, 1fr)',
                    gap: 0.6,
                  }}
                >
                  {breakouts.slice(0, maxRows).map((v) =>
                    renderMiniVideoRow(
                      v,
                      `${formatOutlier(v.outlier_score)} · ${formatCompactNumber(v.views)}`,
                      '#4ADE80',
                    ),
                  )}
                </Box>
              </Box>
            )}
          </KpiShell>
        );
      }

      case 'kpi_comments': {
        const unheartedCount = comments.filter((c) => !c.is_hearted).length;
        const maxComments = tall ? 8 : 3;
        const shownComments = comments.slice(0, maxComments);
        const twoCol = w.size === 'full' && shownComments.length > 1;
        return (
          <KpiShell
            label="Comments"
            tooltip={METRIC_TOOLTIPS.comments}
            value={formatCompactNumber(kpis?.total_comments ?? 0)}
            sublabel={
              unheartedCount > 0
                ? `${unheartedCount} unhearted in current filter`
                : 'Total viewer comments'
            }
            icon={<MessageSquare size={15} strokeWidth={1.75} color="#38BDF8" />}
            headerRight={
              expanded ? (
                <Button
                  size="small"
                  variant="text"
                  onClick={onNavigateComments}
                  sx={{ minHeight: 22, px: 0.75, py: 0, fontSize: '0.7rem', color: '#38BDF8' }}
                >
                  View all
                </Button>
              ) : undefined
            }
          >
            {expanded && (
              <Box sx={{ mt: 0.5, flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                {heartError && (
                  <Alert
                    severity="error"
                    onClose={() => setHeartError(null)}
                    sx={{ mb: 0.75, py: 0.25, px: 1, fontSize: '0.72rem' }}
                  >
                    {heartError}
                  </Alert>
                )}
                {shownComments.length === 0 ? (
                  <Box
                    sx={{
                      p: 2,
                      textAlign: 'center',
                      borderRadius: 1.5,
                      border: '1px dashed rgba(255,255,255,0.08)',
                      backgroundColor: '#0D0D10',
                      my: 'auto',
                    }}
                  >
                    <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 0.75 }}>
                      No recent comments cached for this filter.
                    </Typography>
                    <Button size="small" variant="outlined" onClick={onNavigateComments}>
                      Open Comments Inbox
                    </Button>
                  </Box>
                ) : (
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: twoCol
                        ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                        : 'minmax(0, 1fr)',
                      gridAutoRows: 'max-content',
                      alignContent: 'start',
                      gap: 0.85,
                      maxHeight: h === 'lg' ? 340 : 220,
                      overflowY: 'auto',
                      WebkitOverflowScrolling: 'touch',
                      pr: 0.5,
                    }}
                  >
                    {shownComments.map((c) => {
                      const busy = heartBusyIds.has(c.comment_id);
                      return (
                        <Box
                          key={c.comment_id}
                          sx={{
                            p: 1.1,
                            borderRadius: 1.5,
                            backgroundColor: '#0D0D10',
                            border: '1px solid rgba(255,255,255,0.06)',
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 1,
                          }}
                        >
                          <Avatar
                            src={c.author_avatar_url ?? undefined}
                            alt={c.author_name}
                            sx={{ width: 24, height: 24, fontSize: '0.65rem', bgcolor: '#1E1E24', mt: 0.15 }}
                          >
                            {c.author_name.slice(0, 2).toUpperCase()}
                          </Avatar>
                          <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.75 }}>
                              <Typography variant="caption" noWrap sx={{ fontWeight: 600, color: '#E4E4E7' }}>
                                {c.author_name}{' '}
                                {c.published_text && (
                                  <span style={{ fontWeight: 400, color: '#71717A' }}>· {c.published_text}</span>
                                )}
                              </Typography>
                              <IconButton
                                size="small"
                                disabled={busy}
                                aria-label={c.is_hearted ? 'Remove Creator Heart' : 'Give Creator Heart'}
                                onClick={() => {
                                  setHeartError(null);
                                  setHeartBusyIds((prev) => new Set(prev).add(c.comment_id));
                                  heartMutation.mutate(
                                    { commentId: c.comment_id, heart: !c.is_hearted },
                                    {
                                      onError: (err) => {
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
                                sx={{ p: 0.35 }}
                              >
                                <Heart
                                  size={13}
                                  fill={c.is_hearted ? '#F43F5E' : 'none'}
                                  color={c.is_hearted ? '#F43F5E' : '#71717A'}
                                />
                              </IconButton>
                            </Box>
                            <Typography
                              variant="caption"
                              sx={{
                                color: '#D4D4D8',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                                lineHeight: 1.35,
                              }}
                            >
                              {c.text}
                            </Typography>
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                )}
              </Box>
            )}
          </KpiShell>
        );
      }

      case 'chart_daily_views': {
        const chartH = h === 'sm' ? 120 : h === 'lg' ? 320 : 215;
        const peakDay = trends.reduce(
          (best, cur) => (cur.views > best.views ? cur : best),
          { date: '—', views: 0 },
        );
        const avgDaily =
          trends.length > 0
            ? Math.round(trends.reduce((acc, t) => acc + t.views, 0) / trends.length)
            : 0;
        return (
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25, height: '100%', display: 'flex', flexDirection: 'column' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
                <Box>
                  <Typography variant="h6">Daily Views Trend</Typography>
                  <Typography variant="caption" sx={{ color: '#71717A' }}>
                    Aggregated across selected channels and content filter
                  </Typography>
                </Box>
                {w.size === 'full' && trends.length > 0 && (
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    <Chip
                      size="small"
                      label={`Peak: ${formatCompactNumber(peakDay.views)} (${peakDay.date})`}
                      sx={{ height: 22, fontSize: '0.7rem', backgroundColor: 'rgba(94,106,210,0.14)', color: '#A5B4FC' }}
                    />
                    <Chip
                      size="small"
                      label={`Daily avg: ${formatCompactNumber(avgDaily)}`}
                      sx={{ height: 22, fontSize: '0.7rem', backgroundColor: 'rgba(255,255,255,0.06)', color: '#D4D4D8' }}
                    />
                  </Box>
                )}
              </Box>
              {trends.length === 0 ? (
                <Box sx={{ py: 5, textAlign: 'center', color: '#71717A', fontSize: '0.82rem', my: 'auto' }}>
                  No daily time-series rows yet.
                </Box>
              ) : (
                <Box sx={{ width: '100%', height: chartH, mt: 'auto' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trends} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="viewsFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#5E6AD2" stopOpacity={0.32} />
                          <stop offset="100%" stopColor="#5E6AD2" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val) => formatCompactNumber(Number(val))}
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181D',
                          border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                        formatter={(value: number) => [formatCompactNumber(value), 'Views']}
                      />
                      <Area
                        type="monotone"
                        dataKey="views"
                        stroke="#7C86E3"
                        strokeWidth={2}
                        fill="url(#viewsFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </Box>
              )}
            </CardContent>
          </Card>
        );
      }

      case 'chart_watch_hours': {
        const chartH = h === 'sm' ? 120 : h === 'lg' ? 320 : 215;
        return (
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25, height: '100%', display: 'flex', flexDirection: 'column' }}>
              <Typography variant="h6" sx={{ mb: 0.25 }}>
                Daily Watch Hours
              </Typography>
              <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 1.5 }}>
                Daily watch-time distribution
              </Typography>
              {trends.length === 0 ? (
                <Box sx={{ py: 5, textAlign: 'center', color: '#71717A', fontSize: '0.82rem', my: 'auto' }}>
                  No daily watch-time data available yet.
                </Box>
              ) : (
                <Box sx={{ width: '100%', height: chartH, mt: 'auto' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trends} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(val) => formatCompactNumber(Number(val))}
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={42}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181D',
                          border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: 6,
                          fontSize: 12,
                        }}
                      />
                      <Bar
                        dataKey="watch_time_hours"
                        name="Watch Hours"
                        fill="#38BDF8"
                        radius={[3, 3, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              )}
            </CardContent>
          </Card>
        );
      }

      case 'live_watchlist':
        return (
          <VelocityWatchlist
            videos={data?.live_watchlist ?? []}
            onSelectVideo={onSelectVideo}
            size={w.size}
            height={h}
          />
        );

      case 'queued_videos':
        return <QueuedVideosWidget queueData={queueData} size={w.size} height={h} />;

      case 'top_performers': {
        const maxTop = h === 'sm' ? 2 : h === 'lg' ? 10 : 5;
        const items = (data?.top_performers ?? []).slice(0, maxTop);
        const twoCol = w.size === 'full' && items.length > 1;
        return (
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25, height: '100%', display: 'flex', flexDirection: 'column' }}>
              <Typography variant="h6" sx={{ mb: 1.5 }}>
                Top Outliers in Range
              </Typography>
              {items.length === 0 ? (
                <Typography variant="body2" sx={{ color: '#71717A' }}>
                  No videos in this date range.
                </Typography>
              ) : (
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: twoCol
                      ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                      : 'minmax(0, 1fr)',
                    gap: 1,
                  }}
                >
                  {items.map((v) => (
                    <Box
                      key={v.video_id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onSelectVideo(v.video_id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') onSelectVideo(v.video_id);
                      }}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 1.5,
                        minWidth: 0,
                        overflow: 'hidden',
                        p: 1.15,
                        borderRadius: 1.5,
                        backgroundColor: '#0D0D10',
                        border: '1px solid rgba(255,255,255,0.06)',
                        cursor: 'pointer',
                        '&:hover': {
                          borderColor: 'rgba(255,255,255,0.16)',
                          backgroundColor: '#141418',
                        },
                      }}
                    >
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
                          {v.title}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#71717A' }}>
                          {v.channel_name} • {v.content_type === 'short' ? 'Short' : 'Long-form'}
                        </Typography>
                      </Box>
                      <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                        <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 600 }}>
                          {formatCompactNumber(v.views)}
                        </Typography>
                        <Typography
                          variant="caption"
                          className="tabular-nums"
                          sx={{
                            color: v.status_badge === 'breakout' ? '#4ADE80' : '#A1A1AA',
                            fontWeight: 600,
                          }}
                        >
                          {formatOutlier(v.outlier_score)}
                        </Typography>
                      </Box>
                    </Box>
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>
        );
      }

      case 'ypp_progress':
        return <YppProgressWidget data={monetizationData} loading={loading} />;

      case 'chart_upload_pulse':
        return (
          <UploadPulseWidget
            videos={videos}
            height={h}
            loading={loading}
            onSelectVideo={onSelectVideo}
          />
        );

      default:
        return null;
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Overview Edit Bar */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Typography variant="caption" sx={{ color: '#71717A' }}>
          {editMode
            ? 'Drag or use arrows to reorder • W: S/M/L width • H: 1/2/3 height • Syncs across devices'
            : ''}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, ml: 'auto', flexWrap: 'wrap' }}>
          {editMode && (
            <>
              <Button
                size="small"
                variant="outlined"
                disabled={hiddenWidgets.length === 0}
                startIcon={<Plus size={14} />}
                onClick={(e) => setAddMenuAnchor(e.currentTarget)}
              >
                Add Widget{hiddenWidgets.length > 0 ? ` (${hiddenWidgets.length})` : ''}
              </Button>
              <Menu
                anchorEl={addMenuAnchor}
                open={Boolean(addMenuAnchor)}
                onClose={() => setAddMenuAnchor(null)}
              >
                {hiddenWidgets.map((hw) => (
                  <MenuItem key={hw.id} onClick={() => handleShow(hw.id)} sx={{ fontSize: '0.8125rem' }}>
                    + {WIDGET_LABELS[hw.id] ?? hw.id}
                  </MenuItem>
                ))}
              </Menu>
              <Button
                size="small"
                variant="text"
                startIcon={<RotateCcw size={13} />}
                onClick={() => commitLayout(DEFAULT_WIDGETS)}
              >
                Reset
              </Button>
            </>
          )}
          <Button
            size="small"
            variant={editMode ? 'contained' : 'outlined'}
            startIcon={editMode ? <Check size={14} /> : <LayoutGrid size={14} />}
            onClick={() => setEditMode((m) => !m)}
          >
            {editMode ? 'Done' : 'Edit Layout'}
          </Button>
        </Box>
      </Box>

      {/* 12-Col Dense CSS Grid supporting independent Width (S/M/L) & Height (1H/2H/3H) */}
      {visibleWidgets.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 6, textAlign: 'center' }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              All Overview widgets are hidden
            </Typography>
            <Button variant="contained" size="small" onClick={() => commitLayout(DEFAULT_WIDGETS)}>
              Restore Default Widgets
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'repeat(2, minmax(0, 1fr))',
              sm: 'repeat(6, minmax(0, 1fr))',
              md: 'repeat(12, minmax(0, 1fr))',
            },
            gridAutoRows: { xs: 'auto', md: 'minmax(124px, auto)' },
            gridAutoFlow: 'dense',
            gap: 1.75,
          }}
        >
          {visibleWidgets.map((widget, idx) => {
            const spans = cssGridSpan(widget);
            const h = resolveHeight(widget);
            const isOver = dragOverId === widget.id && dragId !== widget.id;
            return (
              <Box
                key={widget.id}
                onDragOver={(e) => {
                  if (!editMode) return;
                  e.preventDefault();
                  if (dragOverId !== widget.id) {
                    setDragOverId(widget.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverId === widget.id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDrop(widget.id);
                }}
                onDragEnd={() => {
                  setDragId(null);
                  setDragOverId(null);
                }}
                sx={{
                  ...spans,
                  minWidth: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  borderRadius: 2,
                  outline: isOver
                    ? '2px dashed #5E6AD2'
                    : editMode
                      ? '1px dashed rgba(255, 255, 255, 0.16)'
                      : 'none',
                  outlineOffset: 2,
                  opacity: dragId === widget.id ? 0.55 : 1,
                  transition: 'outline-color 120ms ease, opacity 120ms ease',
                }}
              >
                {editMode && (
                  <Box
                    draggable
                    onDragStart={() => setDragId(widget.id)}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 0.5,
                      px: 1,
                      py: 0.5,
                      mb: 0.5,
                      borderRadius: 1.5,
                      backgroundColor: '#14141A',
                      border: '1px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 0.5,
                        cursor: 'grab',
                        minWidth: 0,
                      }}
                    >
                      <GripVertical size={13} color="#71717A" aria-hidden="true" />
                      <Typography variant="caption" noWrap sx={{ color: '#D4D4D8', fontSize: '0.7rem', fontWeight: 500 }}>
                        {WIDGET_LABELS[widget.id] ?? widget.id}
                      </Typography>
                    </Box>

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.35, flexWrap: 'wrap' }}>
                      <IconButton
                        size="small"
                        disabled={idx === 0}
                        onClick={() => handleMove(widget.id, -1)}
                        aria-label={`Move ${WIDGET_LABELS[widget.id]} earlier`}
                        sx={{ p: 0.3, color: '#A1A1AA' }}
                      >
                        <ArrowUp size={12} />
                      </IconButton>
                      <IconButton
                        size="small"
                        disabled={idx === visibleWidgets.length - 1}
                        onClick={() => handleMove(widget.id, 1)}
                        aria-label={`Move ${WIDGET_LABELS[widget.id]} later`}
                        sx={{ p: 0.3, color: '#A1A1AA' }}
                      >
                        <ArrowDown size={12} />
                      </IconButton>

                      {/* Width presets */}
                      <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.62rem', ml: 0.25 }}>
                        W
                      </Typography>
                      {(['compact', 'half', 'full'] as WidgetSize[]).map((sz) => {
                        const active = widget.size === sz;
                        const label = sz === 'compact' ? 'S' : sz === 'half' ? 'M' : 'L';
                        return (
                          <Button
                            key={sz}
                            size="small"
                            onClick={() => handleResizeWidth(widget.id, sz)}
                            aria-label={`Set ${WIDGET_LABELS[widget.id]} width to ${sz}`}
                            sx={{
                              minWidth: 20,
                              minHeight: 20,
                              px: 0.4,
                              py: 0,
                              fontSize: '0.65rem',
                              fontWeight: 600,
                              borderRadius: 0.75,
                              backgroundColor: active ? '#5E6AD2' : 'transparent',
                              color: active ? '#FAFAFA' : '#A1A1AA',
                              '&:hover': {
                                backgroundColor: active ? '#5E6AD2' : 'rgba(255,255,255,0.08)',
                              },
                            }}
                          >
                            {label}
                          </Button>
                        );
                      })}

                      {/* Height presets */}
                      <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.62rem', ml: 0.25 }}>
                        H
                      </Typography>
                      {(['sm', 'md', 'lg'] as WidgetHeight[]).map((ht) => {
                        const active = h === ht;
                        const label = ht === 'sm' ? '1' : ht === 'md' ? '2' : '3';
                        return (
                          <Button
                            key={ht}
                            size="small"
                            onClick={() => handleResizeHeight(widget.id, ht)}
                            aria-label={`Set ${WIDGET_LABELS[widget.id]} height to ${label} row`}
                            sx={{
                              minWidth: 20,
                              minHeight: 20,
                              px: 0.4,
                              py: 0,
                              fontSize: '0.65rem',
                              fontWeight: 600,
                              borderRadius: 0.75,
                              backgroundColor: active ? '#38BDF8' : 'transparent',
                              color: active ? '#09090B' : '#A1A1AA',
                              '&:hover': {
                                backgroundColor: active ? '#38BDF8' : 'rgba(255,255,255,0.08)',
                              },
                            }}
                          >
                            {label}
                          </Button>
                        );
                      })}

                      <IconButton
                        size="small"
                        onClick={() => handleHide(widget.id)}
                        aria-label={`Remove ${WIDGET_LABELS[widget.id]}`}
                        sx={{ p: 0.3, color: '#71717A', '&:hover': { color: '#FB7185' } }}
                      >
                        <X size={13} />
                      </IconButton>
                    </Box>
                  </Box>
                )}
                <Box sx={{ flex: 1, minHeight: 0 }}>{renderWidgetBody(widget)}</Box>
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
};
