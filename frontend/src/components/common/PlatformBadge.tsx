import React from 'react';
import { Chip } from '@mui/material';
import type { PlatformType } from '../../api/types';

const PLATFORM_META: Record<
  PlatformType,
  { label: string; short: string; color: string; bg: string; border: string }
> = {
  youtube: {
    label: 'YouTube',
    short: 'YT',
    color: '#F87171',
    bg: 'rgba(239, 68, 68, 0.14)',
    border: 'rgba(239, 68, 68, 0.3)',
  },
  tiktok: {
    label: 'TikTok',
    short: 'TT',
    color: '#2DD4BF',
    bg: 'rgba(45, 212, 191, 0.14)',
    border: 'rgba(45, 212, 191, 0.3)',
  },
  instagram: {
    label: 'Instagram',
    short: 'IG',
    color: '#F472B6',
    bg: 'rgba(244, 114, 182, 0.14)',
    border: 'rgba(244, 114, 182, 0.3)',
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
    <Chip
      size="small"
      label={compact ? m.short : m.label}
      sx={{
        height: compact ? 18 : 20,
        fontSize: compact ? '0.62rem' : '0.68rem',
        fontWeight: 700,
        fontFamily: 'JetBrains Mono, monospace',
        color: m.color,
        backgroundColor: m.bg,
        border: `1px solid ${m.border}`,
        '& .MuiChip-label': { px: compact ? 0.65 : 0.9 },
      }}
    />
  );
};
