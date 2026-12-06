import React, { useEffect, useRef, useState } from 'react';
import { AppShell as AstryxAppShell } from '@astryxdesign/core/AppShell';
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { IconButton } from '@astryxdesign/core/IconButton';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { ThemeMode } from '@astryxdesign/core/theme';
import {
  BarChart3,
  CalendarClock,
  Film,
  FlaskConical,
  Layers,
  MessageSquare,
  Monitor,
  Moon,
  RefreshCw,
  Settings,
  Sun,
} from 'lucide-react';
import type { NavView, SyncStatus } from '../../api/types';
import { useIsMobile } from '../../hooks/useIsMobile';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { useSyncFeedback } from '../../hooks/useSyncFeedback';
import { formatRelativeTime } from '../../utils/format';

interface AppShellProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  channelCount: number;
  hasExpiredSessions: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  syncStatus?: SyncStatus;
  isSyncing?: boolean;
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

const PRIMARY_NAV: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={16} strokeWidth={1.75} /> },
  { id: 'videos', label: 'Videos', icon: <Film size={16} strokeWidth={1.75} /> },
  { id: 'comments', label: 'Comments', icon: <MessageSquare size={16} strokeWidth={1.75} /> },
  { id: 'experiments', label: 'Experiments', icon: <FlaskConical size={16} strokeWidth={1.75} /> },
  { id: 'queue', label: 'Queue', icon: <CalendarClock size={16} strokeWidth={1.75} /> },
  { id: 'cross_platform', label: 'Cross-Platform', icon: <Layers size={16} strokeWidth={1.75} /> },
];

const COLLAPSE_STORAGE_KEY = 'bys_sidebar_collapsed';

export const AppShell: React.FC<AppShellProps> = ({
  activeView,
  onSelectView,
  channelCount,
  hasExpiredSessions,
  themeMode,
  onChangeThemeMode,
  syncStatus,
  isSyncing = false,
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
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      const stored = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
      if (stored !== null) {
        return stored === 'true';
      }
      return typeof window !== 'undefined' && window.innerWidth <= 1120;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(max-width: 1120px)');
    const onChange = (event: MediaQueryListEvent) => {
      try {
        if (window.localStorage.getItem(COLLAPSE_STORAGE_KEY) !== null) {
          return;
        }
      } catch {
        // ignore storage errors
      }
      setCollapsed(event.matches);
    };
    mql.addEventListener('change', onChange);
    return () => {
      mql.removeEventListener('change', onChange);
    };
  }, []);

  const handleCollapsedChange = (next: boolean) => {
    setCollapsed(next);
    try {
      window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  };

  const cycleThemeMode = () => {
    const order: ThemeMode[] = ['dark', 'light', 'system'];
    const idx = order.indexOf(themeMode);
    onChangeThemeMode(order[(idx + 1) % order.length]);
  };

  const themeIcon =
    themeMode === 'light' ? (
      <Sun size={15} strokeWidth={1.75} />
    ) : themeMode === 'dark' ? (
      <Moon size={15} strokeWidth={1.75} />
    ) : (
      <Monitor size={15} strokeWidth={1.75} />
    );

  const sideNav = (
    <SideNav
      aria-label="Primary navigation"
      collapsible={{
        isCollapsed: collapsed,
        onCollapsedChange: handleCollapsedChange,
        hasButton: true,
        buttonLabel: collapsed ? 'Expand sidebar' : 'Collapse sidebar',
      }}
      header={
        <SideNavHeading
          heading="Better YT Studio"
          subheading="Local Studio"
          icon={
            <span
              aria-hidden="true"
              style={{
                width: 22,
                height: 22,
                borderRadius: 6,
                background: 'var(--color-background-surface)',
                border: '1px solid light-dark(rgba(201, 53, 30, 0.35), rgba(232, 69, 44, 0.45))',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: '#e8452c',
                  boxShadow: '0 0 8px rgba(232, 69, 44, 0.55)',
                }}
              />
            </span>
          }
        />
      }
      footer={
        collapsed ? undefined : (
          <VStack gap={3}>
            <SegmentedControl
              label="Appearance"
              size="sm"
              value={themeMode}
              onChange={(val) => onChangeThemeMode(val as ThemeMode)}
            >
              <SegmentedControlItem
                value="light"
                label="Light"
                isLabelHidden
                icon={<Sun size={14} strokeWidth={1.75} />}
              />
              <SegmentedControlItem
                value="dark"
                label="Dark"
                isLabelHidden
                icon={<Moon size={14} strokeWidth={1.75} />}
              />
              <SegmentedControlItem
                value="system"
                label="System"
                isLabelHidden
                icon={<Monitor size={14} strokeWidth={1.75} />}
              />
            </SegmentedControl>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {channelCount} {channelCount === 1 ? 'channel' : 'channels'} connected
            </Text>
          </VStack>
        )
      }
      footerIcons={
        collapsed ? (
          <IconButton
            label={`Theme: ${themeMode} (click to switch)`}
            tooltip={`Theme: ${themeMode}`}
            variant="ghost"
            size="sm"
            icon={themeIcon}
            onClick={cycleThemeMode}
          />
        ) : undefined
      }
    >
      <SideNavSection title="Analytics" isHeaderHidden>
        {PRIMARY_NAV.map((item) => (
          <SideNavItem
            key={item.id}
            label={item.label}
            icon={item.icon}
            isSelected={activeView === item.id}
            onClick={() => onSelectView(item.id)}
          />
        ))}
      </SideNavSection>

      <SideNavSection title="Workspace" isHeaderHidden>
        <SideNavItem
          label="Settings"
          icon={<Settings size={16} strokeWidth={1.75} />}
          isSelected={activeView === 'settings'}
          onClick={() => onSelectView('settings')}
          endContent={
            hasExpiredSessions ? (
              <StatusDot variant="warning" label="Session expired" />
            ) : undefined
          }
        />
      </SideNavSection>
    </SideNav>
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
      <div ref={mobileShellRef} className="bys-mobile-shell">
        <header className="bys-mobile-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span
              aria-hidden="true"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: '#e8452c',
                flexShrink: 0,
              }}
            />
            <Text weight="semibold" maxLines={1}>
              {VIEW_TITLES[activeView]}
            </Text>
          </div>

          <button
            type="button"
            className={`bys-mobile-status-chip tabular-nums ${expired && !syncing ? 'is-expired' : ''} ${syncing ? 'is-syncing' : ''} ${justSynced ? 'is-just-synced' : ''}`}
            onClick={() => onSelectView('settings')}
            aria-label={`Sync status: ${mobileSyncLabel}. Tap to open Settings.`}
          >
            <StatusDot
              variant={syncing ? 'accent' : expired ? 'warning' : 'success'}
              isPulsing={syncing}
              label={mobileSyncLabel}
            />
            <span className="bys-sync-label-clip">
              <span key={mobileSyncLabel} className={shouldAnimateLabel ? 'bys-sync-label-swap' : undefined}>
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

  return (
    <AstryxAppShell
      height="fill"
      variant="wash"
      contentPadding={0}
      banner={banner}
      topNav={topBar}
      sideNav={sideNav}
    >
      <div className="bys-page">{children}</div>
    </AstryxAppShell>
  );
};
