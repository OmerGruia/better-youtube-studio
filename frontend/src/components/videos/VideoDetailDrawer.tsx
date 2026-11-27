import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Divider,
  Drawer,
  Grid,
  IconButton,
  Skeleton,
  Stack,
  TextField,
  Tooltip as MuiTooltip,
  Typography,
} from '@mui/material';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Check,
  ExternalLink,
  Flame,
  Heart,
  MessageSquare,
  Plus,
  RefreshCw,
  Tag,
  TrendingDown,
  X,
} from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import {
  useComments,
  useDeleteVideoTag,
  useHeartComment,
  useSyncComments,
  useUpdateVideoNotes,
  useUpdateVideoTags,
  useVideoDetail,
} from '../../hooks/useDashboardData';
import {
  formatCompactNumber,
  formatDuration,
  formatExactNumber,
  formatOutlier,
  formatPercent,
  formatShortDateTime,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';

interface VideoDetailDrawerProps {
  videoId: string | null;
  onClose: () => void;
}

const SUGGESTED_TAG_KEYS = ['framing', 'cold_open', 'music', 'publish_hour', 'hook_type'];

export const VideoDetailDrawer: React.FC<VideoDetailDrawerProps> = ({
  videoId,
  onClose,
}) => {
  const qc = useQueryClient();
  const { data: video, isLoading } = useVideoDetail(videoId);
  const notesMutation = useUpdateVideoNotes(videoId ?? '');
  const tagsMutation = useUpdateVideoTags(videoId ?? '');
  const deleteTagMutation = useDeleteVideoTag(videoId ?? '');
  const deepRefreshMutation = useMutation({
    mutationFn: () => api.refreshVideoStudio(videoId!),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['video-detail', videoId] });
      qc.invalidateQueries({ queryKey: ['videos'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
    },
  });
  const commentsQuery = useComments({ video_id: videoId ?? undefined });
  const syncCommentsMutation = useSyncComments();
  const heartCommentMutation = useHeartComment();
  const [heartBusyId, setHeartBusyId] = useState<string | null>(null);

  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);
  const [newTagKey, setNewTagKey] = useState('');
  const [newTagValue, setNewTagValue] = useState('');

  useEffect(() => {
    setNotesDraft(video?.notes ?? '');
    setNotesSaved(false);
  }, [video?.video_id, video?.notes]);

  const handleSaveNotes = () => {
    if (!videoId) return;
    notesMutation.mutate(notesDraft, {
      onSuccess: () => {
        setNotesSaved(true);
        setTimeout(() => setNotesSaved(false), 1800);
      },
    });
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const k = newTagKey.trim();
    const v = newTagValue.trim();
    if (!videoId || !k || !v) return;
    tagsMutation.mutate(
      { tags: { [k]: v }, replace: false },
      {
        onSuccess: () => {
          setNewTagKey('');
          setNewTagValue('');
        },
      },
    );
  };

  return (
    <Drawer
      anchor="right"
      open={Boolean(videoId)}
      onClose={onClose}
      PaperProps={{
        sx: {
          width: { xs: '100vw', sm: 580, md: 640 },
          p: 0,
        },
      }}
    >
      {/* Sticky Drawer Header */}
      <Box
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          px: { xs: 1.75, sm: 2.5 },
          pt: 'calc(env(safe-area-inset-top, 0px) + 12px)',
          pb: 1.5,
          flexShrink: 0,
          backgroundColor: '#0D0D10',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <Typography
          variant="subtitle2"
          noWrap
          sx={{ color: '#A1A1AA', fontWeight: 600, minWidth: 0 }}
        >
          Video Deep-Dive
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
          {video && (
            <>
              <Button
                size="small"
                variant="outlined"
                disabled={deepRefreshMutation.isPending}
                onClick={() => deepRefreshMutation.mutate()}
                sx={{ whiteSpace: 'nowrap', px: { xs: 1, sm: 1.5 } }}
                startIcon={
                  <RefreshCw
                    size={12}
                    style={{
                      animation: deepRefreshMutation.isPending ? 'spin 1s linear infinite' : undefined,
                    }}
                  />
                }
              >
                {deepRefreshMutation.isPending ? 'Fetching…' : 'Deep Sync'}
              </Button>
              <Button
                size="small"
                variant="outlined"
                component="a"
                href={`https://www.youtube.com/watch?v=${video.video_id}`}
                target="_blank"
                rel="noreferrer"
                sx={{ whiteSpace: 'nowrap', px: { xs: 1, sm: 1.5 } }}
                endIcon={<ExternalLink size={12} />}
              >
                YouTube
              </Button>
            </>
          )}
          <IconButton
            size="small"
            onClick={onClose}
            aria-label="Close video detail drawer"
            sx={{ color: '#A1A1AA' }}
          >
            <X size={18} />
          </IconButton>
        </Box>
      </Box>

      <Box
        sx={{
          p: { xs: 2, sm: 2.5 },
          pb: 'calc(env(safe-area-inset-bottom, 0px) + 24px)',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 2.25,
        }}
      >
        {isLoading || !video ? (
          <Stack spacing={2}>
            <Skeleton variant="rounded" height={88} sx={{ bgcolor: '#141418' }} />
            <Skeleton variant="rounded" height={220} sx={{ bgcolor: '#141418' }} />
            <Skeleton variant="rounded" height={140} sx={{ bgcolor: '#141418' }} />
          </Stack>
        ) : (
          <>
            {/* Video Identity & Outlier Banner */}
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
                <Box
                  component="img"
                  src={video.thumbnail_url || `https://i.ytimg.com/vi/${video.video_id}/hqdefault.jpg`}
                  alt=""
                  sx={{
                    width: { xs: 108, sm: 128 },
                    height: { xs: 62, sm: 72 },
                    borderRadius: 1.5,
                    objectFit: 'cover',
                    border: '1px solid rgba(255,255,255,0.1)',
                    flexShrink: 0,
                  }}
                />
                <Typography
                  variant="h6"
                  sx={{
                    lineHeight: 1.3,
                    fontSize: { xs: '1rem', sm: '1.125rem' },
                    minWidth: 0,
                    flex: 1,
                  }}
                >
                  {video.title}
                </Typography>
              </Box>

              {/* Full-width metadata strip */}
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 0.75,
                  px: 1.25,
                  py: 0.9,
                  borderRadius: 1.5,
                  backgroundColor: '#111114',
                  border: '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75 }}>
                  <Chip
                    size="small"
                    label={video.content_type === 'short' ? 'Short' : 'Long-form'}
                    sx={{
                      height: 22,
                      fontSize: '0.7rem',
                      backgroundColor:
                        video.content_type === 'short'
                          ? 'rgba(56, 189, 248, 0.14)'
                          : 'rgba(167, 139, 250, 0.14)',
                      color: video.content_type === 'short' ? '#38BDF8' : '#A78BFA',
                    }}
                  />
                  {video.status_badge === 'breakout' && (
                    <Chip
                      size="small"
                      icon={<Flame size={12} color="#4ADE80" />}
                      label={`${formatOutlier(video.outlier_score)} Breakout`}
                      sx={{
                        height: 22,
                        fontSize: '0.7rem',
                        backgroundColor: 'rgba(34, 197, 94, 0.14)',
                        color: '#4ADE80',
                        border: '1px solid rgba(34, 197, 94, 0.3)',
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                  )}
                  {video.status_badge === 'flatlined' && (
                    <Chip
                      size="small"
                      icon={<TrendingDown size={12} color="#FB7185" />}
                      label={`${formatOutlier(video.outlier_score)} Flatlined`}
                      sx={{
                        height: 22,
                        fontSize: '0.7rem',
                        backgroundColor: 'rgba(244, 63, 94, 0.14)',
                        color: '#FB7185',
                        border: '1px solid rgba(244, 63, 94, 0.3)',
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                  )}
                  <Typography variant="caption" className="tabular-nums" sx={{ color: '#A1A1AA' }}>
                    {video.channel_name} · {formatShortDateTime(video.published_at)}
                  </Typography>
                </Box>
                {video.channel_30d_median_views !== null && (
                  <Typography variant="caption" className="tabular-nums" sx={{ color: '#71717A' }}>
                    30d median: {formatCompactNumber(video.channel_30d_median_views)} · Outlier:{' '}
                    <span style={{ color: '#E4E4E7', fontWeight: 600 }}>
                      {formatOutlier(video.outlier_score)}
                    </span>
                  </Typography>
                )}
              </Box>
            </Box>

            {/* 1h / 6h / 24h / 48h Velocity Milestones */}
            <Box
              sx={{
                p: 1.75,
                borderRadius: 2,
                backgroundColor: '#111114',
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <Typography variant="subtitle2" sx={{ mb: 1.25, color: '#E4E4E7' }}>
                Velocity Curve (1h / 6h / 24h / 48h)
              </Typography>
              <Grid container spacing={1.25} sx={{ mb: 2 }}>
                {[
                  { label: '1h Views', value: formatCompactNumber(video.milestones.views_1h) },
                  { label: '6h Views', value: formatCompactNumber(video.milestones.views_6h) },
                  { label: '24h Views', value: formatCompactNumber(video.milestones.views_24h) },
                  { label: '48h Views', value: formatCompactNumber(video.milestones.views_48h) },
                ].map((m) => (
                  <Grid item xs={3} key={m.label}>
                    <Box
                      sx={{
                        p: 1,
                        borderRadius: 1.25,
                        backgroundColor: '#09090B',
                        border: '1px solid rgba(255,255,255,0.06)',
                      }}
                    >
                      <Typography variant="caption" sx={{ color: '#71717A', display: 'block', fontSize: '0.68rem' }}>
                        {m.label}
                      </Typography>
                      <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 600 }}>
                        {m.value}
                      </Typography>
                    </Box>
                  </Grid>
                ))}
              </Grid>

              {video.velocity_curve.length < 2 ? (
                <Typography variant="caption" sx={{ color: '#71717A' }}>
                  Waiting for additional sync snapshots to plot the velocity curve (recorded automatically on each sync).
                </Typography>
              ) : (
                <Box sx={{ width: '100%', height: 190 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={video.velocity_curve}
                      margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="velFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#38BDF8" stopOpacity={0.3} />
                          <stop offset="100%" stopColor="#38BDF8" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                      <XAxis
                        dataKey="hours_since_publish"
                        tickFormatter={(h) => `${h}h`}
                        tick={{ fill: '#71717A', fontSize: 11 }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => formatCompactNumber(Number(v))}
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
                        labelFormatter={(h) => `${h}h since publish`}
                        formatter={(val: number, name: string) => [
                          formatExactNumber(val),
                          name === 'views' ? 'Total Views' : 'Views/hr',
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="views"
                        stroke="#38BDF8"
                        strokeWidth={2}
                        fill="url(#velFill)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </Box>
              )}
            </Box>

            {/* Full Metric Breakdown */}
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1.25, color: '#E4E4E7' }}>
                Metric Breakdown
              </Typography>
              {video.age_hours !== null &&
                video.age_hours < 48 &&
                (video.avg_pct_viewed === null || video.avd_seconds === null) && (
                  <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 1 }}>
                    Note: YouTube Studio typically takes 24–48h to publish Retention &amp; AVD for new uploads.
                  </Typography>
                )}
              <Grid container spacing={1}>
                {[
                  { label: 'Views', value: formatExactNumber(video.views) },
                  { label: 'Watch Hours', value: formatCompactNumber(video.watch_time_hours), tooltip: METRIC_TOOLTIPS.watchHours },
                  { label: 'Subs Gained', value: `+${formatExactNumber(video.subs_gained)}`, tooltip: METRIC_TOOLTIPS.subs },
                  { label: 'VVSA (Viewed)', value: formatPercent(video.viewed_pct), tooltip: METRIC_TOOLTIPS.vvsa },
                  { label: 'Swiped Away', value: formatPercent(video.swiped_away_pct), tooltip: METRIC_TOOLTIPS.swipedAway },
                  { label: 'Retention', value: formatPercent(video.avg_pct_viewed), tooltip: METRIC_TOOLTIPS.avgPctViewed },
                  { label: 'Loop %', value: formatPercent(video.loop_pct), tooltip: METRIC_TOOLTIPS.loopPct },
                  { label: 'Impressions', value: formatCompactNumber(video.impressions), tooltip: METRIC_TOOLTIPS.impressions },
                  { label: 'CTR', value: formatPercent(video.ctr_pct), tooltip: METRIC_TOOLTIPS.ctr },
                  { label: 'AVD', value: formatDuration(video.avd_seconds), tooltip: METRIC_TOOLTIPS.avd },
                  { label: 'Likes', value: formatExactNumber(video.likes) },
                  { label: 'Comments', value: formatExactNumber(video.comments), tooltip: METRIC_TOOLTIPS.comments },
                  { label: 'Likes / View', value: formatPercent(video.likes_per_view_pct), tooltip: METRIC_TOOLTIPS.likesPerView },
                ].map((metric) => (
                  <Grid item xs={4} sm={3} key={metric.label}>
                    <MuiTooltip
                      title={metric.tooltip ?? ''}
                      disableHoverListener={!metric.tooltip}
                      arrow
                      placement="top"
                    >
                      <Box
                        sx={{
                          p: 1.1,
                          borderRadius: 1.25,
                          backgroundColor: '#111114',
                          border: '1px solid rgba(255,255,255,0.07)',
                          cursor: metric.tooltip ? 'help' : 'default',
                        }}
                      >
                        <Typography
                          variant="caption"
                          sx={{
                            color: '#71717A',
                            display: 'block',
                            fontSize: '0.68rem',
                            textDecoration: metric.tooltip ? 'underline dotted rgba(113,113,122,0.5)' : 'none',
                            textUnderlineOffset: '2px',
                          }}
                        >
                          {metric.label}
                        </Typography>
                        <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 600 }}>
                          {metric.value}
                        </Typography>
                      </Box>
                    </MuiTooltip>
                  </Grid>
                ))}
              </Grid>
            </Box>

            <Divider sx={{ borderColor: 'rgba(255,255,255,0.08)' }} />

            {/* Custom Key-Value Tag Editor */}
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1.25 }}>
                <Tag size={14} color="#A78BFA" aria-hidden="true" />
                <Typography variant="subtitle2" sx={{ color: '#E4E4E7' }}>
                  Experiment Tags
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 1.5 }}>
                {Object.entries(video.tags).length === 0 ? (
                  <Typography variant="caption" sx={{ color: '#71717A' }}>
                    No tags yet. Add dimensions like framing, cold_open, or music to compare in A/B Experiments.
                  </Typography>
                ) : (
                  Object.entries(video.tags).map(([k, v]) => (
                    <Chip
                      key={k}
                      size="small"
                      label={`${k}: ${v}`}
                      onDelete={() => deleteTagMutation.mutate(k)}
                      sx={{
                        backgroundColor: 'rgba(94, 106, 210, 0.16)',
                        color: '#E4E4E7',
                        border: '1px solid rgba(94, 106, 210, 0.32)',
                      }}
                    />
                  ))
                )}
              </Box>

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1.25 }}>
                {SUGGESTED_TAG_KEYS.map((preset) => (
                  <Chip
                    key={preset}
                    size="small"
                    variant="outlined"
                    label={`+ ${preset}`}
                    onClick={() => setNewTagKey(preset)}
                    sx={{
                      height: 22,
                      fontSize: '0.68rem',
                      borderColor: 'rgba(255,255,255,0.12)',
                      color: '#A1A1AA',
                    }}
                  />
                ))}
              </Box>

              <Box
                component="form"
                onSubmit={handleAddTag}
                sx={{
                  display: 'flex',
                  flexDirection: { xs: 'column', sm: 'row' },
                  gap: 1,
                  alignItems: { xs: 'stretch', sm: 'center' },
                }}
              >
                <TextField
                  placeholder="Key (e.g. cold_open)"
                  value={newTagKey}
                  onChange={(e) => setNewTagKey(e.target.value)}
                  sx={{ flex: 1 }}
                />
                <TextField
                  placeholder="Value (e.g. visual_hook)"
                  value={newTagValue}
                  onChange={(e) => setNewTagValue(e.target.value)}
                  sx={{ flex: 1 }}
                />
                <Button
                  type="submit"
                  variant="outlined"
                  disabled={!newTagKey.trim() || !newTagValue.trim() || tagsMutation.isPending}
                  startIcon={<Plus size={14} />}
                >
                  Add
                </Button>
              </Box>
            </Box>

            <Divider sx={{ borderColor: 'rgba(255,255,255,0.08)' }} />

            {/* Per-Video Comments & Hearting */}
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.25 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <MessageSquare size={14} color="#38BDF8" aria-hidden="true" />
                  <Typography variant="subtitle2" sx={{ color: '#E4E4E7' }}>
                    Comments ({commentsQuery.data?.length ?? 0})
                  </Typography>
                </Box>
                <Button
                  size="small"
                  variant="outlined"
                  disabled={syncCommentsMutation.isPending}
                  onClick={() =>
                    syncCommentsMutation.mutate({
                      channel_id: video.channel_id,
                      video_id: video.video_id,
                    })
                  }
                  startIcon={
                    <RefreshCw
                      size={12}
                      style={{
                        animation: syncCommentsMutation.isPending ? 'spin 1s linear infinite' : undefined,
                      }}
                    />
                  }
                >
                  {syncCommentsMutation.isPending ? 'Fetching…' : 'Fetch Comments'}
                </Button>
              </Box>

              {(commentsQuery.data ?? []).length === 0 ? (
                <Typography variant="caption" sx={{ color: '#71717A' }}>
                  No cached comments for this video yet. Click Fetch Comments to load them from YouTube Studio.
                </Typography>
              ) : (
                <Stack spacing={1}>
                  {(commentsQuery.data ?? []).slice(0, 15).map((c) => {
                    const toggling = heartBusyId === c.comment_id;
                    return (
                      <Box
                        key={c.comment_id}
                        sx={{
                          p: 1.25,
                          borderRadius: 1.5,
                          backgroundColor: '#111114',
                          border: '1px solid rgba(255,255,255,0.07)',
                        }}
                      >
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 0.4 }}>
                          <Typography variant="caption" sx={{ fontWeight: 600, color: '#E4E4E7' }}>
                            {c.author_name}{' '}
                            {c.published_text && (
                              <span style={{ fontWeight: 400, color: '#71717A' }}>• {c.published_text}</span>
                            )}
                          </Typography>
                          <Button
                            size="small"
                            variant="text"
                            disabled={toggling}
                            onClick={() => {
                              setHeartBusyId(c.comment_id);
                              heartCommentMutation.mutate(
                                { commentId: c.comment_id, heart: !c.is_hearted },
                                { onSettled: () => setHeartBusyId(null) },
                              );
                            }}
                            startIcon={
                              <Heart
                                size={12}
                                fill={c.is_hearted ? '#F43F5E' : 'none'}
                                color={c.is_hearted ? '#F43F5E' : '#A1A1AA'}
                              />
                            }
                            sx={{
                              minHeight: 22,
                              py: 0,
                              px: 0.75,
                              fontSize: '0.7rem',
                              color: c.is_hearted ? '#FB7185' : '#A1A1AA',
                            }}
                          >
                            {toggling ? '…' : c.is_hearted ? 'Hearted' : 'Heart'}
                          </Button>
                        </Box>
                        <Typography variant="body2" sx={{ color: '#D4D4D8', fontSize: '0.8rem', whiteSpace: 'pre-wrap' }}>
                          {c.text}
                        </Typography>
                      </Box>
                    );
                  })}
                </Stack>
              )}
            </Box>

            <Divider sx={{ borderColor: 'rgba(255,255,255,0.08)' }} />

            {/* Local Notes Editor */}
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="subtitle2" sx={{ color: '#E4E4E7' }}>
                  Local Creator Notes
                </Typography>
                {notesSaved && (
                  <Typography
                    variant="caption"
                    sx={{ color: '#4ADE80', display: 'inline-flex', alignItems: 'center', gap: 0.4 }}
                  >
                    <Check size={12} /> Saved
                  </Typography>
                )}
              </Box>
              <TextField
                multiline
                minRows={3}
                maxRows={8}
                fullWidth
                placeholder="Write retention observations, thumbnail/hook notes, or next-iteration takeaways…"
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
              />
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
                <Button
                  variant="contained"
                  size="small"
                  disabled={notesMutation.isPending || notesDraft === (video.notes ?? '')}
                  onClick={handleSaveNotes}
                >
                  {notesMutation.isPending ? 'Saving…' : 'Save Notes'}
                </Button>
              </Box>
            </Box>
          </>
        )}
      </Box>
    </Drawer>
  );
};
