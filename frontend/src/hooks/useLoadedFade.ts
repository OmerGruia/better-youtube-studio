import { useEffect, useRef, useState } from 'react';

export function useLoadedFade(isLoading: boolean): boolean {
  const wasLoadingRef = useRef(isLoading);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (isLoading) {
      wasLoadingRef.current = true;
      setFading(false);
      return;
    }
    if (wasLoadingRef.current) {
      wasLoadingRef.current = false;
      setFading(true);
      const timer = setTimeout(() => setFading(false), 240);
      return () => clearTimeout(timer);
    }
  }, [isLoading]);

  return fading;
}
