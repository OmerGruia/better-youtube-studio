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
            ? '#0D0D0F'
            : '#F2F2F5';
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
 * Token-backed chart colors that automatically adapt to light/dark mode.
 * Restrained monochrome primary series, with semantic accents reserved for signals.
 */
export const CHART_TOKENS = {
  primaryStroke: 'var(--lg-text-primary)',
  primaryFill: 'var(--lg-text-primary)',
  secondaryStroke: 'var(--lg-text-secondary)',
  secondaryFill: 'var(--lg-text-muted)',
  mutedBar: 'var(--lg-text-muted)',
  gridStroke: 'var(--lg-border)',
  axisStroke: 'var(--lg-border)',
  axisTick: 'var(--lg-text-secondary)',
  tooltipBg: 'var(--lg-surface-elevated)',
  tooltipBorder: 'var(--lg-border)',
  tooltipText: 'var(--lg-text-primary)',
  cursorFill: 'color-mix(in srgb, var(--lg-text-primary) 6%, transparent)',
  success: '#22c55e',
  successText: '#22c55e',
  warning: '#f59e0b',
  warningText: '#f59e0b',
  error: '#ef4444',
  errorText: '#ef4444',
  accent: 'var(--lg-accent)',
} as const;

export const RECHARTS_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: CHART_TOKENS.tooltipBg,
  border: `1px solid ${CHART_TOKENS.tooltipBorder}`,
  borderRadius: '10px',
  color: CHART_TOKENS.tooltipText,
  fontSize: '12px',
  boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
  backdropFilter: 'blur(16px)',
};

export const RECHARTS_TOOLTIP_ITEM_STYLE: React.CSSProperties = {
  color: CHART_TOKENS.tooltipText,
  fontSize: '12px',
};

export const RECHARTS_TOOLTIP_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--lg-text-secondary)',
  fontWeight: 600,
  marginBottom: '2px',
};
