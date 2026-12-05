import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark' | 'system';

const THEME_STORAGE_KEY = 'bys_theme_mode';

export function readStoredThemeMode(): ThemeMode {
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') {
      return val;
    }
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

export function useThemeMode() {
  const [mode, setModeState] = useState<ThemeMode>(readStoredThemeMode);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (mode === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', mode);
    }

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;

    const syncDarkClassAndThemeColor = () => {
      const isDark = mode === 'dark' || (mode === 'system' && Boolean(mediaQuery?.matches));
      root.classList.toggle('dark', isDark);

      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!meta) return;
      const computed = getComputedStyle(root).backgroundColor.trim();
      const resolved =
        computed && computed !== 'rgba(0, 0, 0, 0)' && computed !== 'transparent'
          ? computed
          : isDark
            ? '#090C14'
            : '#F4F7FB';
      meta.setAttribute('content', resolved);
    };

    syncDarkClassAndThemeColor();

    if (mode !== 'system' || !mediaQuery) {
      return;
    }

    mediaQuery.addEventListener('change', syncDarkClassAndThemeColor);
    return () => {
      mediaQuery.removeEventListener('change', syncDarkClassAndThemeColor);
    };
  }, [mode]);

  return { mode, setMode };
}

/**
 * Token-backed chart colors that automatically adapt to Astryx light/dark mode.
 * Restrained monochrome primary series, with semantic accents reserved for signals.
 */
export const CHART_TOKENS = {
  primaryStroke: 'var(--color-text-primary)',
  primaryFill: 'var(--color-text-primary)',
  secondaryStroke: 'var(--color-text-secondary)',
  secondaryFill: 'var(--color-data-gray-3)',
  mutedBar: 'var(--color-data-gray-4)',
  gridStroke: 'var(--color-border)',
  axisStroke: 'var(--color-border)',
  axisTick: 'var(--color-text-secondary)',
  tooltipBg: 'var(--color-background-popover)',
  tooltipBorder: 'var(--color-border-emphasized)',
  tooltipText: 'var(--color-text-primary)',
  cursorFill: 'var(--color-overlay-hover)',
  success: 'var(--color-success)',
  successText: 'var(--color-text-success)',
  warning: 'var(--color-warning)',
  warningText: 'var(--color-text-warning)',
  error: 'var(--color-error)',
  errorText: 'var(--color-text-error)',
  accent: 'var(--color-accent)',
} as const;

export const RECHARTS_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: CHART_TOKENS.tooltipBg,
  border: `1px solid ${CHART_TOKENS.tooltipBorder}`,
  borderRadius: 'var(--radius-element)',
  color: CHART_TOKENS.tooltipText,
  fontSize: '12px',
  boxShadow: 'var(--shadow-med)',
};

export const RECHARTS_TOOLTIP_ITEM_STYLE: React.CSSProperties = {
  color: CHART_TOKENS.tooltipText,
  fontSize: '12px',
};

export const RECHARTS_TOOLTIP_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--color-text-secondary)',
  fontWeight: 600,
  marginBottom: '2px',
};
