import { forwardRef, type InputHTMLAttributes } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {}

/** Apple-style translucent text input with focus ring. */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className = '', type = 'text', ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      className={`w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2 text-[13px] text-[var(--lg-text-primary)] placeholder:text-[var(--lg-text-muted)] backdrop-blur-md transition-[border-color,box-shadow,background-color] focus:border-[var(--lg-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--lg-accent)]/25 disabled:cursor-not-allowed disabled:opacity-50 ${className}`.trim()}
      {...rest}
    />
  );
});
