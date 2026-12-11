import React, { useState } from 'react';
import { useLiveTickContext } from '../../contexts/LiveTickContext';
import {
  createInitialLiveTickState,
  stepLiveTickState,
  type LiveTickInput,
  type LiveTickState,
} from '../../hooks/liveTick';
import { formatCompactNumber } from '../../utils/format';

export type LiveMetricTarget =
  | { kind: 'subscribers' }
  | { kind: 'total_views' }
  | { kind: 'video'; videoId: string; field: 'views' | 'likes' | 'comments' };

export function useLiveMetricTick(
  target: LiveMetricTarget,
  value: number | null | undefined,
): Pick<LiveTickState, 'sweepKey' | 'flashKey' | 'delta' | 'deltaKey'> {
  const ctx = useLiveTickContext();

  let active = false;
  let resetKey: string = '';

  if (ctx.enabled) {
    if (target.kind === 'subscribers') {
      active = ctx.subscriberActive;
      resetKey = ctx.channelId ?? '';
    } else if (target.kind === 'total_views') {
      active = ctx.totalViewsActive;
      resetKey = ctx.channelId ?? '';
    } else {
      const lv = ctx.liveVideoMap?.get(target.videoId);
      active = Boolean(lv && lv[target.field] != null);
      resetKey = target.videoId;
    }
  } else {
    resetKey = target.kind === 'video' ? target.videoId : (ctx.channelId ?? '');
  }

  const input: LiveTickInput = {
    active,
    fetchedAt: active ? ctx.fetchedAt : null,
    value,
    resetKey,
  };

  const [state, setState] = useState<LiveTickState>(() => createInitialLiveTickState(input));
  const next = stepLiveTickState(state, input);
  if (next !== state) {
    setState(next);
  }

  return {
    sweepKey: next.sweepKey,
    flashKey: next.flashKey,
    delta: next.delta,
    deltaKey: next.deltaKey,
  };
}

export const LiveSweep: React.FC<{ sweepKey: number }> = ({ sweepKey }) => {
  if (sweepKey <= 0) return null;
  return <span key={sweepKey} className="bys-live-sweep" aria-hidden="true" />;
};

export const LiveDeltaChip: React.FC<{
  delta: number | null;
  deltaKey: number;
}> = ({ delta, deltaKey }) => {
  if (delta == null || delta <= 0 || deltaKey <= 0) return null;
  return (
    <span key={deltaKey} className="bys-live-delta-chip" aria-hidden="true">
      +{formatCompactNumber(delta)}
    </span>
  );
};

export const LiveFlash: React.FC<{
  flashKey: number;
  children: React.ReactNode;
}> = ({ flashKey, children }) => {
  if (flashKey <= 0) return <>{children}</>;
  return (
    <span key={flashKey} className="bys-live-flash">
      {children}
    </span>
  );
};
