import type { HTMLAttributes, ReactNode } from 'react';

export type SurfacePanelVariant = 'default' | 'elevated' | 'subtle';
export type SurfacePanelPadding = 'none' | 'sm' | 'md' | 'lg';

export interface SurfacePanelProps extends HTMLAttributes<HTMLDivElement> {
  variant?: SurfacePanelVariant;
  padding?: SurfacePanelPadding;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<SurfacePanelVariant, string> = {
  default:
    'bg-[var(--lg-surface)] border border-[var(--lg-border)] backdrop-blur-xl shadow-[0_1px_2px_rgba(0,0,0,0.04)]',
  elevated:
    'bg-[var(--lg-surface-elevated)] border border-[var(--lg-border)] backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.12)]',
  subtle:
    'bg-black/[0.03] dark:bg-white/[0.04] border border-[var(--lg-border)] backdrop-blur-md',
};

const PADDING_CLASSES: Record<SurfacePanelPadding, string> = {
  none: 'p-0',
  sm: 'p-3',
  md: 'p-4 sm:p-5',
  lg: 'p-6 sm:p-7',
};

/** Translucent Apple-style frosted surface container. */
export function SurfacePanel({
  variant = 'default',
  padding = 'md',
  className = '',
  children,
  ...rest
}: SurfacePanelProps) {
  return (
    <div
      className={`rounded-2xl text-[var(--lg-text-primary)] transition-colors ${VARIANT_CLASSES[variant]} ${PADDING_CLASSES[padding]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
}
