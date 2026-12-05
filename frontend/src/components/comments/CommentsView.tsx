import React, { useMemo, useState } from 'react';
import { Heart, MessageSquare, RefreshCw, ThumbsUp, X } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassTabs, type GlassTabOption } from '@/components/liquid-glass/glass-tabs';
import { EmptyState, SkeletonPanel, SurfacePanel } from '@/components/ui';
import { ExpandableSearch } from '../common/ExpandableSearch';
import { useComments, useHeartComment, useSyncComments } from '../../hooks/useDashboardData';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import type { ContentFilter, DateRangeFilter, PlatformFilter } from '../../api/types';
import { formatCompactNumber } from '../../utils/format';

interface CommentsViewProps {
  channelId: string;
  platform: PlatformFilter;
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  onSelectVideo: (videoId: string) => void;
}

type HeartFilter = 'all' | 'unhearted' | 'hearted';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const CommentsView: React.FC<CommentsViewProps> = ({
  channelId,
  platform,
  contentType,
  dateRange,
  onSelectVideo,
}) => {
  const isMobile = useIsMobile();
  const [filterMode, setFilterMode] = useState<HeartFilter>('all');
  const [search, setSearch] = useState('');
  const [busyCommentIds, setBusyCommentIds] = useState<Set<string>>(() => new Set());
  const [poppedHeartIds, setPoppedHeartIds] = useState<Set<string>>(() => new Set());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const commentsQuery = useComments({
    channel_id: channelId,
    platform,
    hearted: filterMode === 'all' ? undefined : filterMode === 'hearted',
    content_type: contentType,
    date_range: dateRange,
  });
  const syncMutation = useSyncComments();
  const heartMutation = useHeartComment();
  const shouldFade = useLoadedFade(commentsQuery.isLoading && !commentsQuery.data);

  const comments = commentsQuery.data ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return comments;
    return comments.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        c.author_name.toLowerCase().includes(q) ||
        (c.video_title ?? '').toLowerCase().includes(q),
    );
  }, [comments, search]);

  const filterOptions = useMemo<GlassTabOption<HeartFilter>[]>(
    () => [
      {
        value: 'all',
        label: filterMode === 'all' && commentsQuery.data ? `All (${comments.length})` : 'All',
      },
      { value: 'unhearted', label: 'Not Hearted' },
      { value: 'hearted', label: 'Hearted' },
    ],
    [filterMode, commentsQuery.data, comments.length],
  );

  const handleSync = () => {
    setErrorMsg(null);
    syncMutation.mutate(
      { channel_id: channelId },
      {
        onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to sync comments'),
      },
    );
  };

  const clearPoppedHeart = (commentId: string) => {
    setPoppedHeartIds((prev) => {
      if (!prev.has(commentId)) return prev;
      const next = new Set(prev);
      next.delete(commentId);
      return next;
    });
  };

  const handleToggleHeart = (commentId: string, nextHeart: boolean) => {
    setErrorMsg(null);
    if (nextHeart) {
      setPoppedHeartIds((prev) => new Set(prev).add(commentId));
    } else {
      clearPoppedHeart(commentId);
    }
    setBusyCommentIds((prev) => new Set(prev).add(commentId));
    heartMutation.mutate(
      { commentId, heart: nextHeart },
      {
        onError: (err) => {
          clearPoppedHeart(commentId);
          setErrorMsg(err instanceof Error ? err.message : 'Failed to update Creator Heart');
        },
        onSettled: () =>
          setBusyCommentIds((prev) => {
            const next = new Set(prev);
            next.delete(commentId);
            return next;
          }),
      },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="hidden text-2xl font-semibold tracking-[-0.02em] text-[var(--lg-text-primary)] md:block">
          Comments
        </h1>

        <div className="ml-auto">
          <GlassButton
            material="tinted"
            size="sm"
            disabled={syncMutation.isPending}
            icon={<RefreshCw size={14} className={syncMutation.isPending ? 'animate-spin' : ''} />}
            iconPosition="start"
            onClick={handleSync}
            className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
          >
            {syncMutation.isPending ? 'Syncing…' : 'Sync'}
          </GlassButton>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-[13px] font-medium text-rose-700 dark:border-rose-400/25 dark:bg-rose-400/12 dark:text-rose-300"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setErrorMsg(null)}
            className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-rose-500/15"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {commentsQuery.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-rose-700 dark:border-rose-400/25 dark:bg-rose-400/12 dark:text-rose-300"
        >
          <div className="min-w-0">
            <div className="text-[13px] font-semibold">Could not load comments</div>
            <div className="text-[12px] opacity-85">
              {commentsQuery.error instanceof Error
                ? commentsQuery.error.message
                : 'Failed to fetch cached comments.'}
            </div>
          </div>
          <GlassButton size="sm" onClick={() => commentsQuery.refetch()}>
            Retry
          </GlassButton>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <ExpandableSearch
          label="Search comments"
          value={search}
          onChange={setSearch}
          maxWidth={isMobile ? '100%' : 260}
        />

        <GlassTabs
          aria-label="Filter comments by heart status"
          size="sm"
          value={filterMode}
          onValueChange={setFilterMode}
          options={filterOptions}
        />
      </div>

      {commentsQuery.isLoading && !commentsQuery.data ? (
        <div className="flex flex-col gap-3">
          <SkeletonPanel lines={2} />
          <SkeletonPanel lines={2} />
          <SkeletonPanel lines={2} />
        </div>
      ) : filtered.length === 0 ? (
        <SurfacePanel padding="lg" className={shouldFade ? 'bys-content-fade' : undefined}>
          <EmptyState
            icon={<MessageSquare size={22} />}
            title={comments.length === 0 ? 'No comments' : 'No matches'}
            action={
              comments.length === 0 ? (
                <GlassButton
                  size="sm"
                  disabled={syncMutation.isPending}
                  onClick={handleSync}
                >
                  {syncMutation.isPending ? 'Syncing…' : 'Sync'}
                </GlassButton>
              ) : undefined
            }
          />
        </SurfacePanel>
      ) : (
        <SurfacePanel
          padding={isMobile ? 'sm' : 'md'}
          className={shouldFade ? 'bys-content-fade' : undefined}
        >
          <div className="flex flex-col divide-y divide-[var(--lg-border)]">
            {filtered.map((c) => {
              const isToggling = busyCommentIds.has(c.comment_id);
              return (
                <div
                  key={c.comment_id}
                  className="flex items-start gap-3 py-3.5 first:pt-1 last:pb-1"
                >
                  {c.author_avatar_url ? (
                    <img
                      src={c.author_avatar_url}
                      alt={c.author_name}
                      loading="lazy"
                      className="h-9 w-9 shrink-0 rounded-full border border-[var(--lg-border)] object-cover"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-black/[0.06] text-[12px] font-semibold text-[var(--lg-text-secondary)] dark:bg-white/[0.08]"
                    >
                      {getInitials(c.author_name)}
                    </div>
                  )}

                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[13px] font-semibold text-[var(--lg-text-primary)]">
                        {c.author_name}
                      </span>
                      {c.published_text && (
                        <span className="text-[12px] text-[var(--lg-text-secondary)]">
                          {c.published_text}
                        </span>
                      )}
                      {c.video_id && (
                        <button
                          type="button"
                          onClick={() => onSelectVideo(c.video_id!)}
                          className="max-w-full cursor-pointer truncate rounded-lg px-2 py-0.5 text-[12px] font-medium text-[var(--lg-text-secondary)] transition-colors hover:bg-black/[0.05] hover:text-[var(--lg-text-primary)] dark:hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)]"
                        >
                          {c.video_title || c.video_id}
                        </button>
                      )}
                    </div>

                    <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--lg-text-primary)]">
                      {c.text}
                    </p>

                    <div className="mt-0.5 flex items-center gap-3">
                      <span className="inline-flex items-center gap-1.5 tabular-nums text-[12px] text-[var(--lg-text-secondary)]">
                        <ThumbsUp size={13} />
                        <span>{formatCompactNumber(c.like_count)}</span>
                      </span>

                      <button
                        type="button"
                        disabled={isToggling}
                        title={
                          c.is_hearted
                            ? 'Remove Creator Heart on YouTube'
                            : 'Give Creator Heart on YouTube'
                        }
                        onClick={() => handleToggleHeart(c.comment_id, !c.is_hearted)}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)] ${
                          c.is_hearted
                            ? 'border-rose-500/25 bg-rose-500/12 text-rose-600 hover:bg-rose-500/18 dark:border-rose-400/25 dark:bg-rose-400/14 dark:text-rose-300'
                            : 'border-[var(--lg-border)] bg-black/[0.03] text-[var(--lg-text-secondary)] hover:bg-black/[0.06] hover:text-[var(--lg-text-primary)] dark:bg-white/[0.04] dark:hover:bg-white/[0.08]'
                        }`}
                      >
                        <Heart
                          size={13}
                          strokeWidth={2}
                          className={
                            c.is_hearted && poppedHeartIds.has(c.comment_id)
                              ? 'bys-heart-pop'
                              : undefined
                          }
                          onAnimationEnd={() => clearPoppedHeart(c.comment_id)}
                          fill={c.is_hearted ? 'currentColor' : 'none'}
                        />
                        <span>
                          {isToggling ? 'Updating…' : c.is_hearted ? 'Hearted' : 'Heart'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </SurfacePanel>
      )}
    </div>
  );
};
