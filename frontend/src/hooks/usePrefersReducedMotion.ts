import { useSyncExternalStore } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

type Listener = () => void;

interface MediaStore {
  mql: MediaQueryList | null;
  listeners: Set<Listener>;
  listening: boolean;
  onChange: () => void;
}

const store: MediaStore = {
  mql: null,
  listeners: new Set(),
  listening: false,
  onChange: () => {
    for (const listener of store.listeners) {
      listener();
    }
  },
};

function getMediaQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  if (!store.mql) {
    store.mql = window.matchMedia(REDUCED_MOTION_QUERY);
  }
  return store.mql;
}

export function getPrefersReducedMotion(): boolean {
  return getMediaQuery()?.matches ?? false;
}

export function subscribePrefersReducedMotion(listener: Listener): () => void {
  const mql = getMediaQuery();
  if (!mql) {
    return () => {};
  }
  store.listeners.add(listener);
  if (!store.listening) {
    store.listening = true;
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', store.onChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(store.onChange);
    }
  }
  return () => {
    store.listeners.delete(listener);
    if (store.listeners.size === 0 && store.listening) {
      store.listening = false;
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', store.onChange);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(store.onChange);
      }
    }
  };
}

function getServerSnapshot(): boolean {
  return false;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribePrefersReducedMotion,
    getPrefersReducedMotion,
    getServerSnapshot,
  );
}
