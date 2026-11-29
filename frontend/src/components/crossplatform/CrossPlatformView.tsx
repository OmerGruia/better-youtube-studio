import React, { useMemo } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { Trophy } from 'lucide-react';
import type { CrossPlatformClip, CrossPlatformResponse, PlatformType } from '../../api/types';
import { formatCompactNumber, formatPercent } from '../../utils/format';
import { PlatformBadge, platformMeta } from '../common/PlatformBadge';

interface CrossPlatformViewProps {
  data?: CrossPlatformResponse;
  loading: boolean;
  onSelectVideo: (videoId: string) => void;
}

type ClipRow = CrossPlatformClip & Record<string, unknown>;

const PLATFORMS: PlatformType[] = ['youtube', 'tiktok', 'instagram'];

export const CrossPlatformView: React.FC<CrossPlatformViewProps> = ({
  data,
  loading,
  onSelectVideo,
}) => {
  const columns = useMemo<TableColumn<ClipRow>[]>(() => {
    const platformCols: TableColumn<ClipRow>[] = PLATFORMS.map((plat) => ({
      key: plat,
      header: platformMeta(plat).label,
      align: 'end',
      width: pixel(128),
      renderCell: (clip) => {
        const entry = clip.platforms[plat];
        if (!entry) {
          return (
            <Text size="sm" color="disabled">
              —
            </Text>
          );
        }
        const sub =
          entry.avg_pct_viewed != null
            ? `${Math.round(entry.avg_pct_viewed)}% ret`
            : entry.shares > 0
              ? `${entry.shares} shares`
              : `${entry.likes} likes`;
        return (
          <button
            type="button"
            className="bys-table-video-btn"
            style={{ justifyContent: 'flex-end', flexDirection: 'column', alignItems: 'flex-end', gap: 1 }}
            onClick={() => onSelectVideo(entry.video_id)}
          >
            <span className="bys-video-title tabular-nums" style={{ fontSize: 13.5, fontWeight: 600 }}>
              {formatCompactNumber(entry.views)}
            </span>
            <span className="tabular-nums bys-text-secondary" style={{ fontSize: 11.5 }}>
              {sub}
            </span>
          </button>
        );
      },
    }));

    return [
      {
        key: 'title',
        header: 'Clip',
        width: proportional(2.2, { minWidth: 220 }),
        renderCell: (clip) => (
          <HStack gap={3} vAlign="center" style={{ minWidth: 0 }}>
            {clip.thumbnail_url && (
              <img src={clip.thumbnail_url} alt="" className="bys-thumb" loading="lazy" />
            )}
            <Text size="sm" weight="medium" maxLines={1}>
              {clip.title}
            </Text>
          </HStack>
        ),
      },
      ...platformCols,
      {
        key: 'total_views',
        header: 'Total Views',
        align: 'end',
        width: pixel(116),
        renderCell: (clip) => (
          <Text size="sm" weight="bold" hasTabularNumbers>
            {formatCompactNumber(clip.total_views)}
          </Text>
        ),
      },
      {
        key: 'winning_platform',
        header: 'Winner',
        align: 'center',
        width: pixel(96),
        renderCell: (clip) =>
          clip.winning_platform ? (
            <HStack gap={1} vAlign="center" hAlign="center">
              {clip.platform_count > 1 && <Trophy size={12} color="var(--color-icon-warning)" />}
              <PlatformBadge platform={clip.winning_platform} compact />
            </HStack>
          ) : (
            <Text size="sm" color="disabled">
              —
            </Text>
          ),
      },
    ];
  }, [onSelectVideo]);

  if (loading && !data) {
    return (
      <VStack gap={4}>
        <div className="bys-grid-3">
          <Skeleton height={116} />
          <Skeleton height={116} />
          <Skeleton height={116} />
        </div>
        <Skeleton height={340} />
      </VStack>
    );
  }

  const totals = data?.platform_totals ?? [];
  const clips = (data?.clips ?? []) as ClipRow[];
  const matched = data?.matched_multi_platform_count ?? 0;

  return (
    <VStack gap={5}>
      <div className="bys-page-header">
        <VStack gap={0.5}>
          <Heading level={1}>Cross-Platform Comparison</Heading>
          <Text type="supporting" color="secondary">
            Compare the same Short side-by-side across YouTube Shorts, TikTok, and Instagram Reels
          </Text>
        </VStack>
        <Badge
          variant="neutral"
          label={`${matched} matched clip${matched === 1 ? '' : 's'}`}
        />
      </div>

      <div className="bys-grid-3">
        {PLATFORMS.map((plat) => {
          const item = totals.find((t) => t.platform === plat);
          const meta = platformMeta(plat);
          return (
            <Card key={plat} padding={5}>
              <VStack gap={2}>
                <HStack hAlign="between" vAlign="center">
                  <PlatformBadge platform={plat} />
                  <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                    {item
                      ? `${item.channel_count} account${item.channel_count === 1 ? '' : 's'}`
                      : 'Not connected'}
                  </Text>
                </HStack>
                <span className="bys-stat-value">
                  {formatCompactNumber(item?.total_views ?? 0)}
                </span>
                <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                  {item
                    ? `${formatCompactNumber(item.subscribers)} followers · ${item.video_count} clips${
                        item.avg_pct_viewed != null ? ` · ${formatPercent(item.avg_pct_viewed)} ret` : ''
                      }`
                    : `Connect ${meta.label} in Settings or CLI to compare`}
                </Text>
              </VStack>
            </Card>
          );
        })}
      </div>

      <Card padding={0}>
        <Table<ClipRow>
          data={clips}
          columns={columns}
          idKey="clip_key"
          density="balanced"
          dividers="rows"
          hasHover
          emptyState={
            <EmptyState
              isCompact
              title="No short-form clips in this date range"
              description="Upload clips across YouTube Shorts, TikTok, or Instagram Reels to compare performance side-by-side."
            />
          }
        />
      </Card>
    </VStack>
  );
};
