import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface ToastOptions {
  type?: 'info' | 'success' | 'warning' | 'error';
  body: string;
  autoHideDuration?: number;
}

export type ShowToastFn = (options: ToastOptions) => void;

interface ToastItem extends ToastOptions {
  id: number;
}

const ToastContext = createContext<ShowToastFn>(() => {});

export const useToast = (): ShowToastFn => useContext(ToastContext);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const timersRef = useRef<Map<number, number>>(new Map());

  const dismiss = useCallback((id: number) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback<ShowToastFn>(
    (opts) => {
      const id = nextIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { ...opts, id }]);
      const duration = opts.autoHideDuration ?? 4000;
      if (duration > 0 && typeof window !== 'undefined') {
        const timer = window.setTimeout(() => dismiss(id), duration);
        timersRef.current.set(id, timer);
      }
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      if (typeof window !== 'undefined') {
        for (const timer of timers.values()) {
          window.clearTimeout(timer);
        }
      }
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      {typeof document !== 'undefined' &&
        toasts.length > 0 &&
        createPortal(
          <div className="st-toast-stack" aria-live="polite" aria-atomic="false">
            {toasts.map((t) => (
              <div
                key={t.id}
                className="st-toast"
                data-type={t.type ?? 'info'}
                role={t.type === 'error' ? 'alert' : 'status'}
              >
                <span className="st-toast-dot" aria-hidden="true" />
                <span className="st-toast-body">{t.body}</span>
                <button
                  type="button"
                  className="st-toast-close"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                >
                  <X size={13} />
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </ToastContext.Provider>
  );
};
