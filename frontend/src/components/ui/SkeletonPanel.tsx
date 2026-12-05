import type { HTMLAttributes } from 'react';

export interface SkeletonPanelProps extends HTMLAttributes<HTMLDivElement> {
  lines?: number;
}

/** Pulse skeleton block for loading states. */
export function SkeletonPanel({
  lines = 3,
  className = '',
  ...rest
}: SkeletonPanelProps) {
  return (
    <div
      aria-busy="true"
      className={`rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4 sm:p-5 ${className}`.trim()}
      {...rest}
    >
      <div className="space-y-3 animate-pulse">
        <div className="h-4 w-1/3 rounded-md bg-black/[0.07] dark:bg-white/[0.09]" />
        {Array.from({ length: lines }).map((_, idx) => (
          <div
            key={idx}
            className={`h-3 rounded-md bg-black/[0.05] dark:bg-white/[0.06] ${
              idx === lines - 1 ? 'w-2/3' : 'w-full'
            }`}
          />
        ))}
      </div>
    </div>
  );
}
