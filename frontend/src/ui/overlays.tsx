import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

// ============================================================================
// Tooltip
// ============================================================================

export interface TooltipProps {
  content: React.ReactNode;
  placement?: 'above' | 'below';
  children: React.ReactNode;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  placement = 'above',
  children,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const tooltipId = useId();

  const updatePos = useCallback(() => {
    const trig = triggerRef.current;
    const tip = tipRef.current;
    if (!trig || !tip || typeof window === 'undefined') return;

    const r = trig.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 8;

    let left = r.left + r.width / 2 - tr.width / 2;
    left = Math.max(margin, Math.min(left, vw - tr.width - margin));

    let top = placement === 'below' ? r.bottom + gap : r.top - tr.height - gap;
    if (placement === 'above' && top < margin) {
      top = r.bottom + gap;
    } else if (placement === 'below' && top + tr.height > vh - margin) {
      top = r.top - tr.height - gap;
    }
    top = Math.max(margin, Math.min(top, vh - tr.height - margin));

    setPos({ left, top });
  }, [placement]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePos();
    const raf = requestAnimationFrame(updatePos);
    return () => cancelAnimationFrame(raf);
  }, [open, updatePos, content]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!content) return <>{children}</>;

  return (
    <>
      <span
        ref={triggerRef}
        className="st-tooltip-trigger"
        aria-describedby={open ? tooltipId : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === 'touch') return;
          setOpen(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'touch') return;
          setOpen(false);
        }}
        onFocus={(e) => {
          if (e.target instanceof HTMLElement) {
            try {
              if (!e.target.matches(':focus-visible')) return;
            } catch {
              // ignore unsupported selector environments
            }
          }
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
      >
        {children}
      </span>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tipRef}
            id={tooltipId}
            role="tooltip"
            className="st-tooltip"
            style={{
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
};

// ============================================================================
// Popover
// ============================================================================

export interface PopoverProps {
  label: string;
  content: React.ReactNode;
  children: React.ReactNode;
  placement?: 'below' | 'above';
  alignment?: 'start' | 'end';
  width?: number;
}

export const Popover: React.FC<PopoverProps> = ({
  label,
  content,
  children,
  placement = 'below',
  alignment = 'start',
  width = 280,
}) => {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  const updatePos = useCallback(() => {
    const trig = triggerRef.current;
    const panel = panelRef.current;
    if (!trig || !panel || typeof window === 'undefined') return;

    const r = trig.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const gap = 8;
    const panelW = Math.min(width, vw - margin * 2);
    const panelH = panel.scrollHeight || 260;

    let left = alignment === 'end' ? r.right - panelW : r.left;
    left = Math.max(margin, Math.min(left, vw - margin - panelW));

    const spaceBelow = vh - r.bottom - margin - gap;
    const spaceAbove = r.top - margin - gap;
    const openAbove =
      placement === 'above'
        ? true
        : spaceBelow < Math.min(panelH, 240) && spaceAbove > spaceBelow;

    let top: number;
    let maxHeight: number;
    if (openAbove) {
      maxHeight = Math.max(140, spaceAbove);
      top = Math.max(margin, r.top - gap - Math.min(panelH, maxHeight));
    } else {
      maxHeight = Math.max(140, spaceBelow);
      top = Math.max(margin, Math.min(r.bottom + gap, vh - margin - Math.min(panelH, maxHeight)));
    }

    setPos({ left, top, maxHeight });
  }, [alignment, placement, width]);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePos();
    const raf = requestAnimationFrame(updatePos);
    window.addEventListener('resize', updatePos);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', updatePos);
    };
  }, [open, updatePos]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;

    const initialScrollY = window.scrollY;
    const initialScrollX = window.scrollX;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };

    const onScroll = (e: Event) => {
      if (e.target instanceof Node && panelRef.current?.contains(e.target)) {
        return;
      }
      const isDocScroll =
        e.target === document || e.target === document.documentElement || e.target === window;
      if (!isDocScroll) {
        setOpen(false);
        return;
      }
      if (
        Math.abs(window.scrollY - initialScrollY) > 12 ||
        Math.abs(window.scrollX - initialScrollX) > 12
      ) {
        setOpen(false);
      }
    };

    const onDismiss = () => setOpen(false);

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('bys:dismiss-overlays', onDismiss);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('bys:dismiss-overlays', onDismiss);
    };
  }, [open]);

  return (
    <>
      <span
        ref={triggerRef}
        className="st-popover-trigger"
        onClick={() => setOpen((v) => !v)}
      >
        {children}
      </span>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            className="st-popover"
            role="dialog"
            aria-label={label}
            style={{
              width: Math.min(width, typeof window !== 'undefined' ? window.innerWidth - 24 : width),
              left: pos?.left ?? -9999,
              top: pos?.top ?? -9999,
              maxHeight: pos?.maxHeight,
              visibility: pos ? 'visible' : 'hidden',
            }}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
};

// ============================================================================
// Drawer & DrawerHeader
// ============================================================================

export interface DrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  side?: 'end' | 'start';
  width?: number;
  padding?: number;
  label: string;
  children: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({
  isOpen,
  onOpenChange,
  side = 'end',
  width = 560,
  padding = 5,
  label,
  children,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return;
    if (document.activeElement instanceof HTMLElement) {
      restoreFocusRef.current = document.activeElement;
    }
    const raf = requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      const el = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (el && el.isConnected) {
        requestAnimationFrame(() => el.focus());
      }
    };
  }, [isOpen, onOpenChange]);

  const backdropDownRef = useRef(false);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="st-drawer-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        backdropDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropDownRef.current && e.target === e.currentTarget) {
          onOpenChange(false);
        }
        backdropDownRef.current = false;
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`st-drawer st-drawer--${side}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        style={{
          width: `min(${width}px, 100vw)`,
          paddingInline: padding * 4,
        }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
};

export interface DrawerHeaderProps {
  title: string;
  hasDivider?: boolean;
  onOpenChange?: (open: boolean) => void;
  endContent?: React.ReactNode;
}

export const DrawerHeader: React.FC<DrawerHeaderProps> = ({
  title,
  hasDivider = false,
  onOpenChange,
  endContent,
}) => (
  <div className={`st-drawer-header ${hasDivider ? 'has-divider' : ''}`}>
    <h2 className="st-drawer-title">{title}</h2>
    <div className="st-drawer-header-end">
      {endContent}
      {onOpenChange && (
        <button
          type="button"
          className="st-icon-btn st-icon-btn--sm st-btn--ghost"
          aria-label="Close"
          onClick={() => onOpenChange(false)}
        >
          <X size={16} />
        </button>
      )}
    </div>
  </div>
);

// ============================================================================
// AlertDialog
// ============================================================================

export interface AlertDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: React.ReactNode;
  actionLabel: string;
  actionVariant?: 'primary' | 'destructive';
  isActionLoading?: boolean;
  onAction: () => void;
  cancelLabel?: string;
}

export const AlertDialog: React.FC<AlertDialogProps> = ({
  isOpen,
  onOpenChange,
  title,
  description,
  actionLabel,
  actionVariant = 'primary',
  isActionLoading = false,
  onAction,
  cancelLabel = 'Cancel',
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const backdropDownRef = useRef(false);
  useBodyScrollLock(isOpen);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    if (document.activeElement instanceof HTMLElement) {
      restoreFocusRef.current = document.activeElement;
    }
    const raf = requestAnimationFrame(() => dialogRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isActionLoading) {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      const el = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (el && el.isConnected) {
        requestAnimationFrame(() => el.focus());
      }
    };
  }, [isOpen, isActionLoading, onOpenChange]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="st-alert-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        backdropDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (!isActionLoading && backdropDownRef.current && e.target === e.currentTarget) {
          onOpenChange(false);
        }
        backdropDownRef.current = false;
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="st-alert-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="st-alert-title">{title}</div>
        <div className="st-alert-desc">{description}</div>
        <div className="st-alert-actions">
          <button
            type="button"
            className="st-btn st-btn--secondary st-btn--sm"
            disabled={isActionLoading}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`st-btn st-btn--${actionVariant} st-btn--sm`}
            disabled={isActionLoading}
            onClick={onAction}
          >
            {isActionLoading ? 'Working…' : actionLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
