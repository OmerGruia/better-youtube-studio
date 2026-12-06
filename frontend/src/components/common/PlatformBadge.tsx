import React from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import type { PlatformType } from '../../api/types';

const PLATFORM_META: Record<
  PlatformType,
  {
    label: string;
    short: string;
    badgeVariant: 'red' | 'teal' | 'pink';
  }
> = {
  youtube: {
    label: 'YouTube',
    short: 'YT',
    badgeVariant: 'red',
  },
  tiktok: {
    label: 'TikTok',
    short: 'TT',
    badgeVariant: 'teal',
  },
  instagram: {
    label: 'Instagram',
    short: 'IG',
    badgeVariant: 'pink',
  },
};

export function platformMeta(platform: PlatformType | undefined) {
  return PLATFORM_META[platform ?? 'youtube'] ?? PLATFORM_META.youtube;
}

export const PlatformBadge: React.FC<{
  platform?: PlatformType;
  compact?: boolean;
}> = ({ platform = 'youtube', compact = false }) => {
  const m = platformMeta(platform);
  return (
    <Badge
      variant={compact ? 'neutral' : m.badgeVariant}
      label={compact ? m.short : m.label}
    />
  );
};
