import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnimatedOpenController, type AnimatedOpenResult } from './useAnimatedOpen';

describe('useAnimatedOpen controller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts closed with shouldRender: false', () => {
    const controller = createAnimatedOpenController(false);
    expect(controller.getSnapshot()).toEqual({ shouldRender: false, state: 'open' });
    controller.dispose();
  });

  it('transitions open -> closing -> unmounted after exitMs', () => {
    const states: AnimatedOpenResult[] = [];
    const controller = createAnimatedOpenController(false, (next) => states.push(next));

    controller.update(true, 200);
    expect(controller.getSnapshot()).toEqual({ shouldRender: true, state: 'open' });

    controller.update(false, 200);
    expect(controller.getSnapshot()).toEqual({ shouldRender: true, state: 'closing' });

    vi.advanceTimersByTime(199);
    expect(controller.getSnapshot()).toEqual({ shouldRender: true, state: 'closing' });

    vi.advanceTimersByTime(1);
    expect(controller.getSnapshot()).toEqual({ shouldRender: false, state: 'open' });
    expect(states).toEqual([
      { shouldRender: true, state: 'open' },
      { shouldRender: true, state: 'closing' },
      { shouldRender: false, state: 'open' },
    ]);

    controller.dispose();
  });

  it('cancels the unmount timer on rapid reopen mid-exit', () => {
    const controller = createAnimatedOpenController(true);
    expect(controller.getSnapshot()).toEqual({ shouldRender: true, state: 'open' });

    controller.update(false, 200);
    expect(controller.getSnapshot()).toEqual({ shouldRender: true, state: 'closing' });

    vi.advanceTimersByTime(100);
    controller.update(true, 200);
    expect(controller.getSnapshot()).toEqual({ shouldRender: true, state: 'open' });

    vi.advanceTimersByTime(500);
    expect(controller.getSnapshot()).toEqual({ shouldRender: true, state: 'open' });

    controller.dispose();
  });

  it('unmounts immediately when effectiveExitMs is 0 (reduced motion)', () => {
    const controller = createAnimatedOpenController(true);
    controller.update(false, 0);
    expect(controller.getSnapshot()).toEqual({ shouldRender: false, state: 'open' });
    controller.dispose();
  });
});
