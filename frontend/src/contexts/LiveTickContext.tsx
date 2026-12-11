import React, { createContext, useContext } from 'react';
import type { LiveVideoMetrics } from '../api/types';

export interface LiveTickContextValue {
  enabled: boolean;
  fetchedAt: string | null;
  channelId: string | null;
  subscriberActive: boolean;
  totalViewsActive: boolean;
  liveVideoMap: ReadonlyMap<string, LiveVideoMetrics> | null;
}

const DEFAULT_CONTEXT: LiveTickContextValue = {
  enabled: false,
  fetchedAt: null,
  channelId: null,
  subscriberActive: false,
  totalViewsActive: false,
  liveVideoMap: null,
};

const LiveTickContext = createContext<LiveTickContextValue>(DEFAULT_CONTEXT);

export const LiveTickProvider: React.FC<{
  value: LiveTickContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <LiveTickContext.Provider value={value}>{children}</LiveTickContext.Provider>
);

export function useLiveTickContext(): LiveTickContextValue {
  return useContext(LiveTickContext);
}
