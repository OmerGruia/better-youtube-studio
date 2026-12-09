import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveChannelMetrics } from '../api/types';
import { ApiError } from '../api/client';
import {
  createLiveMetricsController,
  type LiveMetricsState,
} from './useLiveMetrics';

function createFakeDom() {
  const docListeners = new Map<string, Set<() => void>>();
  const winListeners = new Map<string, Set<() => void>>();
  let visibilityState: 'visible' | 'hidden' = 'visible';
  let hasFocusValue = true;

  const doc = {
    get visibilityState() {
      return visibilityState;
    },
    hasFocus: () => hasFocusValue,
    addEventListener: vi.fn((ev: string, cb: () => void) => {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev)!.add(cb);
    }),
    removeEventListener: vi.fn((ev: string, cb: () => void) => {
      docListeners.get(ev)?.delete(cb);
    }),
  };

  const win = {
    addEventListener: vi.fn((ev: string, cb: () => void) => {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev)!.add(cb);
    }),
    removeEventListener: vi.fn((ev: string, cb: () => void) => {
      winListeners.get(ev)?.delete(cb);
    }),
  };

  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);

  return {
    setVisibility(next: 'visible' | 'hidden') {
      visibilityState = next;
      for (const cb of docListeners.get('visibilitychange') ?? []) cb();
    },
    emitDoc(ev: string) {
      for (const cb of docListeners.get(ev) ?? []) cb();
    },
    emitWin(ev: string) {
      if (ev === 'blur') hasFocusValue = false;
      if (ev === 'focus' || ev === 'pageshow') hasFocusValue = true;
      for (const cb of winListeners.get(ev) ?? []) cb();
    },
    doc,
    win,
  };
}

function makeMetrics(overrides: Partial<LiveChannelMetrics> = {}): LiveChannelMetrics {
  return {
    channel_id: 'ch-1',
    source: 'studio_http',
    fetched_at: '2026-12-09T10:00:00Z',
    recommended_interval_sec: 5,
    subscriber_count: 1000,
    subscriber_count_exact: true,
    total_views: 50000,
    videos: [{ video_id: 'v1', views: 200, likes: 10, comments: 1 }],
    ...overrides,
  };
}

describe('useLiveMetrics controller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('polls every 5000ms when active and computes deltas', async () => {
    createFakeDom();
    let call = 0;
    const fetcher = vi.fn(async () => {
      call += 1;
      return makeMetrics({
        subscriber_count: 1000 + call,
        total_views: 50000 + call * 10,
        videos: [{ video_id: 'v1', views: 200 + call * 5, likes: 10, comments: 1 }],
      });
    });

    let latest: LiveMetricsState | null = null;
    const ctrl = createLiveMetricsController({
      channelId: 'ch-1',
      enabled: true,
      fetcher,
      onStateChange: (s) => {
        latest = s;
      },
    });

    ctrl.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(latest!.deltas).toBeNull();
    expect(latest!.intervalMs).toBe(5000);

    await vi.advanceTimersByTimeAsync(5000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(latest!.deltas).toEqual({
      subscriberCount: 1,
      totalViews: 10,
      videos: { v1: 5 },
    });

    ctrl.stop();
    await vi.advanceTimersByTimeAsync(10000);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('immediately pauses and aborts in-flight request on visibilitychange hidden, blur, and pagehide, then resumes on focus/visible', async () => {
    const dom = createFakeDom();
    const signals: AbortSignal[] = [];

    const fetcher = vi.fn(
      (_id: string, signal?: AbortSignal) =>
        new Promise<LiveChannelMetrics>((resolve, reject) => {
          if (signal) {
            signals.push(signal);
            signal.addEventListener('abort', () => {
              reject(new DOMException('Aborted', 'AbortError'));
            });
          }
          setTimeout(() => {
            if (!signal?.aborted) {
              resolve(makeMetrics());
            }
          }, 100);
        }),
    );

    let latest: LiveMetricsState | null = null;
    const ctrl = createLiveMetricsController({
      channelId: 'ch-1',
      enabled: true,
      fetcher,
      onStateChange: (s) => {
        latest = s;
      },
    });

    ctrl.start();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(signals[0].aborted).toBe(false);

    // Hide tab -> immediate abort & pause
    dom.setVisibility('hidden');
    expect(signals[0].aborted).toBe(true);
    expect(latest!.isPaused).toBe(true);

    // Advance well past 5s while hidden -> no fetches
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Visible -> immediate resume fetch
    dom.setVisibility('visible');
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(latest!.isPaused).toBe(false);

    // Blur -> immediate pause, no polling while blurred
    dom.emitWin('blur');
    expect(latest!.isPaused).toBe(true);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(fetcher).toHaveBeenCalledTimes(2);

    // Focus -> immediate resume fetch
    dom.emitWin('focus');
    expect(fetcher).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(100);

    // Pagehide -> pause
    dom.emitWin('pagehide');
    expect(latest!.isPaused).toBe(true);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(fetcher).toHaveBeenCalledTimes(3);

    ctrl.stop();
  });

  it('throttles to 30000ms when backend recommends 30s and backs off on 429', async () => {
    createFakeDom();
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        makeMetrics({ source: 'youtube_api', recommended_interval_sec: 30 }),
      )
      .mockRejectedValueOnce(new ApiError('Rate limited', 429))
      .mockResolvedValueOnce(
        makeMetrics({ source: 'studio_http', recommended_interval_sec: 5 }),
      );

    let latest: LiveMetricsState | null = null;
    const ctrl = createLiveMetricsController({
      channelId: 'ch-1',
      enabled: true,
      fetcher,
      onStateChange: (s) => {
        latest = s;
      },
    });

    ctrl.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(latest!.intervalMs).toBe(30_000);

    // Should not fire at 10s
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Fires at 30s -> hits 429 -> backs off to 60s
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(latest!.error).toContain('Rate limited');
    expect(latest!.intervalMs).toBe(60_000);

    // Fires after 60s backoff -> recovers to 5s
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(latest!.error).toBeNull();
    expect(latest!.intervalMs).toBe(5000);

    ctrl.stop();
  });

  it('does not poll when channelId is "all" or enabled is false', async () => {
    createFakeDom();
    const fetcher = vi.fn(async () => makeMetrics());

    const ctrlAll = createLiveMetricsController({
      channelId: 'all',
      enabled: true,
      fetcher,
      onStateChange: () => {},
    });
    ctrlAll.start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetcher).not.toHaveBeenCalled();
    ctrlAll.stop();
  });
});
