import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useAnimatedOpen } from '../../hooks/useAnimatedOpen';

interface ExpandableSearchProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  placeholder?: string;
  maxWidth?: number | string;
  variant?: 'inline' | 'topbar';
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSubmit?: (value: string) => void;
}

export const ExpandableSearch: React.FC<ExpandableSearchProps> = ({
  value,
  onChange,
  label = 'Search',
  placeholder = 'Search',
  maxWidth = 260,
  variant = 'inline',
  isOpen,
  onOpenChange,
  onSubmit,
}) => {
  const [internalExpanded, setInternalExpanded] = useState(value.length > 0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isControlled = isOpen !== undefined;
  const isExpanded = isControlled ? isOpen : internalExpanded || value.length > 0;
  const animated = useAnimatedOpen(isExpanded, 180);

  const setExpanded = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setInternalExpanded(next);
      }
      onOpenChange?.(next);
    },
    [isControlled, onOpenChange],
  );

  useEffect(() => {
    if (isExpanded && animated.shouldRender) {
      const raf = requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isExpanded, animated.shouldRender]);

  if (!animated.shouldRender) {
    if (variant === 'topbar' && isControlled) {
      return null;
    }
    return (
      <button
        type="button"
        className={`bys-search-trigger is-${variant}`}
        aria-label={label}
        title={label}
        onClick={() => setExpanded(true)}
      >
        <Search size={variant === 'topbar' ? 16 : 14} strokeWidth={1.85} aria-hidden="true" />
      </button>
    );
  }

  const handleClose = () => {
    if (value) onChange('');
    setExpanded(false);
  };

  return (
    <div
      ref={containerRef}
      className={`bys-search-wrap is-${variant}`}
      data-state={animated.state}
      style={{ width: '100%', maxWidth, minWidth: 0 }}
      onBlur={(e) => {
        if (variant === 'topbar') return;
        if (containerRef.current?.contains(e.relatedTarget as Node)) {
          return;
        }
        if (value.trim() === '') {
          if (value) onChange('');
          setExpanded(false);
        }
      }}
    >
      <form
        className="bys-search-pill"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          inputRef.current?.blur();
          onSubmit?.(value);
        }}
      >
        <Search
          size={variant === 'topbar' ? 16 : 14}
          strokeWidth={1.85}
          className="bys-search-pill-icon"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          type="search"
          className="bys-search-pill-input"
          aria-label={label}
          placeholder={placeholder}
          value={value}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              if (value.length > 0) {
                onChange('');
              } else {
                setExpanded(false);
              }
            }
          }}
        />
      </form>

      <button
        type="button"
        className={`bys-search-close-btn is-${variant}`}
        aria-label={`Close ${label.toLowerCase()}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleClose}
      >
        <X size={variant === 'topbar' ? 17 : 14} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
};
