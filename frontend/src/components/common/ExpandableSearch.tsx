import React, { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useAnimatedOpen } from '../../hooks/useAnimatedOpen';

interface ExpandableSearchProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  maxWidth?: number | string;
}

export const ExpandableSearch: React.FC<ExpandableSearchProps> = ({
  value,
  onChange,
  label = 'Search',
  placeholder = 'Search',
  maxWidth = 260,
}) => {
  const [expanded, setExpanded] = useState(value.length > 0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isExpanded = expanded || value.length > 0;
  const animated = useAnimatedOpen(isExpanded, 180);

  useEffect(() => {
    if (isExpanded && animated.shouldRender) {
      containerRef.current?.querySelector('input')?.focus();
    }
  }, [isExpanded, animated.shouldRender]);

  if (!animated.shouldRender) {
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={() => setExpanded(true)}
        className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--lg-text-secondary)] backdrop-blur-md transition-colors hover:bg-black/[0.06] hover:text-[var(--lg-text-primary)] dark:hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)]"
      >
        <Search size={14} strokeWidth={1.75} />
      </button>
    );
  }

  return (
    <div
      ref={containerRef}
      className="bys-search-wrap relative flex items-center"
      data-state={animated.state}
      style={{ width: '100%', maxWidth, minWidth: 0 }}
      onFocus={() => setExpanded(true)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (value.length > 0) {
            onChange('');
          } else {
            setExpanded(false);
          }
        }
      }}
      onBlur={(e) => {
        if (containerRef.current?.contains(e.relatedTarget as Node)) {
          return;
        }
        if (value.trim() === '') {
          if (value) onChange('');
          setExpanded(false);
        }
      }}
    >
      <Search
        size={14}
        strokeWidth={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute left-3 text-[var(--lg-text-muted)]"
      />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-full rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] pl-8 pr-7 text-[13px] text-[var(--lg-text-primary)] placeholder:text-[var(--lg-text-muted)] backdrop-blur-md outline-none transition-colors focus:border-[var(--lg-accent)] focus:ring-2 focus:ring-[var(--lg-accent)]/25 [&::-webkit-search-cancel-button]:hidden"
      />
      {value.length > 0 && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('');
            containerRef.current?.querySelector('input')?.focus();
          }}
          className="absolute right-2 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--lg-text-muted)] transition-colors hover:bg-black/[0.08] hover:text-[var(--lg-text-primary)] dark:hover:bg-white/[0.12]"
        >
          <X size={12} strokeWidth={2} />
        </button>
      )}
    </div>
  );
};
