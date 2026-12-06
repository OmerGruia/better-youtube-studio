import React, { useMemo, useState } from 'react';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Heart, MessageSquare, RefreshCw, Search, ThumbsUp } from 'lucide-react';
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

export const CommentsView: React.FC<CommentsViewProps> = ({
  channelId,
  platform,
  contentType,
  dateRange,
  onSelectVideo,
}) => {
  const isMobile = useIsMobile();
  const [filterMode, setFilterMode] = useState<'all' | 'unhearted' | 'hearted'>('all');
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

  const syncButton = (
    <Button
      variant="primary"
      size="sm"
      label={syncMutation.isPending ? 'Syncing…' : 'Sync'}
      isLoading={syncMutation.isPending}
      icon={<RefreshCw size={14} />}
      onClick={handleSync}
    />
  );

  const filterControl = (
    <SegmentedControl
      label="Filter comments by heart status"
      size="sm"
      layout={isMobile ? 'fill' : 'hug'}
      value={filterMode}
      onChange={(val) => setFilterMode(val as 'all' | 'unhearted' | 'hearted')}
    >
      <SegmentedControlItem
        value="all"
        label={filterMode === 'all' && commentsQuery.data ? `All (${comments.length})` : 'All'}
      />
      <SegmentedControlItem value="unhearted" label="Not Hearted" />
      <SegmentedControlItem value="hearted" label="Hearted" />
    </SegmentedControl>
  );

  return (
    <VStack gap={isMobile ? 3 : 5}>
      {isMobile ? (
        <VStack gap={2}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <TextInput
                label="Search comments"
                isLabelHidden
                size="sm"
                width="100%"
                hasClear
                startIcon={<Search size={14} strokeWidth={1.75} />}
                placeholder="Search comments…"
                value={search}
                onChange={setSearch}
              />
            </div>
            <div style={{ flexShrink: 0 }}>{syncButton}</div>
          </div>
          {filterControl}
        </VStack>
      ) : (
        <div className="bys-page-header">
          <Heading level={1}>Comments</Heading>
          {syncButton}
        </div>
      )}

      {errorMsg && (
        <Banner
          status="error"
          role="alert"
          title={errorMsg}
          isDismissable
          onDismiss={() => setErrorMsg(null)}
        />
      )}

      {commentsQuery.isError && (
        <Banner
          status="error"
          role="alert"
          title="Could not load comments"
          description={
            commentsQuery.error instanceof Error
              ? commentsQuery.error.message
              : 'Failed to fetch cached comments.'
          }
          endContent={
            <Button
              size="sm"
              variant="secondary"
              label="Retry"
              onClick={() => commentsQuery.refetch()}
            />
          }
        />
      )}

      {!isMobile && (
        <div className="bys-toolbar">
          <ExpandableSearch
            label="Search comments"
            value={search}
            onChange={setSearch}
            maxWidth={260}
          />
          {filterControl}
        </div>
      )}

      {commentsQuery.isLoading && !commentsQuery.data ? (
        <VStack gap={3}>
          <Skeleton height={88} />
          <Skeleton height={88} />
          <Skeleton height={88} />
        </VStack>
      ) : filtered.length === 0 ? (
        <Card padding={6} className={shouldFade ? 'bys-content-fade' : undefined}>
          <EmptyState
            icon={<MessageSquare size={24} />}
            title={comments.length === 0 ? 'No comments' : 'No matches'}
            actions={
              comments.length === 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  label="Sync"
                  isLoading={syncMutation.isPending}
                  onClick={handleSync}
                />
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Card padding={isMobile ? 3 : 5} className={shouldFade ? 'bys-content-fade' : undefined}>
          <div className="bys-list">
            {filtered.map((c) => {
              const isToggling = busyCommentIds.has(c.comment_id);
              return (
                <div key={c.comment_id} className="bys-list-row bys-comment-row" style={{ alignItems: 'flex-start' }}>
                  <HStack gap={3} vAlign="start" style={{ flex: 1, minWidth: 0 }}>
                    <Avatar
                      src={c.author_avatar_url ?? undefined}
                      name={c.author_name}
                      size="md"
                    />
                    <VStack gap={1.5} style={{ flex: 1, minWidth: 0 }}>
                      <HStack gap={2} vAlign="center" wrap="wrap" style={{ minWidth: 0 }}>
                        <Text size="sm" weight="semibold">
                          {c.author_name}
                        </Text>
                        {c.published_text && (
                          <Text type="supporting" color="secondary" size="xsm">
                            {c.published_text}
                          </Text>
                        )}
                        {c.video_id && (
                          <div className="bys-comment-video-link">
                            <Button
                              size="sm"
                              variant="ghost"
                              label={c.video_title || c.video_id}
                              onClick={() => onSelectVideo(c.video_id!)}
                            />
                          </div>
                        )}
                      </HStack>

                      <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                        {c.text}
                      </Text>

                      <HStack gap={3} vAlign="center">
                        <HStack gap={1} vAlign="center">
                          <ThumbsUp size={13} color="var(--color-icon-secondary)" />
                          <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                            {formatCompactNumber(c.like_count)}
                          </Text>
                        </HStack>

                        <div className="bys-comment-heart-wrap">
                          <Button
                            size="sm"
                            variant={c.is_hearted ? 'secondary' : 'ghost'}
                            isDisabled={isToggling}
                            label={isToggling ? 'Updating…' : c.is_hearted ? 'Hearted' : 'Heart'}
                            tooltip={
                              c.is_hearted
                                ? 'Remove Creator Heart on YouTube'
                                : 'Give Creator Heart on YouTube'
                            }
                            icon={
                              <Heart
                                size={13}
                                strokeWidth={2}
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
                            onClick={() => handleToggleHeart(c.comment_id, !c.is_hearted)}
                          />
                        </div>
                      </HStack>
                    </VStack>
                  </HStack>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </VStack>
  );
};
