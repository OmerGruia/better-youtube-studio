import { useEffect, useRef, useState, type RefObject } from 'react';
import { isBodyScrollLocked } from './useBodyScrollLock';

export const DEFAULT_PULL_THRESHOLD = 64;
export const DEFAULT_MAX_PULL = 96;

const PULL_SLOP_PX = 8;
const TOP_SCROLL_TOLERANCE_PX = 2;
const REFRESH_HOLD_PX = 52;
const MIN_REFRESH_DURATION_MS = 450;
const IGNORED_TARGET_SELECTOR =
  'input, textarea, select, [contenteditable="true"], .bys-tl-scroll, .bys-mobile-dock, .bys-sheet-backdrop, .bys-mobile-filter-bar, .bys-quick-search-panel, .bys-glass-menu';

export type PullToRefreshState = 'idle' | 'pulling' | 'ready' | 'refreshing';

export interface UsePullToRefreshOptions {
  containerRef: RefObject<HTMLElement | null>;
  enabled: boolean;
  onRefresh: () => Promise<void> | void;
  threshold?: number;
  maxPull?: number;
}

export interface UsePullToRefreshResult {
  state: PullToRefreshState;
  pullDistance: number;
  progress: number;
  isDragging: boolean;
}

export function computePullDistance(rawDeltaY: number, maxPull = DEFAULT_MAX_PULL): number {
  if (!Number.isFinite(rawDeltaY) || !Number.isFinite(maxPull) || rawDeltaY <= 0 || maxPull <= 0) {
    return 0;
  }
  return Math.min(maxPull, Math.round(maxPull * (1 - Math.exp(-rawDeltaY / 140))));
}

export function resolvePullState(
  pullDistance: number,
  threshold: number,
  isRefreshing: boolean,
): PullToRefreshState {
  if (isRefreshing) {
    return 'refreshing';
  }
  if (!Number.isFinite(pullDistance) || pullDistance <= 0) {
    return 'idle';
  }
  if (pullDistance >= threshold) {
    return 'ready';
  }
  return 'pulling';
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isPageAtTop(): boolean {
  return (
    window.scrollY <= TOP_SCROLL_TOLERANCE_PX &&
    document.documentElement.scrollTop <= TOP_SCROLL_TOLERANCE_PX
  );
}

function hasOpenModal(): boolean {
  const modals = document.querySelectorAll('[aria-modal="true"]');
  for (const el of modals) {
    if (el.tagName === 'DIALOG') {
      if ((el as HTMLDialogElement).open) {
        return true;
      }
      continue;
    }
    if (el.getClientRects().length > 0) {
      return true;
    }
  }
  return false;
}

function getTargetElement(target: EventTarget | null): Element | null {
  if (target instanceof Element) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

function hasScrolledAncestor(target: EventTarget | null, container: HTMLElement): boolean {
  let el: Element | null = getTargetElement(target);
  while (el) {
    if (el.scrollTop > 0) {
      return true;
    }
    if (el === container) {
      break;
    }
    el = el.parentElement;
  }
  return container.scrollTop > 0;
}

function isIgnoredTarget(target: EventTarget | null): boolean {
  const el = getTargetElement(target);
  return el !== null && el.closest(IGNORED_TARGET_SELECTOR) !== null;
}

export function usePullToRefresh({
  containerRef,
  enabled,
  onRefresh,
  threshold = DEFAULT_PULL_THRESHOLD,
  maxPull = DEFAULT_MAX_PULL,
}: UsePullToRefreshOptions): UsePullToRefreshResult {
  const [pullDistance, setPullDistance] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const isMountedRef = useRef(true);
  const isRefreshingRef = useRef(false);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container) {
      setIsDragging(false);
      if (!isRefreshingRef.current) {
        setPullDistance(0);
      }
      return;
    }

    const gesture = {
      active: false,
      locked: false,
      startX: 0,
      startY: 0,
      pullDistance: 0,
    };

    const resetGesture = (clearDistance: boolean) => {
      gesture.active = false;
      gesture.locked = false;
      gesture.pullDistance = 0;
      setIsDragging(false);
      if (clearDistance && !isRefreshingRef.current) {
        setPullDistance(0);
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (isRefreshingRef.current || e.touches.length !== 1) {
        resetGesture(false);
        return;
      }

      if (
        !isPageAtTop() ||
        isBodyScrollLocked() ||
        hasOpenModal() ||
        isIgnoredTarget(e.target) ||
        hasScrolledAncestor(e.target, container)
      ) {
        return;
      }

      const touch = e.touches[0];
      gesture.active = true;
      gesture.locked = false;
      gesture.startX = touch.clientX;
      gesture.startY = touch.clientY;
      gesture.pullDistance = 0;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!gesture.active || isRefreshingRef.current) {
        return;
      }
      if (e.touches.length !== 1) {
        resetGesture(true);
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;

      if (!gesture.locked) {
        if (dy < -PULL_SLOP_PX) {
          resetGesture(true);
          return;
        }
        if (Math.hypot(dx, dy) < PULL_SLOP_PX) {
          // On iOS WebKit, calling preventDefault on the first downward touchmove
          // prevents native rubber-band scroll from hijacking the gesture.
          if (dy > 0 && Math.abs(dy) >= Math.abs(dx) && isPageAtTop() && e.cancelable) {
            e.preventDefault();
          }
          return;
        }
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
          resetGesture(true);
          return;
        }
        if (!isPageAtTop()) {
          resetGesture(true);
          return;
        }
        gesture.locked = true;
        setIsDragging(true);
      }

      if (!isPageAtTop()) {
        resetGesture(true);
        return;
      }

      if (e.cancelable) {
        e.preventDefault();
      }

      const nextDistance = computePullDistance(dy - PULL_SLOP_PX, maxPull);
      gesture.pullDistance = nextDistance;
      setPullDistance(nextDistance);
    };

    const handleTouchEnd = () => {
      if (!gesture.active) {
        return;
      }

      const shouldRefresh =
        gesture.locked && gesture.pullDistance >= threshold && !isRefreshingRef.current;

      gesture.active = false;
      gesture.locked = false;
      gesture.pullDistance = 0;
      setIsDragging(false);

      if (!shouldRefresh) {
        if (!isRefreshingRef.current) {
          setPullDistance(0);
        }
        return;
      }

      isRefreshingRef.current = true;
      setIsRefreshing(true);
      setPullDistance(Math.min(maxPull, REFRESH_HOLD_PX));

      void Promise.allSettled([
        Promise.resolve().then(() => onRefreshRef.current()),
        sleep(MIN_REFRESH_DURATION_MS),
      ]).finally(() => {
        isRefreshingRef.current = false;
        if (isMountedRef.current) {
          setIsRefreshing(false);
          setPullDistance(0);
        }
      });
    };

    const handleTouchCancel = () => {
      if (!gesture.active) {
        return;
      }
      resetGesture(true);
    };

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [containerRef, enabled, maxPull, threshold]);

  const state = resolvePullState(pullDistance, threshold, isRefreshing);
  const progress = isRefreshing
    ? 1
    : threshold > 0
      ? Math.min(1, Math.max(0, pullDistance / threshold))
      : 0;

  return {
    state,
    pullDistance,
    progress,
    isDragging,
  };
}
