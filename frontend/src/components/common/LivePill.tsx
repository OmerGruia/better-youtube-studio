import React from 'react';
import { Tooltip } from '../../ui';
import type { LiveMetricsState } from '../../hooks/useLiveMetrics';

export interface LivePillProps {
  liveEnabled: boolean;
  liveState?: LiveMetricsState;
  onToggle: () => void;
  compact?: boolean;
}

export function formatLiveTooltip(liveEnabled: boolean, liveState?: LiveMetricsState): string {
  if (!liveEnabled) return 'Enable 5s live metrics polling';
  if (liveState?.error) {
    return `Live error: ${liveState.error} · Retrying every ${Math.round(liveState.intervalMs / 1000)}s`;
  }
  if (liveState?.isPaused) return 'Live paused (tab inactive)';
  if (liveState?.data) {
    const src =
      liveState.data.source === 'studio_http'
        ? 'Studio HTTP'
        : liveState.data.source === 'youtube_api'
          ? 'YouTube API'
          : 'DB fallback';
    const updated = new Date(liveState.data.fetched_at).toLocaleTimeString();
    return `Live · ${src} (${Math.round(liveState.intervalMs / 1000)}s) · Updated ${updated}`;
  }
  return 'Connecting live metrics…';
}

export const LivePill: React.FC<LivePillProps> = React.memo(({
  liveEnabled,
  liveState,
  onToggle,
  compact = false,
}) => {
  const tooltip = formatLiveTooltip(liveEnabled, liveState);
  const stateClass = liveEnabled
    ? liveState?.isPaused
      ? 'is-paused'
      : 'is-live'
    : '';
  const compactClass = compact ? 'is-compact' : '';

  const button = (
    <button
      type="button"
      className={`bys-live-pill tabular-nums ${stateClass} ${compactClass}`.trim()}
      aria-pressed={liveEnabled}
      aria-label={liveEnabled ? 'Disable live metrics' : 'Enable live metrics'}
      title={compact ? tooltip : undefined}
      onClick={onToggle}
    >
      <span className="bys-live-dot" aria-hidden="true" />
      <span>Live</span>
    </button>
  );

  if (compact) {
    return button;
  }

  return (
    <Tooltip content={tooltip} placement="below">
      {button}
    </Tooltip>
  );
});

LivePill.displayName = 'LivePill';
