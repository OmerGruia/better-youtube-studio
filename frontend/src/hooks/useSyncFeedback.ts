import { useEffect, useRef, useState } from 'react';

interface UseSyncFeedbackOptions {
  syncing: boolean;
  expired: boolean;
  lastSyncedAt?: string | null;
  label: string;
}

interface UseSyncFeedbackResult {
  justSynced: boolean;
  shouldAnimateLabel: boolean;
}

const JUST_SYNCED_DURATION_MS = 1200;

export function useSyncFeedback({
  syncing,
  expired,
  lastSyncedAt,
  label,
}: UseSyncFeedbackOptions): UseSyncFeedbackResult {
  const [justSynced, setJustSynced] = useState(false);
  const settledSyncedAtRef = useRef<string | null | undefined>(lastSyncedAt);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prevLabelRef = useRef(label);
  const hasLabelChangedRef = useRef(false);
  if (label !== prevLabelRef.current) {
    prevLabelRef.current = label;
    hasLabelChangedRef.current = true;
  }

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    if (syncing || expired) {
      clearTimer();
      setJustSynced(false);
      if (expired) {
        settledSyncedAtRef.current = lastSyncedAt;
      }
      return clearTimer;
    }

    const prev = settledSyncedAtRef.current;
    settledSyncedAtRef.current = lastSyncedAt;

    if (prev && lastSyncedAt && lastSyncedAt !== prev) {
      const prevTime = Date.parse(prev);
      const nextTime = Date.parse(lastSyncedAt);
      const advanced =
        Number.isFinite(prevTime) && Number.isFinite(nextTime)
          ? nextTime > prevTime
          : true;

      if (advanced) {
        clearTimer();
        setJustSynced(true);
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setJustSynced(false);
        }, JUST_SYNCED_DURATION_MS);
      }
    }

    return clearTimer;
  }, [syncing, expired, lastSyncedAt]);

  return {
    justSynced: justSynced && !syncing && !expired,
    shouldAnimateLabel: hasLabelChangedRef.current,
  };
}
