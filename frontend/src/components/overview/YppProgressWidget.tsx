import React, { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import type { MonetizationResponse, YppChannelProgress } from '../../api/types';
import { formatCompactNumber } from '../../utils/format';
import { RollingNumber } from '../common/RollingNumber';

interface YppProgressWidgetProps {
  data?: MonetizationResponse;
  loading?: boolean;
}

function pct(value: number, target: number): number {
  if (target <= 0) return 0;
  return Math.max(0, Math.min(100, (value / target) * 100));
}

function formatEta(days: number | null): string {
  if (days === null) return 'No pace yet';
  if (days === 0) return 'Unlocked';
  if (days <= 90) return `~${days}d at current pace`;
  if (days <= 365) return `~${Math.round(days / 30)}mo at current pace`;
  return '>1yr at current pace';
}

function formatUsd(val: number): string {
  if (val >= 1000) return `$${(val / 1000).toFixed(1)}k`;
  if (val >= 10) return `$${Math.round(val)}`;
  return `$${val.toFixed(2)}`;
}

export const YppProgressWidget: React.FC<YppProgressWidgetProps> = React.memo(({ data, loading }) => {
  const channels = data?.channels ?? [];
  const [selectedId, setSelectedId] = useState<string>('');

  if (loading && !data) {
    return (
      <Card padding={5} height="100%">
        <VStack gap={3}>
          <Skeleton width={180} height={20} />
          <Skeleton height={130} />
        </VStack>
      </Card>
    );
  }

  const active: YppChannelProgress | undefined =
    channels.find((ch) => ch.channel_id === selectedId) ?? channels[0];

  return (
    <Card padding={5} height="100%">
      <VStack gap={4} height="100%" justify="between">
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
            <Heading level={3} weight="semibold">
              YPP &amp; Monetization
            </Heading>
            <HStack gap={2} vAlign="center">
              {active?.ypp_eligible && (
                <HStack gap={1.5} vAlign="center">
                  <StatusDot variant="success" label="YPP eligible" />
                  <Text size="xsm" weight="medium" className="bys-text-success">
                    YPP Ready
                  </Text>
                </HStack>
              )}
              {data && <Badge variant="neutral" label={data.sponsor_readiness_tier} />}
            </HStack>
          </HStack>

          {channels.length > 1 && active && (
            <SegmentedControl
              label="Select channel for YPP tracker"
              size="sm"
              value={active.channel_id}
              onChange={setSelectedId}
            >
              {channels.map((ch) => (
                <SegmentedControlItem
                  key={ch.channel_id}
                  value={ch.channel_id}
                  label={ch.channel_name}
                />
              ))}
            </SegmentedControl>
          )}

          {!active ? (
            <Text type="supporting" color="secondary">
              Connect a YouTube channel to track YPP eligibility and RPM projections.
            </Text>
          ) : (
            <VStack key={active.channel_id} gap={3}>
              <VStack gap={1}>
                <HStack hAlign="between" vAlign="center" gap={2}>
                  <Text size="sm" weight="medium">
                    Subscribers ({active.channel_name})
                  </Text>
                  <Text size="sm" weight="semibold" hasTabularNumbers>
                    <RollingNumber value={active.subscribers.toLocaleString()} numericValue={active.subscribers} /> /{' '}
                    {active.subscribers_target.toLocaleString()}
                  </Text>
                </HStack>
                <ProgressBar
                  label="Subscribers toward YPP target"
                  isLabelHidden
                  value={pct(active.subscribers, active.subscribers_target)}
                  max={100}
                  variant={active.subscribers >= active.subscribers_target ? 'success' : 'neutral'}
                />
                <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                  {active.subs_pace_28d_per_day}/day (28d) · {formatEta(active.est_days_to_1k_subs)}
                </Text>
              </VStack>

              <VStack gap={1}>
                <HStack hAlign="between" vAlign="center" gap={2}>
                  <Text size="sm" weight="medium">
                    Long-Form Watch Hours (365d)
                  </Text>
                  <Text size="sm" weight="semibold" hasTabularNumbers>
                    <RollingNumber
                      value={active.longform_watch_hours_365d.toLocaleString()}
                      numericValue={active.longform_watch_hours_365d}
                    />
                    h / {active.watch_hours_target.toLocaleString()}h
                  </Text>
                </HStack>
                <ProgressBar
                  label="Long-form watch hours toward YPP target"
                  isLabelHidden
                  value={pct(active.longform_watch_hours_365d, active.watch_hours_target)}
                  max={100}
                  variant={active.longform_watch_hours_365d >= active.watch_hours_target ? 'success' : 'neutral'}
                />
                <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                  {active.watch_hours_pace_28d_per_day}h/day (28d) · {formatEta(active.est_days_to_ypp_watch_hours)}
                </Text>
              </VStack>

              <VStack gap={1}>
                <HStack hAlign="between" vAlign="center" gap={2}>
                  <Text size="sm" weight="medium">
                    Shorts Views (90d · Alt Path)
                  </Text>
                  <Text size="sm" weight="semibold" hasTabularNumbers>
                    <RollingNumber
                      value={formatCompactNumber(active.shorts_views_90d)}
                      numericValue={active.shorts_views_90d}
                    />{' '}
                    / {formatCompactNumber(active.shorts_views_target)}
                  </Text>
                </HStack>
                <ProgressBar
                  label="Shorts views toward YPP target"
                  isLabelHidden
                  value={pct(active.shorts_views_90d, active.shorts_views_target)}
                  max={100}
                  variant={active.shorts_views_90d >= active.shorts_views_target ? 'success' : 'neutral'}
                />
                <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                  {formatCompactNumber(active.shorts_views_pace_28d_per_day)}/day (28d) · {formatEta(active.est_days_to_ypp_shorts)}
                </Text>
              </VStack>
            </VStack>
          )}
        </VStack>

        {active && (
          <VStack gap={3}>
            <Divider />
            <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
              <VStack gap={0.5}>
                <Text type="supporting" color="secondary" size="xsm">
                  Post-YPP AdSense Run-Rate
                </Text>
                <Text size="sm" weight="semibold" hasTabularNumbers className="bys-text-success">
                  {formatUsd(active.est_monthly_revenue_low_usd)} – {formatUsd(active.est_monthly_revenue_high_usd)}/mo
                </Text>
              </VStack>
              <VStack gap={0.5} align="end">
                <Text type="supporting" color="secondary" size="xsm">
                  All-Platform 28d Reach
                </Text>
                <Text size="sm" weight="semibold" hasTabularNumbers>
                  <RollingNumber
                    value={formatCompactNumber(data?.combined_monthly_views_28d ?? 0)}
                    numericValue={data?.combined_monthly_views_28d ?? 0}
                  />{' '}
                  / {formatCompactNumber(data?.sponsor_next_milestone_views ?? 500_000)}
                </Text>
              </VStack>
            </HStack>
          </VStack>
        )}
      </VStack>
    </Card>
  );
});
