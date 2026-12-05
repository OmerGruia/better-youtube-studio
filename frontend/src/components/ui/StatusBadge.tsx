import type { HTMLAttributes, ReactNode } from 'react';

export type StatusBadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface StatusBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: StatusBadgeTone;
  children: ReactNode;
}

const TONE_CLASSES: Record<StatusBadgeTone, string> = {
  neutral:
    'bg-black/[0.05] text-[var(--lg-text-secondary)] border-black/[0.08] dark:bg-white/[0.08] dark:border-white/[0.12]',
  info:
    'bg-black/[0.06] text-neutral-700 border-black/[0.1] dark:bg-white/[0.1] dark:text-neutral-200 dark:border-white/[0.14]',
  success:
    'bg-emerald-500/12 text-emerald-700 border-emerald-500/20 dark:bg-emerald-400/16 dark:text-emerald-300 dark:border-emerald-400/25',
  warning:
    'bg-amber-500/14 text-amber-700 border-amber-500/25 dark:bg-amber-400/16 dark:text-amber-300 dark:border-amber-400/25',
  danger:
    'bg-rose-500/12 text-rose-700 border-rose-500/20 dark:bg-rose-400/16 dark:text-rose-300 dark:border-rose-400/25',
};

/** Compact semantic status pill. */
export function StatusBadge({
  tone = 'neutral',
  className = '',
  children,
  ...rest
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 tracking-[-0.005em] ${TONE_CLASSES[tone]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </span>
  );
}
