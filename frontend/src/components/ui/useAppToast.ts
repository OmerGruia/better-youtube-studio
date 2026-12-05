import { useCallback, useMemo } from 'react';
import { toast } from '@/components/liquid-glass/glass-toast';

export type AppToastTone = 'info' | 'success' | 'warning' | 'error';

export interface AppToastInput {
  title: string;
  description?: string;
  tone?: AppToastTone;
}

/** Thin wrapper around liquid-glass `toast` with normalized tone options. */
export function useAppToast() {
  const notify = useCallback(({ title, description, tone = 'info' }: AppToastInput) => {
    const options = description ? { description } : undefined;
    switch (tone) {
      case 'success':
        return toast.success(title, options);
      case 'warning':
        return toast.warning(title, options);
      case 'error':
        return toast.error(title, options);
      case 'info':
      default:
        return toast.info(title, options);
    }
  }, []);

  return useMemo(() => ({ notify }), [notify]);
}
