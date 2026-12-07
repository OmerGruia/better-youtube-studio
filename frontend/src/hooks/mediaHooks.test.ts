import React from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('singleton media-query hooks', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('registers a single shared MediaQueryList listener across multiple subscribers', async () => {
    let matches = true;
    const changeHandlers = new Set<() => void>();
    const addEventListener = vi.fn((event: string, cb: () => void) => {
      if (event === 'change') changeHandlers.add(cb);
    });
    const removeEventListener = vi.fn((event: string, cb: () => void) => {
      if (event === 'change') changeHandlers.delete(cb);
    });
    const matchMedia = vi.fn((query: string) => ({
      media: query,
      get matches() {
        return matches;
      },
      addEventListener,
      removeEventListener,
    }));

    vi.stubGlobal('window', { matchMedia });

    const reducedMod = await import('./usePrefersReducedMotion');
    const mobileMod = await import('./useIsMobile');

    const subA = vi.fn();
    const subB = vi.fn();
    const unsubA = reducedMod.subscribePrefersReducedMotion(subA);
    const unsubB = reducedMod.subscribePrefersReducedMotion(subB);

    expect(matchMedia).toHaveBeenCalledTimes(1);
    expect(addEventListener).toHaveBeenCalledTimes(1);
    expect(reducedMod.getPrefersReducedMotion()).toBe(true);

    matches = false;
    for (const cb of changeHandlers) cb();
    expect(subA).toHaveBeenCalledTimes(1);
    expect(subB).toHaveBeenCalledTimes(1);
    expect(reducedMod.getPrefersReducedMotion()).toBe(false);

    unsubA();
    expect(removeEventListener).not.toHaveBeenCalled();
    unsubB();
    expect(removeEventListener).toHaveBeenCalledTimes(1);

    // useIsMobile singleton store & React renderToString compatibility
    const mobileSub1 = vi.fn();
    const mobileSub2 = vi.fn();
    const u1 = mobileMod.subscribeIsMobile(768, mobileSub1);
    const u2 = mobileMod.subscribeIsMobile(768, mobileSub2);
    expect(matchMedia).toHaveBeenCalledTimes(2);
    expect(addEventListener).toHaveBeenCalledTimes(2);

    const Probe: React.FC = () => {
      const mobile = mobileMod.useIsMobile(768);
      const reduced = reducedMod.usePrefersReducedMotion();
      return React.createElement('div', null, `${mobile}:${reduced}`);
    };
    const html = renderToString(React.createElement(Probe));
    expect(html).toContain('false:false');

    u1();
    u2();
    expect(removeEventListener).toHaveBeenCalledTimes(2);
  });

  it('falls back to legacy addListener/removeListener when addEventListener is unavailable', async () => {
    const legacyHandlers = new Set<() => void>();
    const addListener = vi.fn((cb: () => void) => legacyHandlers.add(cb));
    const removeListener = vi.fn((cb: () => void) => legacyHandlers.delete(cb));
    const matchMedia = vi.fn((query: string) => ({
      media: query,
      matches: false,
      addListener,
      removeListener,
    }));

    vi.stubGlobal('window', { matchMedia });

    const { subscribePrefersReducedMotion } = await import('./usePrefersReducedMotion');
    const listener = vi.fn();
    const unsub = subscribePrefersReducedMotion(listener);
    expect(addListener).toHaveBeenCalledTimes(1);

    for (const cb of legacyHandlers) cb();
    expect(listener).toHaveBeenCalledTimes(1);

    unsub();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });
});
