import { useCallback, useSyncExternalStore } from 'react';

type Listener = () => void;

interface MobileStore {
  mql: MediaQueryList;
  listeners: Set<Listener>;
  listening: boolean;
  onChange: () => void;
}

const stores = new Map<number, MobileStore>();

function getStore(maxWidth: number): MobileStore | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  let entry = stores.get(maxWidth);
  if (!entry) {
    const mql = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const listeners = new Set<Listener>();
    const created: MobileStore = {
      mql,
      listeners,
      listening: false,
      onChange: () => {
        for (const listener of created.listeners) {
          listener();
        }
      },
    };
    stores.set(maxWidth, created);
    entry = created;
  }
  return entry;
}

function getServerSnapshot(): boolean {
  return false;
}

export function getIsMobileSnapshot(maxWidth = 768): boolean {
  return getStore(maxWidth)?.mql.matches ?? false;
}

export function subscribeIsMobile(maxWidth: number, listener: Listener): () => void {
  const store = getStore(maxWidth);
  if (!store) return () => {};
  store.listeners.add(listener);
  if (!store.listening) {
    store.listening = true;
    if (typeof store.mql.addEventListener === 'function') {
      store.mql.addEventListener('change', store.onChange);
    } else if (typeof store.mql.addListener === 'function') {
      store.mql.addListener(store.onChange);
    }
  }
  return () => {
    store.listeners.delete(listener);
    if (store.listeners.size === 0 && store.listening) {
      store.listening = false;
      if (typeof store.mql.removeEventListener === 'function') {
        store.mql.removeEventListener('change', store.onChange);
      } else if (typeof store.mql.removeListener === 'function') {
        store.mql.removeListener(store.onChange);
      }
    }
  };
}

export function useIsMobile(maxWidth = 768): boolean {
  const subscribe = useCallback(
    (listener: Listener) => subscribeIsMobile(maxWidth, listener),
    [maxWidth],
  );

  const getSnapshot = useCallback(
    () => getIsMobileSnapshot(maxWidth),
    [maxWidth],
  );

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
