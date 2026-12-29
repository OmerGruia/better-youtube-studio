import React, { useMemo, useState } from 'react';
import {
  Avatar,
  Banner,
  Button,
  Card,
  EmptyState,
  Heading,
  HStack,
  SegmentedControl,
  SegmentedControlItem,
  Skeleton,
  Text,
  VStack,
} from '../../ui';
import { ExternalLink, Heart, MessageSquare, RefreshCw, ThumbsUp } from 'lucide-react';
import { ExpandableSearch } from '../common/ExpandableSearch';
import { useComments, useSyncComments } from '../../hooks/useDashboardData';
import { useIsMobile } from '../../hooks/useIsMobile';
import { useLoadedFade } from '../../hooks/useLoadedFade';
import type { ContentFilter, DateRangeFilter, PlatformFilter } from '../../api/types';
import { formatCompactNumber } from '../../utils/format';
import { getPlatformOpenLabel, getStudioCommentUrl } from '../../utils/studioLinks';
import { PlatformBadge } from '../common/PlatformBadge';

interface CommentsViewProps {
  channelId: string;
  platform: PlatformFilter;
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  externalSearch?: string;
  onChangeExternalSearch?: (value: string) => void;
  onSelectVideo: (videoId: string) => void;
}

export const CommentsView: React.FC<CommentsViewProps> = ({
  channelId,
  platform,
  contentType,
  dateRange,
  externalSearch,
  onChangeExternalSearch,
  onSelectVideo,
}) => {
  const isMobile = useIsMobile();
  const [filterMode, setFilterMode] = useState<'all' | 'unhearted' | 'hearted'>('all');
  const [search, setSearch] = useState('');
  const effectiveSearch = externalSearch !== undefined ? externalSearch : search;
  const handleSearchChange = (val: string) => {
    if (onChangeExternalSearch) {
      onChangeExternalSearch(val);
    } else {
      setSearch(val);
    }
  };
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const commentsQuery = useComments({
    channel_id: channelId,
    platform,
    hearted: filterMode === 'all' ? undefined : filterMode === 'hearted',
    content_type: contentType,
    date_range: dateRange,
  });
  const syncMutation = useSyncComments();
  const shouldFade = useLoadedFade(commentsQuery.isLoading && !commentsQuery.data);

  const comments = commentsQuery.data ?? [];

  const filtered = useMemo(() => {
    const q = effectiveSearch.trim().toLowerCase();
    if (!q) return comments;
    return comments.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        c.author_name.toLowerCase().includes(q) ||
        (c.video_title ?? '').toLowerCase().includes(q),
    );
  }, [comments, effectiveSearch]);

  const handleSync = () => {
    setErrorMsg(null);
    syncMutation.mutate(
      { channel_id: channelId },
      {
        onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to sync comments'),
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
      <SegmentedControlItem value="unhearted" label={isMobile ? 'New' : 'Not Hearted'} />
      <SegmentedControlItem value="hearted" label="Hearted" />
    </SegmentedControl>
  );

  return (
    <VStack gap={isMobile ? 3 : 5}>
      {isMobile ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>{filterControl}</div>
          <div style={{ flexShrink: 0 }}>{syncButton}</div>
        </div>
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
            value={effectiveSearch}
            onChange={handleSearchChange}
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
            {filtered.map((c) => (
                <div key={c.comment_id} className="bys-list-row bys-comment-row" style={{ alignItems: 'flex-start' }}>
                  <HStack gap={3} vAlign="start" style={{ flex: 1, minWidth: 0 }}>
                    <Avatar
                      src={c.author_avatar_url ?? undefined}
                      name={c.author_name}
                      size="md"
                    />
                    <VStack gap={1.5} style={{ flex: 1, minWidth: 0 }}>
                      <HStack gap={2} vAlign="center" wrap="wrap" style={{ minWidth: 0 }}>
                        {(platform === 'all' || (c.platform && c.platform !== 'youtube')) && c.platform && (
                          <PlatformBadge platform={c.platform} compact />
                        )}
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

                      <HStack gap={3} vAlign="center" wrap="wrap">
                        <HStack gap={1} vAlign="center">
                          <ThumbsUp size={13} color="var(--color-icon-secondary)" />
                          <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                            {formatCompactNumber(c.like_count)}
                          </Text>
                        </HStack>

                        {c.is_hearted && (
                          <HStack gap={1} vAlign="center">
                            <Heart size={13} fill="var(--color-error)" color="var(--color-error)" />
                            <Text type="supporting" color="secondary" size="xsm">
                              Hearted
                            </Text>
                          </HStack>
                        )}

                        <Button
                          size="sm"
                          variant="ghost"
                          label={
                            c.platform && c.platform !== 'youtube'
                              ? `Open on ${getPlatformOpenLabel(c.platform)}`
                              : 'Open in Studio'
                          }
                          tooltip={
                            c.platform && c.platform !== 'youtube'
                              ? `Open on ${getPlatformOpenLabel(c.platform)}`
                              : 'Open in YouTube Studio to heart or reply'
                          }
                          icon={<ExternalLink size={13} />}
                          href={getStudioCommentUrl(c.video_id, c.platform)}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      </HStack>
                    </VStack>
                  </HStack>
                </div>
            ))}
          </div>
        </Card>
      )}
    </VStack>
  );
};
