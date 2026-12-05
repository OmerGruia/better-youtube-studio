import React from 'react';
import type { PlatformType } from '../../api/types';

const PLATFORM_META: Record<
  PlatformType,
  {
    label: string;
    short: string;
    pillClassName: string;
  }
> = {
  youtube: {
    label: 'YouTube',
    short: 'YT',
    pillClassName:
      'bg-rose-500/12 text-rose-700 border-rose-500/20 dark:bg-rose-400/16 dark:text-rose-300 dark:border-rose-400/25',
  },
  tiktok: {
    label: 'TikTok',
    short: 'TT',
    pillClassName:
      'bg-teal-500/12 text-teal-700 border-teal-500/20 dark:bg-teal-400/16 dark:text-teal-300 dark:border-teal-400/25',
  },
  instagram: {
    label: 'Instagram',
    short: 'IG',
    pillClassName:
      'bg-pink-500/12 text-pink-700 border-pink-500/20 dark:bg-pink-400/16 dark:text-pink-300 dark:border-pink-400/25',
  },
};

const COMPACT_PILL_CLASS =
  'bg-black/[0.05] text-[var(--lg-text-secondary)] border-black/[0.08] dark:bg-white/[0.08] dark:border-white/[0.12]';

export function platformMeta(platform: PlatformType | undefined) {
  return PLATFORM_META[platform ?? 'youtube'] ?? PLATFORM_META.youtube;
}

export const PlatformBadge: React.FC<{
  platform?: PlatformType;
  compact?: boolean;
}> = ({ platform = 'youtube', compact = false }) => {
  const m = platformMeta(platform);
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 tracking-[-0.005em] ${
        compact ? COMPACT_PILL_CLASS : m.pillClassName
      }`}
    >
      {compact ? m.short : m.label}
    </span>
  );
};
