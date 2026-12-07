import React from 'react';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import type { VideoRow } from '../../api/types';
import {
  formatCompactNumber,
  formatOutlier,
  formatPercent,
  formatRelativeTime,
  formatShortTime,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';
import { RollingNumber } from '../common/RollingNumber';
import { InlineSparkline } from '../videos/InlineSparkline';

interface VelocityWatchlistProps {
  videos: VideoRow[];
  onSelectVideo: (videoId: string) => void;
  onPrefetchVideo?: (videoId: string) => void;
}

export const VelocityWatchlist: React.FC<VelocityWatchlistProps> = React.memo(({
  videos,
  onSelectVideo,
  onPrefetchVideo,
}) => {
  const visibleVideos = videos.slice(0, 6);

  return (
    <Card padding={5} height="100%">
      <VStack gap={3} height="100%">
        <HStack hAlign="between" vAlign="center" gap={2}>
          <HStack gap={2} vAlign="center">
            <StatusDot
              variant={videos.length > 0 ? 'success' : 'neutral'}
              isPulsing={videos.length > 0}
              label="Live velocity watchlist"
            />
            <Heading level={3} weight="semibold">
              Live Watchlist (&lt;24h)
            </Heading>
          </HStack>
          <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
            {videos.length} active
          </Text>
        </HStack>

        {visibleVideos.length === 0 ? (
          <EmptyState
            isCompact
            title="No recent uploads"
          />
        ) : (
          <div className="bys-list">
            {visibleVideos.map((v) => {
              const showCtr =
                v.ctr_pct !== null && (v.content_type === 'long_form' || v.ctr_pct > 0);
              return (
                <button
                  key={v.video_id}
                  type="button"
                  className="bys-list-row-btn"
                  onClick={() => onSelectVideo(v.video_id)}
                  onMouseEnter={() => onPrefetchVideo?.(v.video_id)}
                  onFocus={() => onPrefetchVideo?.(v.video_id)}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="bys-truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>
                      {v.title}
                    </div>
                    <HStack gap={1.5} vAlign="center" wrap="nowrap" style={{ marginTop: 3 }}>
                      <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                        {formatRelativeTime(v.published_at)}
                        {formatShortTime(v.published_at) ? ` (${formatShortTime(v.published_at)})` : ''}
                      </Text>
                      {v.viewed_pct !== null && (
                        <Tooltip content={METRIC_TOOLTIPS.vvsa}>
                          <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                            · VVSA {formatPercent(v.viewed_pct)}
                          </Text>
                        </Tooltip>
                      )}
                      {showCtr && (
                        <Tooltip content={METRIC_TOOLTIPS.ctr}>
                          <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                            · CTR {formatPercent(v.ctr_pct)}
                          </Text>
                        </Tooltip>
                      )}
                    </HStack>
                  </div>

                  <HStack gap={3} vAlign="center" style={{ flexShrink: 0 }}>
                    <InlineSparkline points={v.sparkline_24h} status={v.status_badge} width={64} height={24} />

                    <div style={{ textAlign: 'right', minWidth: 64 }}>
                      <div className="tabular-nums" style={{ fontSize: 13.5, fontWeight: 500 }}>
                        <RollingNumber value={formatCompactNumber(v.views)} numericValue={v.views} />
                      </div>
                      <div className="tabular-nums bys-text-secondary" style={{ fontSize: 11.5 }}>
                        {v.views_per_hour !== null ? (
                          <>
                            <RollingNumber
                              value={formatCompactNumber(v.views_per_hour)}
                              numericValue={v.views_per_hour}
                            />
                            /h
                          </>
                        ) : (
                          '—'
                        )}
                      </div>
                    </div>

                    <HStack gap={1.5} vAlign="center" style={{ minWidth: 52, justifyContent: 'flex-end' }}>
                      {v.status_badge === 'breakout' && <StatusDot variant="success" label="Breakout" />}
                      {v.status_badge === 'flatlined' && <StatusDot variant="error" label="Flatlined" />}
                      <Text
                        size="xsm"
                        weight="semibold"
                        hasTabularNumbers
                        className={
                          v.status_badge === 'breakout'
                            ? 'bys-text-success'
                            : v.status_badge === 'flatlined'
                              ? 'bys-text-error'
                              : 'bys-text-secondary'
                        }
                      >
                        {formatOutlier(v.outlier_score)}
                      </Text>
                    </HStack>
                  </HStack>
                </button>
              );
            })}
          </div>
        )}
      </VStack>
    </Card>
  );
});
