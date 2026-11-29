import React from 'react';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { QueueFeedResponse } from '../../api/types';
import { formatCountdown, formatReleaseDateTime } from '../../utils/format';
import { platformMeta } from '../common/PlatformBadge';

interface QueuedVideosWidgetProps {
  queueData?: QueueFeedResponse;
}

export const QueuedVideosWidget: React.FC<QueuedVideosWidgetProps> = ({ queueData }) => {
  const upcoming = (queueData?.items ?? [])
    .filter((item) => item.status !== 'published' && item.status !== 'uploaded' && item.status !== 'live')
    .slice(0, 6);
  const totalScheduled = queueData?.summary?.scheduled ?? upcoming.length;
  const runwayDays = queueData?.summary?.runway_days ?? 0;

  return (
    <Card padding={5} height="100%">
      <VStack gap={3} height="100%">
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <Heading level={3} weight="semibold">
            Queued Videos
          </Heading>
          <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
            {totalScheduled} scheduled
            {runwayDays > 0 ? ` · ${runwayDays}d runway` : ''}
          </Text>
        </HStack>

        {upcoming.length === 0 ? (
          <EmptyState
            isCompact
            title="No upcoming scheduled videos"
            description="Scheduled uploads from YouTube Studio or an external Queue Feed appear here automatically."
          />
        ) : (
          <div className="bys-list">
            {upcoming.map((item) => (
              <div key={item.id} className="bys-list-row">
                <HStack gap={3} vAlign="center" style={{ minWidth: 0, flex: 1 }}>
                  {item.thumbnail_url && (
                    <img
                      src={item.thumbnail_url}
                      alt=""
                      loading="lazy"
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
                  <div className="tabular-nums" style={{ fontSize: 13, fontWeight: 600 }}>
                    {formatCountdown(item.scheduled_for)}
                  </div>
                  <div className="tabular-nums bys-text-secondary" style={{ fontSize: 11.5 }}>
                    {formatReleaseDateTime(item.scheduled_for)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </VStack>
    </Card>
  );
};
