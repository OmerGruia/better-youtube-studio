import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { StatusDot } from '@astryxdesign/core/StatusDot';

export interface GlassMenuOption {
  value: string;
  label: string;
  description?: string;
  icon?: React.ReactNode;
  dotVariant?: 'success' | 'warning' | 'error' | 'neutral' | 'accent';
  dotLabel?: string;
  badge?: React.ReactNode;
  disabled?: boolean;
  role?: 'menuitemradio' | 'menuitem';
}

export interface GlassMenuProps {
  label: string;
  value?: string;
  options: GlassMenuOption[];
  onSelect: (value: string) => void;
  triggerContent?: React.ReactNode;
  triggerClassName?: string;
  triggerStyle?: React.CSSProperties;
  maxWidth?: number | string;
  align?: 'start' | 'end';
  placement?: 'auto' | 'above' | 'below';
  onOpenChange?: (open: boolean) => void;
  footer?: React.ReactNode;
  showCheck?: boolean;
  menuMinWidth?: number;
  menuMaxWidth?: number;
  renderTrigger?: (props: {
    isOpen: boolean;
    onClick: () => void;
    ref: React.RefObject<HTMLButtonElement | null>;
    ariaProps: {
      'aria-haspopup': 'menu';
      'aria-expanded': boolean;
      'aria-label': string;
    };
  }) => React.ReactNode;
}

interface MenuPosition {
  top: number;
  left: number;
  maxHeight: number;
  origin: string;
}

export const GlassMenu: React.FC<GlassMenuProps> = ({
  label,
  value,
  options,
  onSelect,
  triggerContent,
  triggerClassName = '',
  triggerStyle,
  maxWidth,
  align = 'start',
  placement = 'auto',
  onOpenChange,
  footer,
  showCheck = true,
  menuMinWidth = 220,
  menuMaxWidth = 300,
  renderTrigger,
}) => {
  const [open, setOpenState] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const didMountRef = useRef(false);

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
  }, []);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    onOpenChangeRef.current?.(open);
  }, [open]);

  useEffect(() => {
    return () => {
      onOpenChangeRef.current?.(false);
    };
  }, []);

  const updatePosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const menuEl = menuRef.current;
    if (!triggerEl || !menuEl) return;

    const triggerRect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = placement === 'above' ? 14 : 8;

    const naturalWidth = menuEl.offsetWidth || menuMinWidth;
    const menuWidth = Math.min(
      Math.max(naturalWidth, menuMinWidth),
      Math.min(menuMaxWidth, vw - margin * 2),
    );
    const menuHeight = menuEl.scrollHeight || 260;

    const spaceBelow = vh - triggerRect.bottom - margin - gap;
    const spaceAbove = triggerRect.top - margin - gap;

    const openAbove =
      placement === 'above'
        ? true
        : placement === 'below'
          ? false
          : spaceBelow < Math.min(menuHeight, 260) && spaceAbove > spaceBelow;

    let top: number;
    let maxHeight: number;
    if (openAbove) {
      maxHeight = Math.max(140, spaceAbove);
      const clampedHeight = Math.min(menuHeight, maxHeight);
      top = Math.max(margin, triggerRect.top - gap - clampedHeight);
    } else {
      maxHeight = Math.max(140, spaceBelow);
      top = Math.min(vh - margin - Math.min(menuHeight, maxHeight), triggerRect.bottom + gap);
      top = Math.max(margin, top);
    }

    let left = align === 'end' ? triggerRect.right - menuWidth : triggerRect.left;
    left = Math.max(margin, Math.min(left, vw - margin - menuWidth));

    const originX = align === 'end' ? 'right' : 'left';
    const originY = openAbove ? 'bottom' : 'top';
    setPosition({ top, left, maxHeight, origin: `${originY} ${originX}` });
  }, [align, menuMaxWidth, menuMinWidth, placement]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
    const rafId = requestAnimationFrame(updatePosition);
    window.addEventListener('resize', updatePosition);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updatePosition);
    };
  }, [open, updatePosition, options.length]);

  useEffect(() => {
    if (!open) return;

    const initialScrollY = window.scrollY;
    const initialScrollX = window.scrollX;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScroll = (e: Event) => {
      if (e.target instanceof Node && menuRef.current?.contains(e.target)) {
        return;
      }
      const isDocumentScroll =
        e.target === document || e.target === document.documentElement || e.target === window;
      if (!isDocumentScroll) {
        // Inner scroll container (e.g. horizontal filter pill strip) scrolled outside menu
        setOpen(false);
        return;
      }
      // Ignore minor iOS Safari rubber-band jitters on document scroll
      const dy = Math.abs(window.scrollY - initialScrollY);
      const dx = Math.abs(window.scrollX - initialScrollX);
      if (dy > 12 || dx > 12) {
        setOpen(false);
      }
    };

    const handleDismiss = () => {
      setOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('bys:dismiss-overlays', handleDismiss);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('bys:dismiss-overlays', handleDismiss);
    };
  }, [open, setOpen]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const itemsContainer = menuRef.current?.querySelector('.bys-glass-menu-items');
    if (!itemsContainer || !itemsContainer.contains(e.target as Node)) {
      return;
    }
    const items = Array.from(
      itemsContainer.querySelectorAll<HTMLButtonElement>(
        '[role="menuitemradio"]:not(:disabled), [role="menuitem"]:not(:disabled)',
      ),
    );
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = items[(currentIndex + 1) % items.length];
      next?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = items[(currentIndex - 1 + items.length) % items.length];
      prev?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      const selected = menuRef.current?.querySelector<HTMLButtonElement>(
        '[role="menuitemradio"][aria-checked="true"]:not(:disabled)',
      );
      const first = menuRef.current?.querySelector<HTMLButtonElement>(
        '[role="menuitemradio"]:not(:disabled)',
      );
      (selected ?? first)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const selectedOption = options.find((o) => o.value === value);
  const resolvedTriggerLabel = triggerContent ?? selectedOption?.label ?? label;

  const ariaProps = {
    'aria-haspopup': 'menu' as const,
    'aria-expanded': open,
    'aria-label': label,
  };

  return (
    <>
      {renderTrigger ? (
        renderTrigger({
          isOpen: open,
          onClick: () => setOpen(!open),
          ref: triggerRef,
          ariaProps,
        })
      ) : (
        <button
          ref={triggerRef}
          type="button"
          className={`bys-glass-trigger ${open ? 'is-open' : ''} ${triggerClassName}`.trim()}
          style={{ maxWidth, ...triggerStyle }}
          onClick={() => setOpen(!open)}
          {...ariaProps}
        >
          {selectedOption?.dotVariant && (
            <StatusDot
              variant={selectedOption.dotVariant}
              label={selectedOption.dotLabel ?? selectedOption.dotVariant}
            />
          )}
          <span className="bys-glass-trigger-label">{resolvedTriggerLabel}</span>
          <ChevronDown
            size={14}
            strokeWidth={2}
            className="bys-glass-trigger-chevron"
            aria-hidden="true"
          />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            className="bys-glass-menu"
            style={{
              top: position ? `${position.top}px` : '-9999px',
              left: position ? `${position.left}px` : '-9999px',
              maxHeight: position ? `${position.maxHeight}px` : undefined,
              minWidth: `${menuMinWidth}px`,
              maxWidth: `${menuMaxWidth}px`,
              transformOrigin: position?.origin ?? 'top left',
              visibility: position ? 'visible' : 'hidden',
            }}
            onKeyDown={handleMenuKeyDown}
          >
            <div className="bys-glass-menu-header">{label}</div>
            <div className="bys-glass-menu-items">
              {options.map((opt) => {
                const itemRole = opt.role ?? 'menuitemradio';
                const isSelected =
                  itemRole === 'menuitemradio' && value !== undefined && opt.value === value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role={itemRole}
                    aria-checked={itemRole === 'menuitemradio' ? isSelected : undefined}
                    disabled={opt.disabled}
                    className={`bys-glass-menu-item ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      if (opt.disabled) return;
                      onSelect(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                  >
                    {showCheck && (
                      <span className="bys-glass-menu-check" aria-hidden="true">
                        {isSelected ? <Check size={15} strokeWidth={2.4} /> : null}
                      </span>
                    )}
                    {opt.dotVariant && (
                      <StatusDot
                        variant={opt.dotVariant}
                        label={opt.dotLabel ?? opt.dotVariant}
                      />
                    )}
                    {opt.icon && (
                      <span className="bys-glass-menu-icon" aria-hidden="true">
                        {opt.icon}
                      </span>
                    )}
                    <span className="bys-glass-menu-text">
                      <span className="bys-glass-menu-label">{opt.label}</span>
                      {opt.description && (
                        <span className="bys-glass-menu-desc">{opt.description}</span>
                      )}
                    </span>
                    {opt.badge && <span className="bys-glass-menu-badge">{opt.badge}</span>}
                  </button>
                );
              })}
            </div>
            {footer && <div className="bys-glass-menu-footer">{footer}</div>}
          </div>,
          document.body,
        )}
    </>
  );
};
