import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}

/** Centered empty-state placeholder with optional icon and action. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--lg-border)] px-6 py-10 text-center ${className}`.trim()}
    >
      {icon ? (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-black/[0.04] text-[var(--lg-text-secondary)] dark:bg-white/[0.06]">
          {icon}
        </div>
      ) : null}
      <h3 className="text-[14px] font-semibold text-[var(--lg-text-primary)]">
        {title}
      </h3>
      {description ? (
        <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[var(--lg-text-secondary)]">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
