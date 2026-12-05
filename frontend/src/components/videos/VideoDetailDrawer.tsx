import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Check,
  ExternalLink,
  Heart,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  Drawer,
  Input,
  SkeletonPanel,
  StatusBadge,
  SurfacePanel,
  useAppToast,
} from '@/components/ui';
import { api } from '../../api/client';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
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
  formatSignedExact,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';

interface VideoDetailDrawerProps {
  videoId: string | null;
  onClose: () => void;
}

const SUGGESTED_TAG_KEYS = ['framing', 'cold_open', 'music', 'publish_hour', 'hook_type'];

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
  fontSize: '11.5px',
  marginBottom: '2px',
};

export const VideoDetailDrawer: React.FC<VideoDetailDrawerProps> = ({
  videoId,
  onClose,
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const qc = useQueryClient();
  const { notify } = useAppToast();
  const velGradId = `bysVelFill-${useId().replace(/:/g, '')}`;
  const notesSavedTimerRef = useRef<number | null>(null);

  const { data: video, isLoading, isError, error, refetch } = useVideoDetail(videoId);
  const notesMutation = useUpdateVideoNotes(videoId ?? '');
  const tagsMutation = useUpdateVideoTags(videoId ?? '');
  const deleteTagMutation = useDeleteVideoTag(videoId ?? '');
  const deepRefreshMutation = useMutation({
    mutationFn: (vid: string) => api.refreshVideoStudio(vid),
    onSuccess: (_res, vid) => {
      qc.invalidateQueries({ queryKey: ['video-detail', vid] });
      qc.invalidateQueries({ queryKey: ['videos'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      notify({
        tone: 'info',
        title: 'Deep Studio metrics refreshed.',
      });
    },
    onError: (err) => {
      notify({
        tone: 'error',
        title: err instanceof Error ? err.message : 'Deep Studio sync failed',
      });
    },
  });
  const commentsQuery = useComments({ video_id: videoId ?? undefined }, Boolean(videoId));
  const syncCommentsMutation = useSyncComments();
  const heartCommentMutation = useHeartComment();
  const [heartBusyIds, setHeartBusyIds] = useState<Set<string>>(() => new Set());
  const [poppedHeartIds, setPoppedHeartIds] = useState<Set<string>>(() => new Set());

  const clearPoppedHeart = (commentId: string) => {
    setPoppedHeartIds((prev) => {
      if (!prev.has(commentId)) return prev;
      const next = new Set(prev);
      next.delete(commentId);
      return next;
    });
  };

  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);
  const [newTagKey, setNewTagKey] = useState('');
  const [newTagValue, setNewTagValue] = useState('');

  useEffect(() => {
    setNotesDraft(video?.notes ?? '');
    setNotesSaved(false);
  }, [video?.video_id, video?.notes]);

  useEffect(() => {
    setNewTagKey('');
    setNewTagValue('');
    setHeartBusyIds(new Set());
    setPoppedHeartIds(new Set());
    if (notesSavedTimerRef.current !== null) {
      window.clearTimeout(notesSavedTimerRef.current);
      notesSavedTimerRef.current = null;
    }
    return () => {
      if (notesSavedTimerRef.current !== null) {
        window.clearTimeout(notesSavedTimerRef.current);
        notesSavedTimerRef.current = null;
      }
    };
  }, [videoId]);

  const handleSaveNotes = () => {
    if (!videoId) return;
    notesMutation.mutate(notesDraft, {
      onSuccess: () => {
        setNotesSaved(true);
        if (notesSavedTimerRef.current !== null) {
          window.clearTimeout(notesSavedTimerRef.current);
        }
        notesSavedTimerRef.current = window.setTimeout(() => {
          setNotesSaved(false);
          notesSavedTimerRef.current = null;
        }, 1800);
      },
      onError: (err) => {
        notify({
          tone: 'error',
          title: err instanceof Error ? err.message : 'Failed to save creator notes',
        });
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
        onError: (err) => {
          notify({
            tone: 'error',
            title: err instanceof Error ? err.message : 'Failed to add experiment tag',
          });
        },
      },
    );
  };

  const shouldFade = useLoadedFade(Boolean(videoId) && (isLoading || !video));

  const isYouTube = (video?.platform ?? 'youtube') === 'youtube';
  const thumbSrc =
    video?.thumbnail_url ||
    (video && isYouTube ? `https://i.ytimg.com/vi/${video.video_id}/hqdefault.jpg` : '');

  return (
    <Drawer
      open={Boolean(videoId)}
      onClose={onClose}
      title="Video"
      subtitle={video ? `${video.channel_name} · ${formatShortDateTime(video.published_at)}` : undefined}
      widthClassName="max-w-2xl"
    >
      {isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-rose-700 dark:border-rose-400/25 dark:bg-rose-400/12 dark:text-rose-300"
        >
          <div className="min-w-0">
            <div className="text-[13px] font-semibold">Could not load video details</div>
            <div className="text-[12px] opacity-85">
              {error instanceof Error ? error.message : 'Failed to fetch video metrics.'}
            </div>
          </div>
          <GlassButton size="sm" onClick={() => refetch()}>
            Retry
          </GlassButton>
        </div>
      ) : isLoading || !video ? (
        <div className="flex flex-col gap-4">
          <SkeletonPanel lines={2} />
          <SkeletonPanel lines={5} />
          <SkeletonPanel lines={4} />
        </div>
      ) : (
        <div className={`flex flex-col gap-5 ${shouldFade ? 'bys-content-fade' : ''}`}>
          {/* Video Identity & Actions */}
          <div className="flex flex-col gap-3.5">
            {isYouTube && (
              <div className="flex flex-wrap items-center gap-2.5">
                <GlassButton
                  size="sm"
                  disabled={deepRefreshMutation.isPending}
                  icon={<RefreshCw size={13} className={deepRefreshMutation.isPending ? 'animate-spin' : ''} />}
                  iconPosition="start"
                  onClick={() => deepRefreshMutation.mutate(video.video_id)}
                >
                  {deepRefreshMutation.isPending ? 'Fetching…' : 'Deep Sync'}
                </GlassButton>
                <GlassButton
                  asChild
                  size="sm"
                  material="tinted"
                  icon={<ExternalLink size={13} />}
                  iconPosition="start"
                  className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
                >
                  <a
                    href={`https://www.youtube.com/watch?v=${video.video_id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    YouTube
                  </a>
                </GlassButton>
              </div>
            )}

            <div className="flex items-start gap-3.5">
              {thumbSrc ? (
                <img
                  src={thumbSrc}
                  alt=""
                  className="h-16 w-28 shrink-0 rounded-xl border border-[var(--lg-border)] bg-black/[0.05] object-cover dark:bg-white/[0.06]"
                />
              ) : (
                <div
                  className="h-16 w-28 shrink-0 rounded-xl border border-[var(--lg-border)] bg-black/[0.05] dark:bg-white/[0.06]"
                  aria-hidden="true"
                />
              )}
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold leading-snug text-[var(--lg-text-primary)]">
                  {video.title}
                </h3>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge tone="neutral">
                    {video.content_type === 'short' ? 'Short' : 'Long-form'}
                  </StatusBadge>
                  {video.status_badge === 'breakout' && (
                    <StatusBadge tone="success" className="tabular-nums">
                      {formatOutlier(video.outlier_score)} Breakout
                    </StatusBadge>
                  )}
                  {video.status_badge === 'flatlined' && (
                    <StatusBadge tone="danger" className="tabular-nums">
                      {formatOutlier(video.outlier_score)} Flatlined
                    </StatusBadge>
                  )}
                </div>
              </div>
            </div>

            {video.channel_30d_median_views !== null && (
              <div className="tabular-nums text-[12px] text-[var(--lg-text-secondary)]">
                30d median {formatCompactNumber(video.channel_30d_median_views)} · Outlier{' '}
                <strong className="font-semibold text-[var(--lg-text-primary)]">
                  {formatOutlier(video.outlier_score)}
                </strong>
              </div>
            )}
          </div>

          {/* Velocity Curve */}
          <SurfacePanel variant="subtle" padding="md" className="flex flex-col gap-3.5">
            <h4 className="text-[14px] font-semibold text-[var(--lg-text-primary)]">
              Velocity Curve
            </h4>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: '1h Views', value: formatCompactNumber(video.milestones.views_1h) },
                { label: '6h Views', value: formatCompactNumber(video.milestones.views_6h) },
                { label: '24h Views', value: formatCompactNumber(video.milestones.views_24h) },
                { label: '48h Views', value: formatCompactNumber(video.milestones.views_48h) },
              ].map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2.5"
                >
                  <div className="text-[11px] font-medium text-[var(--lg-text-secondary)]">
                    {m.label}
                  </div>
                  <div className="mt-0.5 tabular-nums text-[14px] font-semibold text-[var(--lg-text-primary)]">
                    {m.value}
                  </div>
                </div>
              ))}
            </div>

            {video.velocity_curve.length < 2 ? (
              <p className="text-[12.5px] text-[var(--lg-text-secondary)]">
                Waiting for additional sync snapshots to plot the velocity curve.
              </p>
            ) : (
              <div className="h-[190px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={video.velocity_curve}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id={velGradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--lg-accent)" stopOpacity={0.18} />
                        <stop offset="100%" stopColor="var(--lg-accent)" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="var(--lg-border)" vertical={false} />
                    <XAxis
                      dataKey="hours_since_publish"
                      tickFormatter={(h) => `${h}h`}
                      tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                      axisLine={{ stroke: 'var(--lg-border)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatCompactNumber(Number(v))}
                      tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={46}
                    />
                    <RechartsTooltip
                      contentStyle={FROSTED_TOOLTIP_STYLE}
                      itemStyle={FROSTED_TOOLTIP_ITEM_STYLE}
                      labelStyle={FROSTED_TOOLTIP_LABEL_STYLE}
                      labelFormatter={(h) => `${h}h since publish`}
                      formatter={(val: number, name: string) => [
                        formatExactNumber(val),
                        name === 'views' ? 'Total Views' : 'Views/hr',
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="views"
                      stroke="var(--lg-accent)"
                      strokeWidth={1.75}
                      fill={`url(#${velGradId})`}
                      isAnimationActive={!prefersReducedMotion}
                      animationDuration={320}
                      animationEasing="ease-out"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </SurfacePanel>

          {/* Full Metric Breakdown */}
          <SurfacePanel variant="subtle" padding="md" className="flex flex-col gap-3">
            <h4 className="text-[14px] font-semibold text-[var(--lg-text-primary)]">
              Metric Breakdown
            </h4>

            {video.age_hours !== null &&
              video.age_hours < 48 &&
              (video.avg_pct_viewed === null || video.avd_seconds === null) && (
                <p className="text-[12px] text-[var(--lg-text-secondary)]">
                  YouTube Studio typically takes 24–48h to publish Retention and AVD for new uploads.
                </p>
              )}

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {[
                { label: 'Views', value: formatExactNumber(video.views) },
                { label: 'Watch Hours', value: formatCompactNumber(video.watch_time_hours), tooltip: METRIC_TOOLTIPS.watchHours },
                { label: 'Subs Gained', value: formatSignedExact(video.subs_gained), tooltip: METRIC_TOOLTIPS.subs },
                { label: 'VVSA', value: formatPercent(video.viewed_pct), tooltip: METRIC_TOOLTIPS.vvsa },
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
                <div
                  key={metric.label}
                  className="rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2.5"
                >
                  <div
                    title={metric.tooltip}
                    className={`text-[11px] font-medium text-[var(--lg-text-secondary)] ${
                      metric.tooltip ? 'cursor-help underline decoration-dotted underline-offset-2' : ''
                    }`}
                  >
                    {metric.label}
                  </div>
                  <div className="mt-0.5 tabular-nums text-[14px] font-semibold text-[var(--lg-text-primary)]">
                    {metric.value}
                  </div>
                </div>
              ))}
            </div>
          </SurfacePanel>

          {/* Custom Key-Value Tag Editor */}
          <SurfacePanel variant="subtle" padding="md" className="flex flex-col gap-3">
            <h4 className="text-[14px] font-semibold text-[var(--lg-text-primary)]">
              Experiment Tags
            </h4>

            <div className="flex flex-wrap items-center gap-2">
              {Object.entries(video.tags).length === 0 ? (
                <p className="text-[12.5px] text-[var(--lg-text-secondary)]">
                  No tags yet. Add dimensions like framing, cold_open, or music to compare in A/B Experiments.
                </p>
              ) : (
                Object.entries(video.tags).map(([k, v]) => (
                  <span
                    key={k}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] py-1 pl-3 pr-1.5 text-[12px] font-medium text-[var(--lg-text-primary)]"
                  >
                    <span>
                      {k}: {v}
                    </span>
                    <button
                      type="button"
                      aria-label={`Delete tag ${k}`}
                      onClick={() =>
                        deleteTagMutation.mutate(k, {
                          onError: (err) =>
                            notify({
                              tone: 'error',
                              title: err instanceof Error ? err.message : `Failed to delete tag ${k}`,
                            }),
                        })
                      }
                      className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-[var(--lg-text-secondary)] transition-colors hover:bg-black/[0.08] hover:text-[var(--lg-text-primary)] dark:hover:bg-white/[0.12]"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {SUGGESTED_TAG_KEYS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setNewTagKey(preset)}
                  className="cursor-pointer rounded-full border border-[var(--lg-border)] bg-black/[0.03] px-2.5 py-1 text-[11.5px] font-medium text-[var(--lg-text-secondary)] transition-colors hover:bg-black/[0.06] hover:text-[var(--lg-text-primary)] dark:bg-white/[0.04] dark:hover:bg-white/[0.08]"
                >
                  + {preset}
                </button>
              ))}
            </div>

            <form onSubmit={handleAddTag} className="flex flex-wrap items-center gap-2.5">
              <div className="min-w-[130px] flex-1">
                <Input
                  aria-label="Tag key"
                  placeholder="Key"
                  value={newTagKey}
                  onChange={(e) => setNewTagKey(e.target.value)}
                />
              </div>
              <div className="min-w-[130px] flex-1">
                <Input
                  aria-label="Tag value"
                  placeholder="Value"
                  value={newTagValue}
                  onChange={(e) => setNewTagValue(e.target.value)}
                />
              </div>
              <GlassButton
                type="submit"
                size="sm"
                icon={<Plus size={14} />}
                iconPosition="start"
                disabled={!newTagKey.trim() || !newTagValue.trim() || tagsMutation.isPending}
              >
                Add
              </GlassButton>
            </form>
          </SurfacePanel>

          {/* Per-Video Comments */}
          <SurfacePanel variant="subtle" padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[14px] font-semibold text-[var(--lg-text-primary)]">
                Comments ({commentsQuery.data?.length ?? 0})
              </h4>
              {isYouTube && (
                <GlassButton
                  size="sm"
                  disabled={syncCommentsMutation.isPending}
                  icon={<RefreshCw size={12} className={syncCommentsMutation.isPending ? 'animate-spin' : ''} />}
                  iconPosition="start"
                  onClick={() =>
                    syncCommentsMutation.mutate(
                      {
                        channel_id: video.channel_id,
                        video_id: video.video_id,
                      },
                      {
                        onError: (err) =>
                          notify({
                            tone: 'error',
                            title: err instanceof Error ? err.message : 'Failed to fetch comments',
                          }),
                      },
                    )
                  }
                >
                  {syncCommentsMutation.isPending ? 'Fetching…' : 'Fetch Comments'}
                </GlassButton>
              )}
            </div>

            {(commentsQuery.data ?? []).length === 0 ? (
              <p className="text-[12.5px] text-[var(--lg-text-secondary)]">
                {isYouTube
                  ? 'No cached comments for this video yet. Click Fetch Comments to load them from YouTube Studio.'
                  : 'Comment syncing is currently supported for YouTube videos.'}
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-[var(--lg-border)]">
                {(commentsQuery.data ?? []).slice(0, 15).map((c) => {
                  const toggling = heartBusyIds.has(c.comment_id);
                  return (
                    <div key={c.comment_id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0.5 last:pb-0.5">
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold text-[var(--lg-text-primary)]">
                            {c.author_name}
                          </span>
                          {c.published_text && (
                            <span className="text-[11.5px] text-[var(--lg-text-secondary)]">
                              · {c.published_text}
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-[13px] text-[var(--lg-text-secondary)]">
                          {c.text}
                        </p>
                      </div>

                      {isYouTube && (
                        <button
                          type="button"
                          disabled={toggling}
                          onClick={() => {
                            if (!c.is_hearted) {
                              setPoppedHeartIds((prev) => new Set(prev).add(c.comment_id));
                            } else {
                              clearPoppedHeart(c.comment_id);
                            }
                            setHeartBusyIds((prev) => new Set(prev).add(c.comment_id));
                            heartCommentMutation.mutate(
                              { commentId: c.comment_id, heart: !c.is_hearted },
                              {
                                onError: (err) => {
                                  clearPoppedHeart(c.comment_id);
                                  notify({
                                    tone: 'error',
                                    title: err instanceof Error ? err.message : 'Could not update Creator Heart',
                                  });
                                },
                                onSettled: () =>
                                  setHeartBusyIds((prev) => {
                                    const next = new Set(prev);
                                    next.delete(c.comment_id);
                                    return next;
                                  }),
                              },
                            );
                          }}
                          className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                            c.is_hearted
                              ? 'border-rose-500/25 bg-rose-500/12 text-rose-600 hover:bg-rose-500/18 dark:border-rose-400/25 dark:bg-rose-400/14 dark:text-rose-300'
                              : 'border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--lg-text-secondary)] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
                          }`}
                        >
                          <Heart
                            size={12}
                            className={
                              c.is_hearted && poppedHeartIds.has(c.comment_id)
                                ? 'bys-heart-pop'
                                : undefined
                            }
                            onAnimationEnd={() => clearPoppedHeart(c.comment_id)}
                            fill={c.is_hearted ? 'currentColor' : 'none'}
                          />
                          <span>{toggling ? '…' : c.is_hearted ? 'Hearted' : 'Heart'}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </SurfacePanel>

          {/* Local Creator Notes */}
          <SurfacePanel variant="subtle" padding="md" className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[14px] font-semibold text-[var(--lg-text-primary)]">
                Local Creator Notes
              </h4>
              {notesSaved && (
                <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
                  <Check size={13} />
                  Saved
                </span>
              )}
            </div>

            <textarea
              aria-label="Creator notes"
              rows={4}
              placeholder="Notes…"
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              className="w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2 text-[13px] text-[var(--lg-text-primary)] placeholder:text-[var(--lg-text-muted)] backdrop-blur-md transition-[border-color,box-shadow] focus:border-[var(--lg-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--lg-accent)]/25"
            />

            <div className="flex justify-end">
              <GlassButton
                material="tinted"
                size="sm"
                disabled={notesMutation.isPending || notesDraft === (video.notes ?? '')}
                onClick={handleSaveNotes}
                className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
              >
                {notesMutation.isPending ? 'Saving…' : 'Save Notes'}
              </GlassButton>
            </div>
          </SurfacePanel>
        </div>
      )}
    </Drawer>
  );
};
