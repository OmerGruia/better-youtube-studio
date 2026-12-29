import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  IconButton,
  SegmentedControl,
  SegmentedControlItem,
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
  StatusDot,
  StudioAppShell,
  Text,
  VStack,
} from '../../ui';
import type { ThemeMode } from '../../theme';
import {
  ArrowRight,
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
import type {
  Channel,
  ContentFilter,
  DateRangeFilter,
  NavView,
  PlatformFilter,
  SyncStatus,
  VideoRow,
} from '../../api/types';
import { useIsMobile } from '../../hooks/useIsMobile';
import { getPrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { useSyncFeedback } from '../../hooks/useSyncFeedback';
import { formatCompactNumber, formatRelativeTime, toCompactThumbnailUrl } from '../../utils/format';
import type { LiveMetricsState } from '../../hooks/useLiveMetrics';
import { ExpandableSearch } from '../common/ExpandableSearch';
import { GlassMenu, type GlassMenuOption } from '../common/GlassMenu';
import { LivePill } from '../common/LivePill';
import { platformMeta } from '../common/PlatformBadge';
import { MobileFilterSlotProvider } from './MobileFilterSlotContext';

interface AppShellProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  onPrefetchView?: (view: NavView) => void;
  onPrefetchVideo?: (videoId: string) => void;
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
  channels: Channel[];
  allChannels: Channel[];
  connectedPlatforms: Set<string>;
  platform: PlatformFilter;
  onChangePlatform: (p: PlatformFilter) => void;
  selectedChannelId: string;
  onSelectChannel: (id: string) => void;
  contentType: ContentFilter;
  onChangeContentType: (ct: ContentFilter) => void;
  dateRange: DateRangeFilter;
  onChangeDateRange: (dr: DateRangeFilter) => void;
  mobileSearchQuery: string;
  onChangeMobileSearchQuery: (q: string) => void;
  mobileSearchOpen: boolean;
  onChangeMobileSearchOpen: (open: boolean) => void;
  onSubmitMobileSearch: () => void;
  quickSearchVideos: VideoRow[];
  onSelectQuickSearchVideo: (videoId: string) => void;
  externalMenuOpen?: boolean;
  liveEnabled?: boolean;
  onToggleLive?: () => void;
  liveState?: LiveMetricsState;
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

const DATE_OPTIONS: GlassMenuOption[] = [
  { value: '7d', label: 'Last 7 days' },
  { value: '28d', label: 'Last 28 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
];

const DATE_SHORT_LABELS: Record<DateRangeFilter, string> = {
  '7d': '7d',
  '28d': '28d',
  '90d': '90d',
  all: 'All time',
};

const CONTENT_OPTIONS: GlassMenuOption[] = [
  { value: 'all', label: 'All formats' },
  { value: 'short', label: 'Shorts' },
  { value: 'long_form', label: 'Long-form' },
];

const CONTENT_SHORT_LABELS: Record<ContentFilter, string> = {
  all: 'Type',
  short: 'Shorts',
  long_form: 'Long',
  post: 'Posts',
};

export const AppShell: React.FC<AppShellProps> = ({
  activeView,
  onSelectView,
  onPrefetchView,
  onPrefetchVideo,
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
  channels,
  allChannels,
  connectedPlatforms,
  platform,
  onChangePlatform,
  selectedChannelId,
  onSelectChannel,
  contentType,
  onChangeContentType,
  dateRange,
  onChangeDateRange,
  mobileSearchQuery,
  onChangeMobileSearchQuery,
  mobileSearchOpen,
  onChangeMobileSearchOpen,
  onSubmitMobileSearch,
  quickSearchVideos,
  onSelectQuickSearchVideo,
  externalMenuOpen = false,
  liveEnabled = false,
  onToggleLive,
  liveState,
  children,
}) => {
  const isMobile = useIsMobile();
  const mobileShellRef = useRef<HTMLDivElement | null>(null);
  const topbarRef = useRef<HTMLElement | null>(null);
  const quickPanelRef = useRef<HTMLDivElement | null>(null);
  const [openMenus, setOpenMenus] = useState<Set<string>>(() => new Set());
  const [quickPanelTop, setQuickPanelTop] = useState(64);
  const [mobileFilterSlot, setMobileFilterSlot] = useState<HTMLElement | null>(null);
  const ptrPageRef = useRef<HTMLDivElement | null>(null);
  const ptrPillRef = useRef<HTMLDivElement | null>(null);
  const ptrIconRef = useRef<HTMLSpanElement | null>(null);
  const ptrLastDistRef = useRef<number>(0);
  const ptrCleanupRef = useRef<(() => void) | null>(null);

  const clearPtrTransitionCleanup = useCallback(() => {
    ptrCleanupRef.current?.();
    ptrCleanupRef.current = null;
  }, []);

  useEffect(() => () => clearPtrTransitionCleanup(), [clearPtrTransitionCleanup]);

  const setMenuOpen = useCallback((id: string, open: boolean) => {
    setOpenMenus((prev) => {
      const has = prev.has(id);
      if (has === open) return prev;
      const next = new Set(prev);
      if (open) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }, []);

  const anyMenuOpen = openMenus.size > 0 || externalMenuOpen;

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

  const showQuickPanel =
    isMobile && mobileSearchOpen && activeView !== 'videos' && activeView !== 'comments';

  const handlePullFrame = useCallback(
    (distance: number, progress: number, isDragging: boolean) => {
      const pageEl = ptrPageRef.current;
      const pillEl = ptrPillRef.current;
      const iconEl = ptrIconRef.current;

      if (distance > 0) {
        clearPtrTransitionCleanup();
        ptrLastDistRef.current = distance;
        if (pageEl) {
          pageEl.style.transition = isDragging ? 'none' : '';
          pageEl.style.willChange = 'transform';
          pageEl.style.transform = `translate3d(0, ${distance}px, 0)`;
        }
        if (pillEl) {
          pillEl.style.opacity = isDragging ? String(Math.min(1, progress * 1.15)) : '1';
          pillEl.style.transform = isDragging ? `scale(${0.9 + progress * 0.1})` : 'scale(1)';
        }
        if (iconEl) {
          iconEl.style.transform = isDragging ? `rotate(${Math.round(progress * 180)}deg)` : '';
        }
        return;
      }

      const prevDist = ptrLastDistRef.current;
      ptrLastDistRef.current = 0;

      if (pillEl) {
        pillEl.style.opacity = '';
        pillEl.style.transform = '';
      }
      if (iconEl) {
        iconEl.style.transform = '';
      }
      if (!pageEl) return;

      pageEl.style.transition = '';
      if (getPrefersReducedMotion() || prevDist === 0) {
        clearPtrTransitionCleanup();
        pageEl.style.transform = '';
        pageEl.style.willChange = '';
        return;
      }

      clearPtrTransitionCleanup();
      const finishReset = () => {
        pageEl.removeEventListener('transitionend', onEnd);
        window.clearTimeout(timerId);
        ptrCleanupRef.current = null;
        pageEl.style.transform = '';
        pageEl.style.willChange = '';
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.target !== pageEl || e.propertyName !== 'transform') return;
        finishReset();
      };
      pageEl.addEventListener('transitionend', onEnd);
      const timerId = window.setTimeout(finishReset, 260);
      ptrCleanupRef.current = () => {
        pageEl.removeEventListener('transitionend', onEnd);
        window.clearTimeout(timerId);
      };
      pageEl.style.transform = 'translate3d(0, 0, 0)';
    },
    [clearPtrTransitionCleanup],
  );

  const {
    state: pullState,
    isDragging: isPullDragging,
  } = usePullToRefresh({
    containerRef: mobileShellRef,
    enabled: isMobile && Boolean(onQuickRefresh) && !showQuickPanel && !anyMenuOpen,
    onPullFrame: handlePullFrame,
    onRefresh: async () => {
      await onQuickRefresh?.();
    },
  });

  useEffect(() => {
    if (isMobile) {
      window.scrollTo(0, 0);
    }
  }, [activeView, isMobile]);

  useLayoutEffect(() => {
    if (!isMobile || !mobileSearchOpen) return;
    const updateTop = () => {
      const rect = topbarRef.current?.getBoundingClientRect();
      if (rect) {
        setQuickPanelTop(Math.round(rect.bottom + 6));
      }
    };
    updateTop();
    window.addEventListener('resize', updateTop);
    return () => window.removeEventListener('resize', updateTop);
  }, [isMobile, mobileSearchOpen]);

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

  const visibleNav = useMemo(
    () =>
      PRIMARY_NAV.filter((item) =>
        item.id === 'cross_platform' ? connectedPlatforms.size >= 2 : true,
      ),
    [connectedPlatforms],
  );

  const channelOptions = useMemo<GlassMenuOption[]>(() => {
    const base: GlassMenuOption[] = [
      {
        value: 'all',
        label: `All (${channels.length})`,
      },
    ];
    for (const ch of channels) {
      const meta = platformMeta(ch.platform);
      const dotVariant =
        ch.session_status === 'expired'
          ? 'warning'
          : ch.session_status === 'active' || ch.api_enabled
            ? 'success'
            : 'neutral';
      base.push({
        value: ch.id,
        label: ch.name,
        description: `${meta.label} · ${ch.video_count} videos`,
        dotVariant,
        badge: (
          <Text type="supporting" color="secondary" size="xsm">
            {meta.short}
          </Text>
        ),
      });
    }
    return base;
  }, [channels]);

  const platformOptions = useMemo<GlassMenuOption[]>(() => {
    const opts: GlassMenuOption[] = [{ value: 'all', label: 'All platforms' }];
    if (connectedPlatforms.has('youtube')) opts.push({ value: 'youtube', label: 'YouTube' });
    if (connectedPlatforms.has('tiktok')) opts.push({ value: 'tiktok', label: 'TikTok' });
    if (connectedPlatforms.has('instagram')) opts.push({ value: 'instagram', label: 'Instagram' });
    return opts;
  }, [connectedPlatforms]);

  const quickResults = useMemo(() => {
    const q = mobileSearchQuery.trim().toLowerCase();
    if (!q) return quickSearchVideos.slice(0, 5);
    return quickSearchVideos
      .filter(
        (v) =>
          v.title.toLowerCase().includes(q) ||
          v.video_id.toLowerCase().includes(q) ||
          v.channel_name.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [mobileSearchQuery, quickSearchVideos]);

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
        {visibleNav.map((item) => (
          <SideNavItem
            key={item.id}
            label={item.label}
            icon={item.icon}
            isSelected={activeView === item.id}
            onClick={() => onSelectView(item.id)}
            onMouseEnter={() => onPrefetchView?.(item.id)}
            onFocus={() => onPrefetchView?.(item.id)}
          />
        ))}
      </SideNavSection>

      <SideNavSection title="Workspace" isHeaderHidden>
        <SideNavItem
          label="Settings"
          icon={<Settings size={16} strokeWidth={1.75} />}
          isSelected={activeView === 'settings'}
          onClick={() => onSelectView('settings')}
          onMouseEnter={() => onPrefetchView?.('settings')}
          onFocus={() => onPrefetchView?.('settings')}
          endContent={
            hasExpiredSessions ? (
              <StatusDot variant="warning" label="Session expired" />
            ) : undefined
          }
        />
      </SideNavSection>
    </SideNav>
  );

  useEffect(() => {
    if (!showQuickPanel) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (topbarRef.current?.contains(target) || quickPanelRef.current?.contains(target)) {
        return;
      }
      onChangeMobileSearchOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onChangeMobileSearchOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showQuickPanel, onChangeMobileSearchOpen]);

  if (isMobile) {
    const pullLabel =
      pullState === 'refreshing'
        ? 'Refreshing…'
        : pullState === 'ready'
          ? 'Release to refresh'
          : pullState === 'pulling'
            ? 'Pull to refresh'
            : '';

    const selectedChannelLabel =
      selectedChannelId === 'all'
        ? `All (${channels.length})`
        : channels.find((c) => c.id === selectedChannelId)?.name ?? 'Channel';

    const platformTriggerLabel =
      platform === 'all'
        ? 'Platform'
        : platform === 'youtube'
          ? 'YouTube'
          : platform === 'tiktok'
            ? 'TikTok'
            : 'Instagram';

    return (
      <div ref={mobileShellRef} className="bys-mobile-shell">
        <header ref={topbarRef} className="bys-mobile-topbar">
          <div
            className={`bys-mobile-topbar-normal ${mobileSearchOpen ? 'is-hidden' : ''}`}
            aria-hidden={mobileSearchOpen}
          >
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

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              {selectedChannelId !== 'all' &&
                channels.length > 0 &&
                onToggleLive &&
                (channels.find((c) => c.id === selectedChannelId)?.platform ?? 'youtube') === 'youtube' && (
                <LivePill
                  compact
                  liveEnabled={liveEnabled}
                  liveState={liveState}
                  onToggle={onToggleLive}
                />
              )}
              <button
                type="button"
                tabIndex={mobileSearchOpen ? -1 : undefined}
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
                  <span
                    key={mobileSyncLabel}
                    className={shouldAnimateLabel ? 'bys-sync-label-swap' : undefined}
                  >
                    {mobileSyncLabel}
                  </span>
                </span>
              </button>

              <button
                type="button"
                tabIndex={mobileSearchOpen ? -1 : undefined}
                className="bys-search-trigger is-topbar"
                aria-label={activeView === 'comments' ? 'Search comments' : 'Search videos'}
                onClick={() => onChangeMobileSearchOpen(true)}
              >
                <Search size={16} strokeWidth={1.85} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className={`bys-mobile-topbar-search ${mobileSearchOpen ? 'is-open' : ''}`}>
            <ExpandableSearch
              variant="topbar"
              isOpen={mobileSearchOpen}
              onOpenChange={onChangeMobileSearchOpen}
              value={mobileSearchQuery}
              onChange={onChangeMobileSearchQuery}
              onSubmit={onSubmitMobileSearch}
              maxWidth="100%"
              label={activeView === 'comments' ? 'Search comments' : 'Search videos'}
              placeholder={
                activeView === 'comments'
                  ? 'Search comments, authors, videos…'
                  : 'Search videos, IDs, channels…'
              }
            />
          </div>
        </header>

        {allChannels.length > 0 && (
          <div className="bys-mobile-filter-bar" role="toolbar" aria-label="Workspace filters">
            <GlassMenu
              label="Channel"
              value={selectedChannelId}
              options={channelOptions}
              triggerContent={selectedChannelLabel}
              maxWidth={160}
              onSelect={onSelectChannel}
              onOpenChange={(open) => setMenuOpen('channel', open)}
            />

            {connectedPlatforms.size >= 2 && (
              <GlassMenu
                label="Platform"
                value={platform}
                options={platformOptions}
                triggerContent={platformTriggerLabel}
                onSelect={(val) => onChangePlatform(val as PlatformFilter)}
                onOpenChange={(open) => setMenuOpen('platform', open)}
              />
            )}

            <GlassMenu
              label="Date range"
              value={dateRange}
              options={DATE_OPTIONS}
              triggerContent={DATE_SHORT_LABELS[dateRange]}
              onSelect={(val) => onChangeDateRange(val as DateRangeFilter)}
              onOpenChange={(open) => setMenuOpen('date', open)}
            />

            {(() => {
              const selCh = channels.find((c) => c.id === selectedChannelId);
              const actPlat: PlatformFilter =
                selectedChannelId !== 'all' && selCh ? (selCh.platform ?? 'youtube') : platform;
              if (actPlat === 'tiktok') return null;
              const mobileContentOpts: GlassMenuOption[] =
                actPlat === 'instagram'
                  ? [
                      { value: 'all', label: 'All formats' },
                      { value: 'short', label: 'Reels' },
                      { value: 'post', label: 'Posts' },
                    ]
                  : actPlat === 'all' && connectedPlatforms.has('instagram')
                    ? [
                        ...CONTENT_OPTIONS,
                        { value: 'post', label: 'Posts' },
                      ]
                    : CONTENT_OPTIONS;
              const shortLbl =
                actPlat === 'instagram' && contentType === 'short'
                  ? 'Reels'
                  : CONTENT_SHORT_LABELS[contentType];
              return (
                <GlassMenu
                  label="Content type"
                  value={contentType}
                  options={mobileContentOpts}
                  triggerContent={shortLbl}
                  onSelect={(val) => onChangeContentType(val as ContentFilter)}
                  onOpenChange={(open) => setMenuOpen('type', open)}
                />
              );
            })()}

            <span ref={setMobileFilterSlot} id="bys-mobile-filter-slot" className="bys-mobile-filter-slot" />
          </div>
        )}

        {showQuickPanel &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={quickPanelRef}
              className="bys-quick-search-panel"
              style={{ top: `${quickPanelTop}px` }}
              role="region"
              aria-label="Quick search results"
            >
              <div className="bys-quick-search-header">
                {mobileSearchQuery.trim() ? 'Matching videos' : 'Recent videos'}
              </div>

              {quickResults.length === 0 ? (
                <div className="bys-quick-search-empty">
                  No videos match &ldquo;{mobileSearchQuery.trim()}&rdquo;
                </div>
              ) : (
                <div className="bys-quick-search-list">
                  {quickResults.map((v) => {
                    const thumbSrc = toCompactThumbnailUrl(v.thumbnail_url, v.video_id, v.platform);
                    return (
                      <button
                        key={v.video_id}
                        type="button"
                        className="bys-quick-search-row"
                        onClick={() => onSelectQuickSearchVideo(v.video_id)}
                        onMouseEnter={() => onPrefetchVideo?.(v.video_id)}
                        onFocus={() => onPrefetchVideo?.(v.video_id)}
                      >
                        {thumbSrc ? (
                          <img
                            src={thumbSrc}
                            alt=""
                            width={52}
                            height={30}
                            decoding="async"
                            className="bys-quick-search-thumb"
                          />
                        ) : (
                          <div className="bys-quick-search-thumb" aria-hidden="true" />
                        )}
                        <div className="bys-quick-search-meta">
                          <span className="bys-quick-search-title">{v.title}</span>
                          <span className="bys-quick-search-sub">
                            {v.channel_name} · {formatCompactNumber(v.views)} views
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {mobileSearchQuery.trim().length > 0 && (
                <button
                  type="button"
                  className="bys-quick-search-footer"
                  onClick={onSubmitMobileSearch}
                >
                  <span>View all in Videos</span>
                  <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              )}
            </div>,
            document.body,
          )}

        {banner && <div className="bys-mobile-banner">{banner}</div>}

        <main className="bys-mobile-main">
          <div
            className={`bys-ptr-slot ${isPullDragging ? 'is-dragging' : ''} is-${pullState}`}
            aria-live="polite"
            aria-hidden={pullState === 'idle'}
          >
            <div ref={ptrPillRef} className="bys-ptr-pill">
              <span ref={ptrIconRef} className="bys-ptr-icon">
                <RefreshCw
                  size={14}
                  strokeWidth={2}
                  className={pullState === 'refreshing' ? 'bys-spin' : undefined}
                  aria-hidden="true"
                />
              </span>
              <span>{pullLabel}</span>
            </div>
          </div>
          <div ref={ptrPageRef} className="bys-page bys-page-mobile">
            <MobileFilterSlotProvider slot={mobileFilterSlot}>
              {children}
            </MobileFilterSlotProvider>
          </div>
        </main>

        {mobileDock}
      </div>
    );
  }

  return (
    <StudioAppShell
      height="fill"
      variant="wash"
      contentPadding={0}
      banner={banner}
      topNav={topBar}
      sideNav={sideNav}
    >
      <div className="bys-page">{children}</div>
    </StudioAppShell>
  );
};
