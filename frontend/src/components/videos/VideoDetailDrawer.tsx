import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Banner,
  Button,
  Divider,
  Drawer,
  DrawerHeader,
  Heading,
  HStack,
  IconButton,
  Layout,
  LayoutContent,
  Skeleton,
  StatusDot,
  Text,
  TextArea,
  TextInput,
  Tooltip,
  useToast,
  VStack,
} from '../../ui';
import {
  Check,
  ExternalLink,
  Heart,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useAnimatedOpen } from '../../hooks/useAnimatedOpen';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import { RollingNumber } from '../common/RollingNumber';
import {
  useChannels,
  useComments,
  useDeleteVideoTag,
  useSyncComments,
  useUpdateVideoNotes,
  useUpdateVideoTags,
  useVideoDetail,
} from '../../hooks/useDashboardData';
import { CHART_TOKENS } from '../../theme';
import { StudioAreaChart } from '../charts/CanvasCharts';
import {
  formatCompactNumber,
  formatDuration,
  formatExactNumber,
  formatOutlier,
  formatPercent,
  formatShortDateTime,
  formatSignedExact,
  toCompactThumbnailUrl,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';
import {
  getContentTypeLabel,
  getExternalVideoUrl,
  getPlatformOpenLabel,
  getStudioCommentUrl,
} from '../../utils/studioLinks';
import { PlatformBadge } from '../common/PlatformBadge';

interface VideoDetailDrawerProps {
  videoId: string | null;
  onClose: () => void;
}

const SUGGESTED_TAG_KEYS = ['framing', 'cold_open', 'music', 'publish_hour', 'hook_type'];

export const VideoDetailDrawer: React.FC<VideoDetailDrawerProps> = ({
  videoId,
  onClose,
}) => {
  const isMobile = useIsMobile();
  const [displayVideoId, setDisplayVideoId] = useState<string | null>(videoId);

  useEffect(() => {
    if (videoId) {
      setDisplayVideoId(videoId);
    }
  }, [videoId]);

  const mobileSheet = useAnimatedOpen(isMobile && Boolean(videoId));
  const activeVideoId = isMobile ? (videoId ?? (mobileSheet.shouldRender ? displayVideoId : null)) : videoId;

  const qc = useQueryClient();
  const showToast = useToast();
  const notesSavedTimerRef = useRef<number | null>(null);

  const { data: video, isLoading, isError, error, refetch } = useVideoDetail(activeVideoId);
  const { data: allChannels } = useChannels();
  const channelHandle = useMemo(
    () => allChannels?.find((c) => c.id === video?.channel_id)?.handle ?? null,
    [allChannels, video?.channel_id],
  );
  const notesMutation = useUpdateVideoNotes(activeVideoId ?? '');
  const tagsMutation = useUpdateVideoTags(activeVideoId ?? '');
  const deleteTagMutation = useDeleteVideoTag(activeVideoId ?? '');
  const deepRefreshMutation = useMutation({
    mutationFn: (vid: string) => api.refreshVideoStudio(vid),
    onSuccess: async (_res, vid) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['video-detail', vid] }),
        qc.invalidateQueries({ queryKey: ['videos'] }),
        qc.invalidateQueries({ queryKey: ['overview'] }),
      ]);
      showToast({
        type: 'info',
        body: 'Deep Studio metrics refreshed.',
        autoHideDuration: 3500,
      });
    },
    onError: (err) => {
      showToast({
        type: 'error',
        body: err instanceof Error ? err.message : 'Deep Studio sync failed',
        autoHideDuration: 5000,
      });
    },
  });
  const commentsQuery = useComments({ video_id: activeVideoId ?? undefined }, Boolean(activeVideoId));
  const syncCommentsMutation = useSyncComments();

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
        showToast({
          type: 'error',
          body: err instanceof Error ? err.message : 'Failed to save creator notes',
          autoHideDuration: 5000,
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
          showToast({
            type: 'error',
            body: err instanceof Error ? err.message : 'Failed to add experiment tag',
            autoHideDuration: 5000,
          });
        },
      },
    );
  };

  useBodyScrollLock(isMobile && Boolean(videoId));

  useEffect(() => {
    if (!isMobile || !videoId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMobile, videoId, onClose]);

  const shouldFade = useLoadedFade(Boolean(videoId) && (isLoading || !video));

  const isYouTube = (video?.platform ?? 'youtube') === 'youtube';
  const thumbSrc = video
    ? toCompactThumbnailUrl(video.thumbnail_url, video.video_id, video.platform)
    : '';

  const velocityChartData = useMemo(() => {
    if (!video?.velocity_curve?.length) return [];
    return video.velocity_curve
      .map((pt) => ({ ...pt, captured_ms: Date.parse(pt.captured_at) }))
      .filter((pt) => !Number.isNaN(pt.captured_ms));
  }, [video?.velocity_curve]);

  const velocitySpanHours =
    velocityChartData.length >= 2
      ? (velocityChartData[velocityChartData.length - 1].captured_ms -
          velocityChartData[0].captured_ms) /
        3_600_000
      : 0;

  const velocitySpansMultipleDays =
    velocityChartData.length >= 2 &&
    new Date(velocityChartData[0].captured_ms).toDateString() !==
      new Date(velocityChartData[velocityChartData.length - 1].captured_ms).toDateString();

  const formatVelocityTick = (ms: number) => {
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (!velocitySpansMultipleDays) return `${hh}:${mm}`;
    const monDay = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return velocitySpanHours > 72 ? monDay : `${monDay} ${hh}:${mm}`;
  };

  const detailBody = (
    <div style={{ paddingTop: 16, paddingBottom: 16 }}>
      {isError ? (
        <Banner
          status="error"
          role="alert"
          title="Could not load video details"
          description={error instanceof Error ? error.message : 'Failed to fetch video metrics.'}
          endContent={
            <Button
              size="sm"
              variant="secondary"
              label="Retry"
              onClick={() => refetch()}
            />
          }
        />
      ) : isLoading || !video ? (
        <VStack gap={4}>
          <Skeleton height={84} />
          <Skeleton height={220} />
          <Skeleton height={160} />
        </VStack>
      ) : (
        <VStack gap={6} className={shouldFade ? 'bys-content-fade' : undefined}>
          {/* Video Identity */}
          <VStack gap={3}>
            {!isMobile && (
              <HStack gap={2} vAlign="center" wrap="wrap">
                {isYouTube && (
                  <Button
                    size="sm"
                    variant="secondary"
                    label={deepRefreshMutation.isPending ? 'Fetching…' : 'Deep Sync'}
                    isLoading={deepRefreshMutation.isPending}
                    icon={<RefreshCw size={13} />}
                    onClick={() => deepRefreshMutation.mutate(video.video_id)}
                  />
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  label={getPlatformOpenLabel(video.platform)}
                  href={getExternalVideoUrl(video.video_id, video.platform, video.content_type, channelHandle)}
                  target="_blank"
                  rel="noreferrer"
                  icon={<ExternalLink size={13} />}
                />
              </HStack>
            )}
                  <HStack gap={3} vAlign="center">
                    {thumbSrc ? (
                      <img
                        src={thumbSrc}
                        alt=""
                        width={120}
                        height={68}
                        decoding="async"
                        className="bys-thumb-lg"
                      />
                    ) : (
                      <div className="bys-thumb-lg" aria-hidden="true" />
                    )}
                    <VStack gap={1.5} style={{ minWidth: 0, flex: 1 }}>
                      <Heading level={3} weight="semibold">
                        {video.title}
                      </Heading>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <PlatformBadge platform={video.platform} />
                        <Badge
                          variant="neutral"
                          label={getContentTypeLabel(video.content_type, video.platform)}
                        />
                        {video.status_badge === 'breakout' && (
                          <HStack gap={1.5} vAlign="center">
                            <StatusDot variant="success" label="Breakout" />
                            <Text size="xsm" weight="semibold" hasTabularNumbers className="bys-text-success">
                              {formatOutlier(video.outlier_score)} Breakout
                            </Text>
                          </HStack>
                        )}
                        {video.status_badge === 'flatlined' && (
                          <HStack gap={1.5} vAlign="center">
                            <StatusDot variant="error" label="Flatlined" />
                            <Text size="xsm" weight="semibold" hasTabularNumbers className="bys-text-error">
                              {formatOutlier(video.outlier_score)} Flatlined
                            </Text>
                          </HStack>
                        )}
                      </HStack>
                    </VStack>
                  </HStack>

                  <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                    <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                      {video.channel_name} · {formatShortDateTime(video.published_at)}
                    </Text>
                    {video.channel_30d_median_views !== null && (
                      <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                        30d median {formatCompactNumber(video.channel_30d_median_views)} · Outlier{' '}
                        <strong style={{ color: 'var(--color-text-primary)' }}>
                          {formatOutlier(video.outlier_score)}
                        </strong>
                      </Text>
                    )}
                  </HStack>
                </VStack>

                {video.performance_score && (() => {
                  const ps = video.performance_score;
                  const isScored = ps.status === 'scored' && ps.score !== null;
                  const scoreColorClass = !isScored
                    ? 'bys-text-secondary'
                    : ps.score! >= 7.5
                      ? 'bys-text-success'
                      : ps.score! >= 5.5
                        ? ''
                        : ps.score! >= 3.8
                          ? 'bys-text-warning'
                          : 'bys-text-error';

                  return (
                    <div
                      className={`bys-score-card${!isScored ? ' bys-score-card--dim' : ''}`}
                    >
                      <div className="bys-score-top">
                        <div className="bys-score-hero">
                          <span className={`bys-score-num mono ${scoreColorClass}`}>
                            {isScored ? ps.score!.toFixed(1) : '—'}
                          </span>
                          {isScored ? (
                            <Text size="xsm" weight="semibold" className={scoreColorClass}>
                              {ps.verdict}
                            </Text>
                          ) : (
                            <Badge variant="neutral" label={ps.verdict} />
                          )}
                        </div>

                        <div className="bys-score-pillars">
                          {ps.pillars.map((pillar) => {
                            const pct =
                              pillar.score !== null
                                ? Math.max(0, Math.min(100, Math.round(pillar.score * 10)))
                                : 0;
                            const fillTone =
                              pillar.score === null
                                ? 'muted'
                                : pillar.score >= 7.5
                                  ? 'success'
                                  : pillar.score >= 3.8
                                    ? 'neutral'
                                    : 'error';
                            return (
                              <div
                                key={pillar.key}
                                className="bys-score-pillar-row"
                                title={`Target ${pillar.target_display} · Weight ${pillar.weight_pct}%`}
                              >
                                <span className="bys-score-pillar-label">{pillar.label}</span>
                                <div className="bys-score-bar-track">
                                  <div
                                    className={`bys-score-bar-fill bys-score-bar-fill--${fillTone}`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="bys-score-pillar-val mono">
                                  {pillar.value_display}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="bys-score-diagnostic">
                        <Text type="supporting" color="secondary" size="xsm">
                          {ps.diagnostic}
                        </Text>
                        {ps.age_weighted_early && isScored && (
                          <Text type="supporting" color="secondary" size="xsm" className="bys-score-early-note">
                            Early (&lt;24h) weights
                          </Text>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <Divider />

                {/* Velocity Curve */}
                <div className="bys-drawer-section">
                  <Heading level={4} weight="semibold">
                    Velocity Curve
                  </Heading>

                  <div className="bys-grid-4">
                    {[
                      {
                        label: 'At 1h',
                        value: formatCompactNumber(video.milestones.views_1h),
                        numericValue: video.milestones.views_1h,
                      },
                      {
                        label: 'At 6h',
                        value: formatCompactNumber(video.milestones.views_6h),
                        numericValue: video.milestones.views_6h,
                      },
                      {
                        label: 'At 24h',
                        value: formatCompactNumber(video.milestones.views_24h),
                        numericValue: video.milestones.views_24h,
                      },
                      {
                        label: 'At 48h',
                        value: formatCompactNumber(video.milestones.views_48h),
                        numericValue: video.milestones.views_48h,
                      },
                    ].map((m) => (
                      <div key={m.label} className="bys-metric-tile">
                        <Text type="supporting" color="secondary" size="xsm">
                          {m.label}
                        </Text>
                        <Text size="sm" weight="semibold" hasTabularNumbers>
                          <RollingNumber
                            value={m.value}
                            numericValue={m.numericValue}
                            resetKey={video.video_id}
                          />
                        </Text>
                      </div>
                    ))}
                  </div>

                  {velocityChartData.length < 2 ? (
                    <Text type="supporting" color="secondary" size="xsm">
                      Waiting for additional sync snapshots to plot the velocity curve.
                    </Text>
                  ) : (
                    <StudioAreaChart
                      data={velocityChartData}
                      height={190}
                      xType="number"
                      xKey="captured_ms"
                      yKey="views"
                      stroke={CHART_TOKENS.primaryStroke}
                      fillColor={CHART_TOKENS.primaryFill}
                      xTickFormatter={(ms) => formatVelocityTick(Number(ms))}
                      yTickFormatter={(v) => formatCompactNumber(v)}
                      renderTooltip={(pt) => {
                        const d = new Date(pt.captured_ms);
                        return (
                          <div>
                            <div style={{ color: 'var(--color-text-secondary)', fontWeight: 500, marginBottom: 2 }}>
                              {Number.isNaN(d.getTime()) ? '' : formatShortDateTime(d.toISOString())}
                            </div>
                            <div className="tabular-nums">
                              Total Views: {formatExactNumber(pt.views)}
                            </div>
                          </div>
                        );
                      }}
                      ariaLabel="Video velocity curve"
                    />
                  )}
                </div>

                <Divider />

                {/* Full Metric Breakdown */}
                <div className="bys-drawer-section">
                  <Heading level={4} weight="semibold">
                    Metric Breakdown
                  </Heading>
                  {isYouTube &&
                    video.age_hours !== null &&
                    video.age_hours < 48 &&
                    (video.avg_pct_viewed === null || video.avd_seconds === null) && (
                      <Text type="supporting" color="secondary" size="xsm">
                        YouTube Studio typically takes 24–48h to publish Retention and AVD for new uploads.
                      </Text>
                    )}

                  <div className="bys-grid-4">
                    {(isYouTube
                      ? [
                          { label: 'Views', value: formatExactNumber(video.views), numericValue: video.views },
                          {
                            label: 'Watch Hours',
                            value: formatCompactNumber(video.watch_time_hours),
                            numericValue: video.watch_time_hours,
                            tooltip: METRIC_TOOLTIPS.watchHours,
                          },
                          {
                            label: 'Subs Gained',
                            value: formatSignedExact(video.subs_gained),
                            numericValue: video.subs_gained,
                            tooltip: METRIC_TOOLTIPS.subs,
                          },
                          {
                            label: 'VVSA',
                            value: formatPercent(video.viewed_pct),
                            numericValue: video.viewed_pct,
                            tooltip: METRIC_TOOLTIPS.vvsa,
                          },
                          {
                            label: 'Swiped Away',
                            value: formatPercent(video.swiped_away_pct),
                            numericValue: video.swiped_away_pct,
                            tooltip: METRIC_TOOLTIPS.swipedAway,
                          },
                          {
                            label: 'Retention',
                            value: formatPercent(video.avg_pct_viewed),
                            numericValue: video.avg_pct_viewed,
                            tooltip: METRIC_TOOLTIPS.avgPctViewed,
                          },
                          {
                            label: 'Loop %',
                            value: formatPercent(video.loop_pct),
                            numericValue: video.loop_pct,
                            tooltip: METRIC_TOOLTIPS.loopPct,
                          },
                          {
                            label: 'Impressions',
                            value: formatCompactNumber(video.impressions),
                            numericValue: video.impressions,
                            tooltip: METRIC_TOOLTIPS.impressions,
                          },
                          {
                            label: 'CTR',
                            value: formatPercent(video.ctr_pct),
                            numericValue: video.ctr_pct,
                            tooltip: METRIC_TOOLTIPS.ctr,
                          },
                          {
                            label: 'AVD',
                            value: formatDuration(video.avd_seconds),
                            numericValue: video.avd_seconds,
                            tooltip: METRIC_TOOLTIPS.avd,
                            noRoll: true,
                          },
                          { label: 'Likes', value: formatExactNumber(video.likes), numericValue: video.likes },
                          {
                            label: 'Comments',
                            value: formatExactNumber(video.comments),
                            numericValue: video.comments,
                            tooltip: METRIC_TOOLTIPS.comments,
                          },
                          {
                            label: 'Likes / View',
                            value: formatPercent(video.likes_per_view_pct),
                            numericValue: video.likes_per_view_pct,
                            tooltip: METRIC_TOOLTIPS.likesPerView,
                          },
                        ]
                      : [
                          { label: 'Views', value: formatExactNumber(video.views), numericValue: video.views },
                          { label: 'Likes', value: formatExactNumber(video.likes), numericValue: video.likes },
                          {
                            label: 'Comments',
                            value: formatExactNumber(video.comments),
                            numericValue: video.comments,
                            tooltip: METRIC_TOOLTIPS.comments,
                          },
                          { label: 'Shares', value: formatExactNumber(video.shares), numericValue: video.shares },
                          { label: 'Saves', value: formatExactNumber(video.saves ?? 0), numericValue: video.saves ?? 0 },
                          ...(video.reach != null
                            ? [{ label: 'Reach', value: formatExactNumber(video.reach), numericValue: video.reach }]
                            : []),
                          ...(video.avg_pct_viewed != null
                            ? [
                                {
                                  label: 'Retention',
                                  value: formatPercent(video.avg_pct_viewed),
                                  numericValue: video.avg_pct_viewed,
                                  tooltip: METRIC_TOOLTIPS.avgPctViewed,
                                },
                              ]
                            : []),
                          ...(video.avd_seconds != null
                            ? [
                                {
                                  label: 'AVD',
                                  value: formatDuration(video.avd_seconds),
                                  numericValue: video.avd_seconds,
                                  tooltip: METRIC_TOOLTIPS.avd,
                                  noRoll: true,
                                },
                              ]
                            : []),
                          {
                            label: 'Likes / View',
                            value: formatPercent(video.likes_per_view_pct),
                            numericValue: video.likes_per_view_pct,
                            tooltip: METRIC_TOOLTIPS.likesPerView,
                          },
                        ]
                    ).map((metric) => (
                      <div key={metric.label} className="bys-metric-tile">
                        {metric.tooltip ? (
                          <Tooltip content={metric.tooltip}>
                            <span
                              className="bys-help-underline bys-text-secondary"
                              style={{ fontSize: 11.5 }}
                            >
                              {metric.label}
                            </span>
                          </Tooltip>
                        ) : (
                          <span className="bys-text-secondary" style={{ fontSize: 11.5 }}>
                            {metric.label}
                          </span>
                        )}
                        <Text size="sm" weight="semibold" hasTabularNumbers>
                          {'noRoll' in metric && metric.noRoll ? (
                            metric.value
                          ) : (
                            <RollingNumber
                              value={metric.value}
                              numericValue={metric.numericValue}
                              resetKey={video.video_id}
                            />
                          )}
                        </Text>
                      </div>
                    ))}
                  </div>
                </div>

                <Divider />

                {/* Custom Key-Value Tag Editor */}
                <div className="bys-drawer-section">
                  <Heading level={4} weight="semibold">
                    Experiment Tags
                  </Heading>

                  <HStack gap={2} wrap="wrap" vAlign="center">
                    {Object.entries(video.tags).length === 0 ? (
                      <Text type="supporting" color="secondary" size="xsm">
                        No tags yet. Add dimensions like framing, cold_open, or music to compare in A/B Experiments.
                      </Text>
                    ) : (
                      Object.entries(video.tags).map(([k, v]) => (
                        <HStack
                          key={k}
                          gap={1}
                          vAlign="center"
                          style={{
                            padding: '2px 4px 2px 10px',
                            borderRadius: 'var(--radius-element)',
                            border: '1px solid var(--color-border)',
                            backgroundColor: 'var(--color-background-surface)',
                          }}
                        >
                          <Text size="xsm" weight="medium">
                            {k}: {v}
                          </Text>
                          <IconButton
                            size="sm"
                            variant="ghost"
                            label={`Delete tag ${k}`}
                            icon={<X size={12} />}
                            onClick={() =>
                              deleteTagMutation.mutate(k, {
                                onError: (err) =>
                                  showToast({
                                    type: 'error',
                                    body: err instanceof Error ? err.message : `Failed to delete tag ${k}`,
                                    autoHideDuration: 5000,
                                  }),
                              })
                            }
                          />
                        </HStack>
                      ))
                    )}
                  </HStack>

                  <HStack gap={1.5} wrap="wrap">
                    {SUGGESTED_TAG_KEYS.map((preset) => (
                      <Button
                        key={preset}
                        size="sm"
                        variant="ghost"
                        label={`+ ${preset}`}
                        onClick={() => setNewTagKey(preset)}
                      />
                    ))}
                  </HStack>

                  <form onSubmit={handleAddTag}>
                    <HStack gap={2} vAlign="end" wrap="wrap">
                      <div style={{ flex: 1, minWidth: 140 }}>
                        <TextInput
                          label="Tag key"
                          isLabelHidden
                          size="sm"
                          placeholder="Key"
                          value={newTagKey}
                          onChange={setNewTagKey}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 140 }}>
                        <TextInput
                          label="Tag value"
                          isLabelHidden
                          size="sm"
                          placeholder="Value"
                          value={newTagValue}
                          onChange={setNewTagValue}
                        />
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        variant="secondary"
                        label="Add"
                        icon={<Plus size={14} />}
                        isDisabled={!newTagKey.trim() || !newTagValue.trim() || tagsMutation.isPending}
                      />
                    </HStack>
                  </form>
                </div>

                <Divider />

                {/* Per-Video Comments */}
                <div className="bys-drawer-section">
                  <HStack hAlign="between" vAlign="center" gap={2}>
                    <Heading level={4} weight="semibold">
                      Comments ({commentsQuery.data?.length ?? 0})
                    </Heading>
                    <Button
                      size="sm"
                      variant="secondary"
                      label={syncCommentsMutation.isPending ? 'Fetching…' : 'Fetch Comments'}
                      isLoading={syncCommentsMutation.isPending}
                      icon={<RefreshCw size={12} />}
                      onClick={() =>
                        syncCommentsMutation.mutate(
                          {
                            channel_id: video.channel_id,
                            video_id: video.video_id,
                          },
                          {
                            onError: (err) =>
                              showToast({
                                type: 'error',
                                body: err instanceof Error ? err.message : 'Failed to fetch comments',
                                autoHideDuration: 5000,
                              }),
                          },
                        )
                      }
                    />
                  </HStack>

                  {(commentsQuery.data ?? []).length === 0 ? (
                    <Text type="supporting" color="secondary" size="xsm">
                      No cached comments for this video yet. Click Fetch Comments to load them.
                    </Text>
                  ) : (
                    <div className="bys-list">
                      {(commentsQuery.data ?? []).slice(0, 15).map((c) => (
                          <div key={c.comment_id} className="bys-list-row" style={{ alignItems: 'flex-start' }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <HStack gap={1.5} vAlign="center" style={{ marginBottom: 4 }}>
                                <Text size="xsm" weight="semibold">
                                  {c.author_name}
                                </Text>
                                {c.published_text && (
                                  <Text type="supporting" color="secondary" size="xsm">
                                    · {c.published_text}
                                  </Text>
                                )}
                              </HStack>
                              <Text
                                size="sm"
                                color="secondary"
                                style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                              >
                                {c.text}
                              </Text>
                            </div>
                            <HStack gap={1.5} vAlign="center">
                              {c.is_hearted && (
                                <Heart
                                  size={13}
                                  fill="var(--color-error)"
                                  color="var(--color-error)"
                                  aria-label="Hearted"
                                />
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                label={getPlatformOpenLabel(video.platform)}
                                tooltip={`Open on ${getPlatformOpenLabel(video.platform)}`}
                                icon={<ExternalLink size={13} />}
                                href={getStudioCommentUrl(c.video_id?.trim() || video?.video_id, video.platform)}
                                target="_blank"
                                rel="noopener noreferrer"
                              />
                            </HStack>
                          </div>
                      ))}
                    </div>
                  )}
                </div>

                <Divider />

                {/* Local Creator Notes */}
                <div className="bys-drawer-section">
                  <HStack hAlign="between" vAlign="center">
                    <Heading level={4} weight="semibold">
                      Local Creator Notes
                    </Heading>
                    {notesSaved && (
                      <HStack gap={1} vAlign="center" className="bys-text-success">
                        <Check size={13} />
                        <Text size="xsm" weight="medium" className="bys-text-success">
                          Saved
                        </Text>
                      </HStack>
                    )}
                  </HStack>
                  <TextArea
                    label="Creator notes"
                    isLabelHidden
                    rows={4}
                    placeholder="Notes…"
                    value={notesDraft}
                    onChange={setNotesDraft}
                  />
                  <HStack hAlign="end">
                    <Button
                      variant="primary"
                      size="sm"
                      label={notesMutation.isPending ? 'Saving…' : 'Save Notes'}
                      isLoading={notesMutation.isPending}
                      isDisabled={notesDraft === (video.notes ?? '')}
                      onClick={handleSaveNotes}
                    />
                  </HStack>
                </div>
        </VStack>
      )}
    </div>
  );

  if (isMobile) {
    if (!mobileSheet.shouldRender) return null;
    return (
      <div
        className="bys-sheet-backdrop bys-sheet-backdrop-elevated"
        data-state={mobileSheet.state}
        onClick={onClose}
        role="presentation"
      >
        <div
          className="bys-bottom-sheet bys-video-detail-sheet"
          data-state={mobileSheet.state}
          role="dialog"
          aria-modal="true"
          aria-label="Video"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="bys-sheet-handle-wrap">
            <div className="bys-sheet-handle" />
          </div>

          <div className="bys-sheet-header">
            <Text weight="semibold">
              Video
            </Text>
            <IconButton
              size="sm"
              variant="ghost"
              label="Close"
              icon={<X size={16} />}
              onClick={onClose}
            />
          </div>

          <div className="bys-sheet-body bys-video-detail-sheet-body">{detailBody}</div>

          {video && (
            <div className="bys-video-detail-sheet-footer">
              {isYouTube && (
                <Button
                  size="lg"
                  width="100%"
                  variant="secondary"
                  label={deepRefreshMutation.isPending ? 'Fetching…' : 'Deep Sync'}
                  isLoading={deepRefreshMutation.isPending}
                  icon={<RefreshCw size={14} />}
                  onClick={() => deepRefreshMutation.mutate(video.video_id)}
                />
              )}
              <Button
                size="lg"
                width="100%"
                variant="primary"
                label={getPlatformOpenLabel(video.platform)}
                href={getExternalVideoUrl(video.video_id, video.platform, video.content_type, channelHandle)}
                target="_blank"
                rel="noreferrer"
                icon={<ExternalLink size={14} />}
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <Drawer
      isOpen={Boolean(videoId)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      side="end"
      width={640}
      padding={5}
      label="Video"
    >
      <Layout
        height="fill"
        header={
          <DrawerHeader
            title="Video"
            hasDivider
            onOpenChange={(open) => {
              if (!open) onClose();
            }}
          />
        }
        content={<LayoutContent>{detailBody}</LayoutContent>}
      />
    </Drawer>
  );
};
