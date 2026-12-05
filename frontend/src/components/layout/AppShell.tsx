import React, { useEffect, useRef } from 'react';
import {
  Activity,
  BarChart3,
  CalendarClock,
  Film,
  FlaskConical,
  Layers,
  MessageSquare,
  Monitor,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
} from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
} from '@/components/liquid-glass/glass-button-group';
import { GlassTabs, type GlassTabOption } from '@/components/liquid-glass/glass-tabs';
import type { NavView, SyncStatus } from '../../api/types';
import { useIsMobile } from '../../hooks/useIsMobile';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { useSyncFeedback } from '../../hooks/useSyncFeedback';
import type { ThemeMode } from '../../theme';
import { formatRelativeTime } from '../../utils/format';

export interface AppShellProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  channelCount: number;
  hasExpiredSessions: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  syncStatus?: SyncStatus;
  isSyncing?: boolean;
  onSyncNow: () => void;
  onOpenCommandPalette: () => void;
  onQuickRefresh?: () => Promise<void> | void;
  banner?: React.ReactNode;
  topBar: React.ReactNode;
  mobileDock?: React.ReactNode;
  children: React.ReactNode;
}

const VIEW_TITLES: Record<NavView, string> = {
  overview: 'Overview',
  videos: 'Videos',
  comments: 'Comments',
  experiments: 'Experiments',
  queue: 'Queue',
  cross_platform: 'Cross-Platform',
  settings: 'Settings',
};

type CoreNavView = 'overview' | 'videos' | 'comments' | 'queue' | 'cross_platform';

const CORE_NAV_OPTIONS: readonly GlassTabOption<CoreNavView>[] = [
  {
    value: 'overview',
    label: 'Overview',
    icon: <BarChart3 size={15} strokeWidth={1.85} />,
  },
  {
    value: 'videos',
    label: 'Videos',
    icon: <Film size={15} strokeWidth={1.85} />,
  },
  {
    value: 'comments',
    label: 'Comments',
    icon: <MessageSquare size={15} strokeWidth={1.85} />,
  },
  {
    value: 'queue',
    label: 'Queue',
    icon: <CalendarClock size={15} strokeWidth={1.85} />,
  },
  {
    value: 'cross_platform',
    label: 'Cross-Platform',
    icon: <Layers size={15} strokeWidth={1.85} />,
  },
];

const CORE_VIEW_SET = new Set<NavView>([
  'overview',
  'videos',
  'comments',
  'queue',
  'cross_platform',
]);

export const AppShell: React.FC<AppShellProps> = ({
  activeView,
  onSelectView,
  channelCount,
  hasExpiredSessions,
  themeMode,
  onChangeThemeMode,
  syncStatus,
  isSyncing = false,
  onSyncNow,
  onOpenCommandPalette,
  onQuickRefresh,
  banner,
  topBar,
  mobileDock,
  children,
}) => {
  const isMobile = useIsMobile();
  const mobileShellRef = useRef<HTMLDivElement | null>(null);

  const syncing = isSyncing || Boolean(syncStatus?.is_syncing);
  const expired = hasExpiredSessions || Boolean(syncStatus?.has_expired_sessions);
  const mobileSyncLabel = (() => {
    if (syncing) return 'Syncing…';
    if (expired) return 'Expired';
    if (!syncStatus?.last_synced_at) return 'Idle';
    const rel = formatRelativeTime(syncStatus.last_synced_at);
    return rel === 'Just now' ? 'Just now' : rel;
  })();

  const { justSynced, shouldAnimateLabel } = useSyncFeedback({
    syncing,
    expired,
    lastSyncedAt: syncStatus?.last_synced_at,
    label: mobileSyncLabel,
  });

  const {
    state: pullState,
    pullDistance,
    progress: pullProgress,
    isDragging: isPullDragging,
  } = usePullToRefresh({
    containerRef: mobileShellRef,
    enabled: isMobile && Boolean(onQuickRefresh),
    onRefresh: async () => {
      await onQuickRefresh?.();
    },
  });

  useEffect(() => {
    if (isMobile) {
      window.scrollTo(0, 0);
    }
  }, [activeView, isMobile]);

  const cycleThemeMode = () => {
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const idx = order.indexOf(themeMode);
    onChangeThemeMode(order[(idx + 1) % order.length]);
  };

  const themeIcon =
    themeMode === 'light' ? (
      <Sun size={16} strokeWidth={1.8} />
    ) : themeMode === 'dark' ? (
      <Moon size={16} strokeWidth={1.8} />
    ) : (
      <Monitor size={16} strokeWidth={1.8} />
    );

  if (isMobile) {
    const pullLabel =
      pullState === 'refreshing'
        ? 'Refreshing…'
        : pullState === 'ready'
          ? 'Release to refresh'
          : pullState === 'pulling'
            ? 'Pull to refresh'
            : '';

    return (
      <div
        ref={mobileShellRef}
        className="bys-mobile-shell lg-ambient-canvas min-h-screen w-full text-[var(--lg-text-primary)]"
      >
        <header className="bys-mobile-topbar">
          <span className="truncate text-[17px] font-semibold tracking-[-0.02em] text-[var(--lg-text-primary)]">
            {VIEW_TITLES[activeView]}
          </span>

          <button
            type="button"
            className={`bys-mobile-status-chip tabular-nums ${expired && !syncing ? 'is-expired' : ''} ${syncing ? 'is-syncing' : ''} ${justSynced ? 'is-just-synced' : ''}`}
            onClick={() => onSelectView('settings')}
            aria-label={`Sync status: ${mobileSyncLabel}. Tap to open Settings.`}
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 rounded-full ${
                syncing
                  ? 'animate-pulse bg-neutral-500 dark:bg-neutral-300'
                  : expired
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
            />
            <span className="bys-sync-label-clip">
              <span
                key={mobileSyncLabel}
                className={shouldAnimateLabel ? 'bys-sync-label-swap' : undefined}
              >
                {mobileSyncLabel}
              </span>
            </span>
          </button>
        </header>

        {banner && <div className="bys-mobile-banner">{banner}</div>}

        <main className="bys-mobile-main">
          <div
            className={`bys-ptr-slot ${isPullDragging ? 'is-dragging' : ''} ${pullState !== 'idle' ? `is-${pullState}` : ''}`}
            style={{ height: `${pullDistance}px` }}
            aria-live="polite"
            aria-hidden={pullState === 'idle'}
          >
            {pullState !== 'idle' && (
              <div
                className="bys-ptr-pill"
                style={{
                  opacity: pullState === 'refreshing' ? 1 : Math.min(1, pullProgress * 1.15),
                  transform: `scale(${pullState === 'refreshing' ? 1 : 0.9 + pullProgress * 0.1})`,
                }}
              >
                <RefreshCw
                  size={14}
                  strokeWidth={2}
                  className={pullState === 'refreshing' ? 'bys-spin' : undefined}
                  style={
                    pullState === 'refreshing'
                      ? undefined
                      : { transform: `rotate(${Math.round(pullProgress * 180)}deg)` }
                  }
                  aria-hidden="true"
                />
                <span>{pullLabel}</span>
              </div>
            )}
          </div>
          <div className="bys-page bys-page-mobile">{children}</div>
        </main>

        {mobileDock}
      </div>
    );
  }

  const showContextStrip = activeView !== 'settings';
  const coreTabValue: CoreNavView | null = CORE_VIEW_SET.has(activeView)
    ? (activeView as CoreNavView)
    : null;

  return (
    <div className="lg-ambient-canvas min-h-screen w-full text-[var(--lg-text-primary)]">
      {/* Row 1: Sticky Floating Glass Nav Bar */}
      <header className="pointer-events-none sticky top-0 z-30 w-full px-6 pt-4 pb-2">
        <div className="pointer-events-auto mx-auto flex h-12 max-w-[1440px] items-center justify-between gap-4">
          {/* Brand Mark */}
          <button
            type="button"
            onClick={() => onSelectView('overview')}
            className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-2.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 text-[14px] font-semibold tracking-[-0.02em] text-[var(--lg-text-primary)] shadow-sm backdrop-blur-xl transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lg-accent)]"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-900 text-white dark:bg-neutral-200 dark:text-neutral-950">
              <Activity size={14} strokeWidth={2.2} />
            </span>
            <span className="hidden xl:inline">Better Studio</span>
          </button>

          {/* Center Core Navigation Tabs */}
          <nav
            aria-label="Primary navigation"
            className="flex min-w-0 items-center justify-center overflow-x-auto"
          >
            <GlassTabs
              aria-label="Primary views"
              size="md"
              value={coreTabValue}
              onValueChange={(next) => onSelectView(next)}
              options={CORE_NAV_OPTIONS}
              className="border border-black/[0.06] shadow-sm backdrop-blur-xl dark:border-white/[0.1]"
            />
          </nav>

          {/* Right Workspace Actions + Sync */}
          <div className="flex shrink-0 items-center gap-2.5">
            <GlassButtonGroup
              aria-label="Workspace tools"
              size="md"
              material="clear"
              tempo="quick"
            >
              <GlassButtonGroupItem
                aria-label="Experiments"
                title="Experiments"
                aria-current={activeView === 'experiments' ? 'page' : undefined}
                onClick={() => onSelectView('experiments')}
                className={`px-2.5! ${
                  activeView === 'experiments'
                    ? 'bg-black/[0.08] text-neutral-950 dark:bg-white/[0.16] dark:text-white'
                    : ''
                }`}
              >
                <FlaskConical size={16} strokeWidth={1.8} />
              </GlassButtonGroupItem>

              <GlassButtonGroupItem
                aria-label={expired ? 'Settings (session expired)' : 'Settings'}
                title={expired ? 'Settings — Session expired' : 'Settings'}
                aria-current={activeView === 'settings' ? 'page' : undefined}
                onClick={() => onSelectView('settings')}
                className={`px-2.5! ${
                  activeView === 'settings'
                    ? 'bg-black/[0.08] text-neutral-950 dark:bg-white/[0.16] dark:text-white'
                    : ''
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Settings size={16} strokeWidth={1.8} />
                  {expired && (
                    <span
                      aria-hidden="true"
                      className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-neutral-900"
                    />
                  )}
                </span>
              </GlassButtonGroupItem>

              <GlassButtonGroupSeparator />

              <GlassButtonGroupItem
                aria-label="Search (⌘K)"
                title="Search (⌘K)"
                onClick={onOpenCommandPalette}
                className="px-2.5!"
              >
                <Search size={16} strokeWidth={1.8} />
              </GlassButtonGroupItem>

              <GlassButtonGroupItem
                aria-label={`Theme: ${themeMode} (click to switch)`}
                title={`Theme: ${themeMode}`}
                onClick={cycleThemeMode}
                className="px-2.5!"
              >
                {themeIcon}
              </GlassButtonGroupItem>
            </GlassButtonGroup>

            <GlassButton
              material="tinted"
              size="md"
              tempo="quick"
              disabled={channelCount === 0 || syncing}
              onClick={onSyncNow}
              icon={
                <RefreshCw
                  size={14}
                  strokeWidth={2}
                  className={syncing ? 'bys-spin' : undefined}
                />
              }
              iconPosition="start"
              className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
            >
              {syncing ? 'Syncing…' : 'Sync'}
            </GlassButton>
          </div>
        </div>
      </header>

      {/* Scrollable Workspace Content */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-6 pt-2 pb-12">
        {showContextStrip && topBar}
        {banner}
        {children}
      </main>
    </div>
  );
};
