import React, { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Grid,
  IconButton,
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
  ContentFilter,
  DateRangeFilter,
  OverviewResponse,
  OverviewWidgetConfig,
  QueueFeedResponse,
  WidgetSize,
} from '../../api/types';
import { useOverviewLayout, useSaveOverviewLayout } from '../../hooks/useDashboardData';
import {
  formatCompactNumber,
  formatOutlier,
  formatPercent,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';
import { QueuedVideosWidget } from './QueuedVideosWidget';
import { SubscriberWidget } from './SubscriberWidget';
import { VelocityWatchlist } from './VelocityWatchlist';

interface OverviewViewProps {
  data?: OverviewResponse;
  queueData?: QueueFeedResponse;
  loading: boolean;
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  onSelectVideo: (videoId: string) => void;
}

const DEFAULT_WIDGETS: OverviewWidgetConfig[] = [
  { id: 'subscribers', size: 'half', visible: true },
  { id: 'kpi_views', size: 'compact', visible: true },
  { id: 'kpi_watch_hours', size: 'compact', visible: true },
  { id: 'kpi_subs_gained', size: 'compact', visible: true },
  { id: 'kpi_vvsa_ctr', size: 'compact', visible: true },
  { id: 'kpi_avg_pct_viewed', size: 'compact', visible: true },
  { id: 'kpi_breakouts', size: 'compact', visible: true },
  { id: 'kpi_comments', size: 'compact', visible: true },
  { id: 'chart_daily_views', size: 'half', visible: true },
  { id: 'chart_watch_hours', size: 'half', visible: true },
  { id: 'live_watchlist', size: 'half', visible: true },
  { id: 'queued_videos', size: 'half', visible: true },
  { id: 'top_performers', size: 'half', visible: true },
];

const WIDGET_LABELS: Record<string, string> = {
  subscribers: 'Subscriber Count & Milestone',
  kpi_views: 'Views KPI',
  kpi_watch_hours: 'Watch Hours KPI',
  kpi_subs_gained: 'Subs Gained KPI',
  kpi_vvsa_ctr: 'Avg VVSA / CTR KPI',
  kpi_avg_pct_viewed: 'Avg % Viewed KPI',
  kpi_breakouts: 'Breakouts KPI',
  kpi_comments: 'Comments KPI',
  chart_daily_views: 'Daily Views Trend',
  chart_watch_hours: 'Watch Hours & Subscribers Chart',
  live_watchlist: 'Live Velocity Watchlist (<24h)',
  queued_videos: 'Queued Videos (Upcoming)',
  top_performers: 'Top Outliers in Range',
};

function gridPropsForSize(size: WidgetSize, widgetId: string): { xs: number; sm?: number; md?: number; lg?: number } {
  const isChartOrList =
    widgetId === 'subscribers' ||
    widgetId.startsWith('chart_') ||
    widgetId === 'live_watchlist' ||
    widgetId === 'queued_videos' ||
    widgetId === 'top_performers';

  if (size === 'full') return { xs: 12 };
  if (size === 'half') return { xs: 12, md: 6 };
  // compact
  if (isChartOrList) return { xs: 12, sm: 6, lg: 4 };
  return { xs: 6, sm: 4, lg: 3 };
}

interface KpiCardProps {
  label: string;
  tooltip?: string;
  value: string;
  sublabel?: string;
  icon: React.ReactNode;
}

const KpiCard: React.FC<KpiCardProps> = ({ label, tooltip, value, sublabel, icon }) => (
  <Card sx={{ height: '100%' }}>
    <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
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
        <Box sx={{ color: '#71717A', display: 'flex' }} aria-hidden="true">
          {icon}
        </Box>
      </Box>
      <Typography
        className="tabular-nums"
        sx={{ fontSize: { xs: '1.3rem', sm: '1.5rem' }, fontWeight: 600, letterSpacing: '-0.02em', color: '#FAFAFA' }}
      >
        {value}
      </Typography>
      {sublabel && (
        <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mt: 0.4 }}>
          {sublabel}
        </Typography>
      )}
    </CardContent>
  </Card>
);

export const OverviewView: React.FC<OverviewViewProps> = ({
  data,
  queueData,
  loading,
  contentType,
  dateRange,
  onSelectVideo,
}) => {
  const layoutQuery = useOverviewLayout();
  const saveLayout = useSaveOverviewLayout();

  const [editMode, setEditMode] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [addMenuAnchor, setAddMenuAnchor] = useState<null | HTMLElement>(null);

  // Merge saved layout with any newly introduced default widgets so nothing is ever lost
  const widgets = useMemo<OverviewWidgetConfig[]>(() => {
    const saved = layoutQuery.data?.widgets;
    if (!saved || saved.length === 0) return DEFAULT_WIDGETS;
    const knownIds = new Set(DEFAULT_WIDGETS.map((w) => w.id));
    const filtered = saved.filter((w) => knownIds.has(w.id));
    const presentIds = new Set(filtered.map((w) => w.id));
    const missing = DEFAULT_WIDGETS.filter((w) => !presentIds.has(w.id));
    return [...filtered, ...missing];
  }, [layoutQuery.data]);

  const visibleWidgets = useMemo(() => widgets.filter((w) => w.visible), [widgets]);
  const hiddenWidgets = useMemo(() => widgets.filter((w) => !w.visible), [widgets]);

  const commitLayout = (next: OverviewWidgetConfig[]) => {
    saveLayout.mutate({ widgets: next });
  };

  const handleResize = (id: string, size: WidgetSize) => {
    commitLayout(widgets.map((w) => (w.id === id ? { ...w, size } : w)));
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
      <Grid container spacing={2}>
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <Grid item xs={6} sm={4} lg={3} key={i}>
            <Skeleton variant="rounded" height={104} sx={{ bgcolor: '#141418' }} />
          </Grid>
        ))}
        <Grid item xs={12}>
          <Skeleton variant="rounded" height={300} sx={{ bgcolor: '#141418' }} />
        </Grid>
      </Grid>
    );
  }

  const kpis = data?.kpis;
  const trends = data?.daily_trends ?? [];

  const renderWidgetBody = (widgetId: string): React.ReactNode => {
    switch (widgetId) {
      case 'subscribers':
        return (
          <SubscriberWidget
            totalSubscribers={kpis?.total_subscribers}
            subsGained={kpis?.total_subs_gained ?? 0}
            dateRange={dateRange}
          />
        );
      case 'kpi_views':
        return (
          <KpiCard
            label="Views"
            value={formatCompactNumber(kpis?.total_views ?? 0)}
            sublabel={`${kpis?.video_count ?? 0} videos in window`}
            icon={<Eye size={15} strokeWidth={1.75} />}
          />
        );
      case 'kpi_watch_hours':
        return (
          <KpiCard
            label="Watch Hours"
            tooltip={METRIC_TOOLTIPS.watchHours}
            value={formatCompactNumber(kpis?.total_watch_hours ?? 0)}
            sublabel="Total watch time"
            icon={<Clock size={15} strokeWidth={1.75} />}
          />
        );
      case 'kpi_subs_gained':
        return (
          <KpiCard
            label="Subs Gained"
            tooltip={METRIC_TOOLTIPS.subs}
            value={`+${formatCompactNumber(kpis?.total_subs_gained ?? 0)}`}
            sublabel="Net new subscribers"
            icon={<UserPlus size={15} strokeWidth={1.75} />}
          />
        );
      case 'kpi_vvsa_ctr':
        return (
          <KpiCard
            label={contentType === 'long_form' ? 'Avg CTR' : 'Avg VVSA'}
            tooltip={contentType === 'long_form' ? METRIC_TOOLTIPS.ctr : METRIC_TOOLTIPS.vvsa}
            value={
              contentType === 'long_form'
                ? formatPercent(kpis?.avg_ctr_pct)
                : formatPercent(kpis?.avg_viewed_pct)
            }
            sublabel={contentType === 'long_form' ? 'Impressions CTR' : 'Viewed vs Swiped'}
            icon={<MousePointerClick size={15} strokeWidth={1.75} />}
          />
        );
      case 'kpi_avg_pct_viewed':
        return (
          <KpiCard
            label="Avg % Viewed"
            tooltip={METRIC_TOOLTIPS.avgPctViewed}
            value={formatPercent(kpis?.avg_pct_viewed)}
            sublabel={
              contentType === 'all' && kpis?.avg_ctr_pct != null
                ? `Long CTR ${formatPercent(kpis.avg_ctr_pct)}`
                : 'Retention average'
            }
            icon={<Percent size={15} strokeWidth={1.75} />}
          />
        );
      case 'kpi_breakouts':
        return (
          <KpiCard
            label="Breakouts"
            tooltip={METRIC_TOOLTIPS.breakouts}
            value={String(kpis?.breakout_count ?? 0)}
            sublabel="Above outlier median"
            icon={<Flame size={15} strokeWidth={1.75} color="#22C55E" />}
          />
        );
      case 'kpi_comments':
        return (
          <KpiCard
            label="Comments"
            tooltip={METRIC_TOOLTIPS.comments}
            value={formatCompactNumber(kpis?.total_comments ?? 0)}
            sublabel="Total viewer comments"
            icon={<MessageSquare size={15} strokeWidth={1.75} color="#38BDF8" />}
          />
        );
      case 'chart_daily_views':
        return (
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25 }}>
              <Box sx={{ mb: 2 }}>
                <Typography variant="h6">Daily Views Trend</Typography>
                <Typography variant="caption" sx={{ color: '#71717A' }}>
                  Aggregated across selected channels and content filter
                </Typography>
              </Box>
              {trends.length === 0 ? (
                <Box sx={{ py: 8, textAlign: 'center', color: '#71717A', fontSize: '0.82rem' }}>
                  No daily time-series rows yet. Upload YouTube Studio Totals/Chart CSV or sync a channel.
                </Box>
              ) : (
                <Box sx={{ width: '100%', height: 250 }}>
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
                        width={48}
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
      case 'chart_watch_hours':
        return (
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25 }}>
              <Typography variant="h6" sx={{ mb: 0.25 }}>
                Watch Hours &amp; Subscribers
              </Typography>
              <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 2 }}>
                Daily watch-time distribution
              </Typography>
              {trends.length === 0 ? (
                <Box sx={{ py: 8, textAlign: 'center', color: '#71717A', fontSize: '0.82rem' }}>
                  No daily watch-time data available yet.
                </Box>
              ) : (
                <Box sx={{ width: '100%', height: 250 }}>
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
                        width={44}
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
      case 'live_watchlist':
        return (
          <VelocityWatchlist
            videos={data?.live_watchlist ?? []}
            onSelectVideo={onSelectVideo}
          />
        );
      case 'queued_videos':
        return <QueuedVideosWidget queueData={queueData} />;
      case 'top_performers':
        return (
          <Card sx={{ height: '100%' }}>
            <CardContent sx={{ p: 2.25 }}>
              <Typography variant="h6" sx={{ mb: 1.75 }}>
                Top Outliers in Range
              </Typography>
              {(data?.top_performers ?? []).length === 0 ? (
                <Typography variant="body2" sx={{ color: '#71717A' }}>
                  No videos in this date range.
                </Typography>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {(data?.top_performers ?? []).map((v) => (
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
                        p: 1.25,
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
                      <Box sx={{ minWidth: 0 }}>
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
            ? 'Drag widgets or use arrows to reorder • Pick S / M / L width • Changes sync across devices'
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

      {/* Customizable Responsive Widget Grid */}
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
        <Grid container spacing={1.75}>
          {visibleWidgets.map((widget, idx) => {
            const gp = gridPropsForSize(widget.size, widget.id);
            const isOver = dragOverId === widget.id && dragId !== widget.id;
            return (
              <Grid
                item
                key={widget.id}
                xs={gp.xs}
                sm={gp.sm}
                md={gp.md}
                lg={gp.lg}
                draggable={editMode}
                onDragStart={() => setDragId(widget.id)}
                onDragOver={(e) => {
                  if (!editMode) return;
                  e.preventDefault();
                  setDragOverId(widget.id);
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
              >
                <Box
                  sx={{
                    height: '100%',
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
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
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

                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
                        {/* Touch-friendly reorder arrows */}
                        <IconButton
                          size="small"
                          disabled={idx === 0}
                          onClick={() => handleMove(widget.id, -1)}
                          aria-label={`Move ${WIDGET_LABELS[widget.id]} earlier`}
                          sx={{ p: 0.35, color: '#A1A1AA' }}
                        >
                          <ArrowUp size={12} />
                        </IconButton>
                        <IconButton
                          size="small"
                          disabled={idx === visibleWidgets.length - 1}
                          onClick={() => handleMove(widget.id, 1)}
                          aria-label={`Move ${WIDGET_LABELS[widget.id]} later`}
                          sx={{ p: 0.35, color: '#A1A1AA' }}
                        >
                          <ArrowDown size={12} />
                        </IconButton>

                        {/* Width presets: Compact (S) / Half (M) / Full (L) */}
                        {(['compact', 'half', 'full'] as WidgetSize[]).map((sz) => {
                          const active = widget.size === sz;
                          const label = sz === 'compact' ? 'S' : sz === 'half' ? 'M' : 'L';
                          return (
                            <Button
                              key={sz}
                              size="small"
                              onClick={() => handleResize(widget.id, sz)}
                              aria-label={`Set ${WIDGET_LABELS[widget.id]} width to ${sz}`}
                              sx={{
                                minWidth: 22,
                                minHeight: 22,
                                px: 0.5,
                                py: 0,
                                fontSize: '0.68rem',
                                fontWeight: 600,
                                borderRadius: 1,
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

                        <IconButton
                          size="small"
                          onClick={() => handleHide(widget.id)}
                          aria-label={`Remove ${WIDGET_LABELS[widget.id]}`}
                          sx={{ p: 0.35, color: '#71717A', '&:hover': { color: '#FB7185' } }}
                        >
                          <X size={13} />
                        </IconButton>
                      </Box>
                    </Box>
                  )}
                  <Box sx={{ flex: 1 }}>{renderWidgetBody(widget.id)}</Box>
                </Box>
              </Grid>
            );
          })}
        </Grid>
      )}
    </Box>
  );
};
