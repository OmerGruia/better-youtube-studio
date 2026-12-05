import type { ReactNode } from 'react';

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
}

/** Section heading with optional subtitle and right-aligned action slot. */
export function SectionHeader({
  title,
  subtitle,
  action,
  className = '',
}: SectionHeaderProps) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 ${className}`.trim()}
    >
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--lg-text-primary)]">
          {title}
        </h2>
        {subtitle ? (
          <p className="mt-0.5 text-[13px] text-[var(--lg-text-secondary)]">
            {subtitle}
          </p>
        ) : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
