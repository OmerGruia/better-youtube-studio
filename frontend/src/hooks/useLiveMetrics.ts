import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { LiveChannelMetrics } from '../api/types';

export interface LiveMetricsDeltas {
  subscriberCount: number;
  totalViews: number;
  videos: Record<string, number>;
}

export interface LiveMetricsState {
  data: LiveChannelMetrics | null;
  deltas: LiveMetricsDeltas | null;
  isPolling: boolean;
  isPaused: boolean;
  error: string | null;
  lastUpdatedAt: string | null;
  intervalMs: number;
}

export type LiveMetricsFetcher = (
  channelId: string,
  signal?: AbortSignal,
) => Promise<LiveChannelMetrics>;

export interface LiveMetricsControllerOptions {
  channelId: string;
  enabled: boolean;
  fetcher?: LiveMetricsFetcher;
  onStateChange: (state: LiveMetricsState) => void;
}

const DEFAULT_INTERVAL_MS = 5000;
const MAX_BACKOFF_MS = 60_000;
const RATE_LIMIT_MIN_MS = 30_000;

function computeDeltas(
  prev: LiveChannelMetrics | null,
  next: LiveChannelMetrics,
): LiveMetricsDeltas | null {
  if (!prev || prev.channel_id !== next.channel_id) {
    return null;
  }
  const subscriberCount =
    prev.subscriber_count != null && next.subscriber_count != null
      ? next.subscriber_count - prev.subscriber_count
      : 0;
  const totalViews =
    prev.total_views != null && next.total_views != null
      ? next.total_views - prev.total_views
      : 0;

  const prevVideoViews = new Map<string, number>();
  for (const v of prev.videos) {
    if (v.views != null) {
      prevVideoViews.set(v.video_id, v.views);
    }
  }
  const videos: Record<string, number> = {};
  for (const v of next.videos) {
    if (v.views != null) {
      const oldViews = prevVideoViews.get(v.video_id);
      if (oldViews !== undefined) {
        videos[v.video_id] = v.views - oldViews;
      }
    }
  }

  return { subscriberCount, totalViews, videos };
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError')
  );
}

export function createLiveMetricsController({
  channelId,
  enabled,
  fetcher = api.getChannelLiveMetrics,
  onStateChange,
}: LiveMetricsControllerOptions) {
  let stopped = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let abortController: AbortController | null = null;
  let inFlight = false;
  let baseIntervalMs = DEFAULT_INTERVAL_MS;
  let errorCount = 0;
  let nextAllowedAt = 0;
  let pageHidden = false;
  let frozen = false;

  const readFocus = () =>
    typeof document !== 'undefined' && typeof document.hasFocus === 'function'
      ? document.hasFocus()
      : true;

  let windowFocused = readFocus();

  let state: LiveMetricsState = {
    data: null,
    deltas: null,
    isPolling: false,
    isPaused: false,
    error: null,
    lastUpdatedAt: null,
    intervalMs: DEFAULT_INTERVAL_MS,
  };

  const emit = (patch: Partial<LiveMetricsState>) => {
    state = { ...state, ...patch };
    onStateChange(state);
  };

  const canPoll = () =>
    !stopped &&
    enabled &&
    Boolean(channelId) &&
    channelId !== 'all';

  const isActiveViewing = () => {
    if (pageHidden || frozen) return false;
    if (typeof document === 'undefined') return true;
    return document.visibilityState === 'visible' && windowFocused;
  };

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const abortInFlight = () => {
    if (abortController) {
      abortController.abort();
      abortController = null;
    }
    inFlight = false;
  };

  const scheduleNext = (delayMs: number) => {
    clearTimer();
    const clamped = Math.max(0, delayMs);
    nextAllowedAt = Date.now() + clamped;
    if (!canPoll() || !isActiveViewing()) return;
    timerId = setTimeout(() => {
      timerId = null;
      void tick();
    }, clamped);
  };

  const tick = async () => {
    if (!canPoll() || !isActiveViewing() || inFlight) return;
    clearTimer();
    const controller = new AbortController();
    abortController = controller;
    inFlight = true;
    emit({ isPolling: true, isPaused: false });

    try {
      const next = await fetcher(channelId, controller.signal);
      if (stopped || controller.signal.aborted) return;

      errorCount = 0;
      const nextBaseMs =
        next.recommended_interval_sec > 0
          ? next.recommended_interval_sec * 1000
          : DEFAULT_INTERVAL_MS;
      baseIntervalMs = nextBaseMs;

      const deltas = computeDeltas(state.data, next);
      if (abortController === controller) {
        inFlight = false;
        abortController = null;
      }

      emit({
        data: next,
        deltas,
        isPolling: true,
        isPaused: false,
        error: null,
        lastUpdatedAt: next.fetched_at,
        intervalMs: nextBaseMs,
      });

      scheduleNext(nextBaseMs);
    } catch (err) {
      if (abortController === controller) {
        inFlight = false;
        abortController = null;
      }
      if (stopped || controller.signal.aborted || isAbortError(err)) {
        return;
      }

      errorCount += 1;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : undefined;

      let backoffMs = Math.min(MAX_BACKOFF_MS, baseIntervalMs * Math.pow(2, errorCount));
      if (status === 429) {
        backoffMs = Math.max(RATE_LIMIT_MIN_MS, backoffMs);
      }

      emit({
        isPolling: false,
        isPaused: !isActiveViewing(),
        error: err instanceof Error ? err.message : 'Live metrics request failed',
        intervalMs: backoffMs,
      });

      scheduleNext(backoffMs);
    }
  };

  const pause = () => {
    clearTimer();
    abortInFlight();
    if (!stopped && canPoll()) {
      emit({ isPolling: false, isPaused: true });
    }
  };

  const resume = () => {
    if (!canPoll() || !isActiveViewing()) return;
    const remaining = nextAllowedAt - Date.now();
    if (remaining > 0) {
      emit({ isPaused: false });
      scheduleNext(remaining);
      return;
    }
    void tick();
  };

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      pageHidden = false;
      frozen = false;
      windowFocused = readFocus();
      resume();
    } else {
      pause();
    }
  };

  const onPageHide = () => {
    pageHidden = true;
    pause();
  };

  const onFreeze = () => {
    frozen = true;
    pause();
  };

  const onBlur = () => {
    windowFocused = false;
    pause();
  };

  const onFocus = () => {
    windowFocused = true;
    resume();
  };

  const onPageShow = () => {
    pageHidden = false;
    windowFocused = readFocus();
    resume();
  };

  const onResume = () => {
    frozen = false;
    windowFocused = readFocus();
    resume();
  };

  const attachListeners = () => {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisibilityChange);
      document.addEventListener('freeze', onFreeze);
      document.addEventListener('resume', onResume);
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);
      window.addEventListener('blur', onBlur);
      window.addEventListener('focus', onFocus);
    }
  };

  const detachListeners = () => {
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('freeze', onFreeze);
      document.removeEventListener('resume', onResume);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    }
  };

  const start = () => {
    if (!canPoll()) {
      emit({ isPolling: false, isPaused: false });
      return;
    }
    attachListeners();
    if (isActiveViewing()) {
      void tick();
    } else {
      emit({ isPolling: false, isPaused: true });
    }
  };

  const stop = () => {
    stopped = true;
    clearTimer();
    abortInFlight();
    detachListeners();
    emit({ isPolling: false, isPaused: false });
  };

  return { start, stop, getState: () => state };
}

export function useLiveMetrics({
  channelId,
  enabled,
}: {
  channelId: string;
  enabled: boolean;
}): LiveMetricsState {
  const [state, setState] = useState<LiveMetricsState>({
    data: null,
    deltas: null,
    isPolling: false,
    isPaused: false,
    error: null,
    lastUpdatedAt: null,
    intervalMs: DEFAULT_INTERVAL_MS,
  });

  useEffect(() => {
    if (!enabled || !channelId || channelId === 'all') {
      setState((prev) => ({
        data: channelId === 'all' || !channelId ? null : prev.data,
        deltas: null,
        isPolling: false,
        isPaused: false,
        error: null,
        lastUpdatedAt: prev.lastUpdatedAt,
        intervalMs: DEFAULT_INTERVAL_MS,
      }));
      return;
    }

    const controller = createLiveMetricsController({
      channelId,
      enabled,
      onStateChange: setState,
    });
    controller.start();
    return () => {
      controller.stop();
    };
  }, [channelId, enabled]);

  return state;
}
