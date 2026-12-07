import React, { useEffect, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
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
  MoreHorizontal,
  RefreshCw,
  RotateCw,
  Settings,
  Sun,
} from 'lucide-react';
import type { Channel, NavView, SyncStatus } from '../../api/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { scrollToTop } from '../../utils/scroll';
import { GlassMenu, type GlassMenuOption } from '../common/GlassMenu';

export interface MobileBottomDockProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  onPrefetchView?: (view: NavView) => void;
  hasExpiredSessions: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  channels: Channel[];
  connectedPlatforms: Set<string>;
  syncStatus?: SyncStatus;
  isSyncing: boolean;
  onSyncNow: () => void;
  mobileSearchOpen?: boolean;
  onMoreMenuOpenChange?: (open: boolean) => void;
}

const TAB_ITEMS: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={20} strokeWidth={1.75} /> },
  { id: 'videos', label: 'Videos', icon: <Film size={20} strokeWidth={1.75} /> },
  { id: 'comments', label: 'Comments', icon: <MessageSquare size={20} strokeWidth={1.75} /> },
];

const MORE_VIEWS: NavView[] = ['queue', 'experiments', 'cross_platform', 'settings'];

export const MobileBottomDock: React.FC<MobileBottomDockProps> = React.memo(({
  activeView,
  onSelectView,
  onPrefetchView,
  hasExpiredSessions,
  themeMode,
  onChangeThemeMode,
  channels,
  connectedPlatforms,
  syncStatus,
  isSyncing,
  onSyncNow,
  mobileSearchOpen = false,
  onMoreMenuOpenChange,
}) => {
  const [nudgedTab, setNudgedTab] = useState<NavView | null>(null);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);
  const prefersReducedMotion = usePrefersReducedMotion();

  const syncing = isSyncing || Boolean(syncStatus?.is_syncing);
  const isMoreActive = MORE_VIEWS.includes(activeView);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const checkViewport = () => {
      // Retract dock when iOS virtual keyboard shrinks visualViewport (ignoring pinch-zoom)
      const isPinchZoomed = vv.scale > 1.05;
      setIsKeyboardOpen(!isPinchZoomed && vv.height < window.innerHeight * 0.78);
    };
    checkViewport();
    vv.addEventListener('resize', checkViewport);
    return () => {
      vv.removeEventListener('resize', checkViewport);
    };
  }, []);

  const moreOptions = useMemo<GlassMenuOption[]>(() => {
    const opts: GlassMenuOption[] = [
      {
        value: 'queue',
        label: 'Queue',
        icon: <CalendarClock size={17} strokeWidth={1.75} />,
      },
      {
        value: 'experiments',
        label: 'Experiments',
        icon: <FlaskConical size={17} strokeWidth={1.75} />,
      },
    ];
    if (connectedPlatforms.size >= 2) {
      opts.push({
        value: 'cross_platform',
        label: 'Cross-Platform',
        icon: <Layers size={17} strokeWidth={1.75} />,
      });
    }
    opts.push({
      value: 'settings',
      label: 'Settings',
      icon: <Settings size={17} strokeWidth={1.75} />,
      badge: hasExpiredSessions ? <Badge variant="warning" label="Expired" /> : undefined,
    });
    opts.push({
      value: '__reload__',
      label: 'Reload App',
      icon: <RotateCw size={17} strokeWidth={1.75} />,
      role: 'menuitem',
    });
    return opts;
  }, [connectedPlatforms, hasExpiredSessions]);

  const isRetracted =
    isKeyboardOpen || (mobileSearchOpen && activeView !== 'videos' && activeView !== 'comments');

  return (
    <div
      className={`bys-mobile-dock ${isRetracted ? 'is-retracted' : ''}`}
      role="region"
      aria-label="Mobile navigation and controls"
      aria-hidden={isRetracted}
    >
      <nav className="bys-mobile-dock-pill" aria-label="Primary">
        {TAB_ITEMS.map((tab) => {
          const isSelected = activeView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              tabIndex={isRetracted ? -1 : undefined}
              className={`bys-mobile-tab ${isSelected ? 'is-active' : ''}`}
              aria-current={isSelected ? 'page' : undefined}
              onClick={() => {
                if (tab.id === activeView) {
                  scrollToTop(prefersReducedMotion);
                  if (!prefersReducedMotion) {
                    setNudgedTab(tab.id);
                  }
                  return;
                }
                onSelectView(tab.id);
              }}
              onMouseEnter={() => onPrefetchView?.(tab.id)}
              onFocus={() => onPrefetchView?.(tab.id)}
            >
              <span
                className={`bys-mobile-tab-icon ${nudgedTab === tab.id ? 'bys-tab-nudge' : ''}`}
                onAnimationEnd={() => setNudgedTab((prev) => (prev === tab.id ? null : prev))}
              >
                {tab.icon}
              </span>
              <span className="bys-mobile-tab-label">{tab.label}</span>
            </button>
          );
        })}

        <GlassMenu
          label="More"
          value={isMoreActive ? activeView : undefined}
          options={moreOptions}
          align="end"
          placement="above"
          showCheck={false}
          menuMinWidth={268}
          onOpenChange={onMoreMenuOpenChange}
          onSelect={(val) => {
            if (val === '__reload__') {
              window.location.reload();
              return;
            }
            onSelectView(val as NavView);
          }}
          footer={
            <div className="bys-glass-theme-row">
              <SegmentedControl
                label="Appearance"
                size="sm"
                layout="fill"
                value={themeMode}
                onChange={(val) => onChangeThemeMode(val as ThemeMode)}
              >
                <SegmentedControlItem
                  value="light"
                  label="Light"
                  icon={<Sun size={14} strokeWidth={1.75} />}
                />
                <SegmentedControlItem
                  value="dark"
                  label="Dark"
                  icon={<Moon size={14} strokeWidth={1.75} />}
                />
                <SegmentedControlItem
                  value="system"
                  label="Auto"
                  icon={<Monitor size={14} strokeWidth={1.75} />}
                />
              </SegmentedControl>
            </div>
          }
          renderTrigger={({ isOpen, onClick, ref, ariaProps }) => (
            <button
              ref={ref}
              type="button"
              tabIndex={isRetracted ? -1 : undefined}
              className={`bys-mobile-tab ${isMoreActive || isOpen ? 'is-active' : ''}`}
              onClick={onClick}
              {...ariaProps}
            >
              <span className="bys-mobile-tab-icon">
                <MoreHorizontal size={20} strokeWidth={1.75} />
                {hasExpiredSessions && (
                  <span className="bys-mobile-tab-dot" aria-label="Session expired" />
                )}
              </span>
              <span className="bys-mobile-tab-label">More</span>
            </button>
          )}
        />
      </nav>

      <button
        type="button"
        tabIndex={isRetracted ? -1 : undefined}
        className={`bys-mobile-sync-fab ${syncing ? 'is-syncing' : ''}`}
        onClick={onSyncNow}
        disabled={channels.length === 0 || syncing}
        aria-label={syncing ? 'Syncing…' : 'Sync now'}
      >
        <RefreshCw
          size={20}
          strokeWidth={2}
          className={syncing ? 'bys-spin' : undefined}
          aria-hidden="true"
        />
      </button>
    </div>
  );
});
