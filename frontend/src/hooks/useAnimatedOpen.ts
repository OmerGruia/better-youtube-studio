import { useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';

export type AnimatedOpenState = 'open' | 'closing';

export interface AnimatedOpenResult {
  shouldRender: boolean;
  state: AnimatedOpenState;
}

export interface AnimatedOpenController {
  getSnapshot: () => AnimatedOpenResult;
  update: (isOpen: boolean, effectiveExitMs: number) => void;
  dispose: () => void;
}

export function createAnimatedOpenController(
  initialOpen: boolean,
  onChange?: (next: AnimatedOpenResult) => void,
): AnimatedOpenController {
  let current: AnimatedOpenResult = {
    shouldRender: initialOpen,
    state: 'open',
  };
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const emit = (next: AnimatedOpenResult) => {
    if (current.shouldRender === next.shouldRender && current.state === next.state) {
      return;
    }
    current = next;
    onChange?.(current);
  };

  return {
    getSnapshot: () => current,
    update: (isOpen: boolean, effectiveExitMs: number) => {
      if (isOpen) {
        clearTimer();
        emit({ shouldRender: true, state: 'open' });
        return;
      }

      if (!current.shouldRender) {
        return;
      }

      if (effectiveExitMs <= 0) {
        clearTimer();
        emit({ shouldRender: false, state: 'open' });
        return;
      }

      if (current.state !== 'closing') {
        emit({ shouldRender: true, state: 'closing' });
      }

      if (timer === null) {
        timer = setTimeout(() => {
          timer = null;
          emit({ shouldRender: false, state: 'open' });
        }, effectiveExitMs);
      }
    },
    dispose: () => {
      clearTimer();
    },
  };
}

export function useAnimatedOpen(isOpen: boolean, exitMs = 200): AnimatedOpenResult {
  const prefersReducedMotion = usePrefersReducedMotion();
  const effectiveExitMs = prefersReducedMotion ? 0 : exitMs;
  const [snapshot, setSnapshot] = useState<AnimatedOpenResult>({
    shouldRender: isOpen,
    state: 'open',
  });

  const controllerRef = useRef<AnimatedOpenController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createAnimatedOpenController(isOpen, setSnapshot);
  }

  useEffect(() => {
    controllerRef.current?.update(isOpen, effectiveExitMs);
  }, [isOpen, effectiveExitMs]);

  useEffect(() => {
    return () => {
      controllerRef.current?.dispose();
    };
  }, []);

  return snapshot;
}
