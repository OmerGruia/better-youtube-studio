import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { Pagination } from '@astryxdesign/core/Pagination';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { QueueFeedResponse } from '../../api/types';
import { formatCountdown, formatReleaseDateTime, toCompactThumbnailUrl } from '../../utils/format';
import { platformMeta } from '../common/PlatformBadge';

interface QueuedVideosWidgetProps {
  queueData?: QueueFeedResponse;
  onNavigateQueue?: () => void;
}

const PAGE_SIZE = 6;

export const QueuedVideosWidget: React.FC<QueuedVideosWidgetProps> = React.memo(({
  queueData,
  onNavigateQueue,
}) => {
  const [page, setPage] = useState(1);

  const upcoming = useMemo(
    () =>
      (queueData?.items ?? []).filter(
        (item) =>
          item.status !== 'published' &&
          item.status !== 'uploaded' &&
          item.status !== 'live',
      ),
    [queueData?.items],
  );

  const totalPages = Math.max(1, Math.ceil(upcoming.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return upcoming.slice(start, start + PAGE_SIZE);
  }, [upcoming, safePage]);

  const totalScheduled = queueData?.summary?.scheduled ?? upcoming.length;
  const runwayDays = queueData?.summary?.runway_days ?? 0;

  return (
    <Card padding={5} height="100%">
      <VStack gap={3} height="100%">
        <HStack hAlign="between" vAlign="center" gap={2}>
          <VStack gap={0.5}>
            <Heading level={3} weight="semibold">
              Queued Videos
            </Heading>
            <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
              {totalScheduled} scheduled
              {runwayDays > 0 ? ` · ${runwayDays}d runway` : ''}
            </Text>
          </VStack>
          {onNavigateQueue && (
            <Button size="sm" variant="ghost" label="View all" onClick={onNavigateQueue} />
          )}
        </HStack>

        {upcoming.length === 0 ? (
          <EmptyState
            isCompact
            title="No queued videos"
          />
        ) : (
          <>
            <div className="bys-list">
              {pageItems.map((item) => {
                const studioHref =
                  item.video_id && item.platform === 'youtube'
                    ? `https://studio.youtube.com/video/${item.video_id}/edit`
                    : null;
                const thumbSrc = toCompactThumbnailUrl(
                  item.thumbnail_url,
                  item.video_id,
                  item.platform,
                );
                const rowContent = (
                  <>
                    <HStack gap={3} vAlign="center" style={{ minWidth: 0, flex: 1 }}>
                      {thumbSrc && (
                        <img
                          src={thumbSrc}
                          alt=""
                          width={56}
                          height={32}
                          loading="lazy"
                          decoding="async"
                          className="bys-thumb"
                        />
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="bys-truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>
                          {item.title}
                        </div>
                        <Text type="supporting" color="secondary" size="xsm">
                          {platformMeta(item.platform).short} · {item.content_type === 'short' ? 'Short' : 'Long'}
                          {item.channel_name ? ` · ${item.channel_name}` : ''}
                        </Text>
                      </div>
                    </HStack>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div className="tabular-nums" style={{ fontSize: 13, fontWeight: 500 }}>
                        {formatCountdown(item.scheduled_for)}
                      </div>
                      <div className="tabular-nums bys-text-secondary" style={{ fontSize: 11.5 }}>
                        {formatReleaseDateTime(item.scheduled_for)}
                      </div>
                    </div>
                  </>
                );
                return studioHref ? (
                  <a
                    key={item.id}
                    href={studioHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="bys-list-row"
                    style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}
                    title="Open in YouTube Studio"
                  >
                    {rowContent}
                  </a>
                ) : (
                  <div key={item.id} className="bys-list-row">
                    {rowContent}
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <VStack gap={2} style={{ marginTop: 'auto' }}>
                <Divider />
                <HStack hAlign="end" vAlign="center">
                  <Pagination
                    page={safePage}
                    onChange={setPage}
                    totalItems={upcoming.length}
                    pageSize={PAGE_SIZE}
                    variant="count"
                    size="sm"
                    label="Queued videos pages"
                  />
                </HStack>
              </VStack>
            )}
          </>
        )}
      </VStack>
    </Card>
  );
});
