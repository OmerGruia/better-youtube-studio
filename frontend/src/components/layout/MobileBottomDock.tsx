import React, { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { ThemeMode } from '@astryxdesign/core/theme';
import {
  BarChart3,
  CalendarClock,
  Check,
  ChevronRight,
  Film,
  FlaskConical,
  Layers,
  MessageSquare,
  Monitor,
  Moon,
  MoreHorizontal,
  RefreshCw,
  RotateCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type {
  Channel,
  ContentFilter,
  DateRangeFilter,
  NavView,
  PlatformFilter,
  SyncStatus,
} from '../../api/types';
import { platformMeta } from '../common/PlatformBadge';
import { useAnimatedOpen } from '../../hooks/useAnimatedOpen';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { scrollToTop } from '../../utils/scroll';

export interface MobileBottomDockProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  hasExpiredSessions: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  channels: Channel[];
  platform: PlatformFilter;
  onChangePlatform: (p: PlatformFilter) => void;
  selectedChannelId: string;
  onSelectChannel: (id: string) => void;
  contentType: ContentFilter;
  onChangeContentType: (ct: ContentFilter) => void;
  dateRange: DateRangeFilter;
  onChangeDateRange: (dr: DateRangeFilter) => void;
  syncStatus?: SyncStatus;
  isSyncing: boolean;
  onSyncNow: () => void;
  onOpenCommandPalette: () => void;
}

type ActiveSheet = 'filters' | 'more' | null;

const TAB_ITEMS: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={20} strokeWidth={1.75} /> },
  { id: 'videos', label: 'Videos', icon: <Film size={20} strokeWidth={1.75} /> },
  { id: 'comments', label: 'Comments', icon: <MessageSquare size={20} strokeWidth={1.75} /> },
  { id: 'queue', label: 'Queue', icon: <CalendarClock size={20} strokeWidth={1.75} /> },
];

const MORE_VIEWS: NavView[] = ['experiments', 'cross_platform', 'settings'];

export const MobileBottomDock: React.FC<MobileBottomDockProps> = ({
  activeView,
  onSelectView,
  hasExpiredSessions,
  themeMode,
  onChangeThemeMode,
  channels,
  platform,
  onChangePlatform,
  selectedChannelId,
  onSelectChannel,
  contentType,
  onChangeContentType,
  dateRange,
  onChangeDateRange,
  syncStatus,
  isSyncing,
  onSyncNow,
  onOpenCommandPalette,
}) => {
  const [openSheet, setOpenSheet] = useState<ActiveSheet>(null);
  const [nudgedTab, setNudgedTab] = useState<NavView | null>(null);
  const prefersReducedMotion = usePrefersReducedMotion();
  const filtersSheet = useAnimatedOpen(openSheet === 'filters');
  const moreSheet = useAnimatedOpen(openSheet === 'more');

  const syncing = isSyncing || Boolean(syncStatus?.is_syncing);
  const isMoreActive = MORE_VIEWS.includes(activeView);

  useBodyScrollLock(Boolean(openSheet));

  useEffect(() => {
    setOpenSheet(null);
  }, [activeView]);

  useEffect(() => {
    if (!openSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenSheet(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openSheet]);

  const filterSummary = (() => {
    const channelName =
      selectedChannelId === 'all'
        ? 'All Channels'
        : channels.find((c) => c.id === selectedChannelId)?.name ?? 'All Channels';
    const parts = [channelName];
    if (platform !== 'all') {
      parts.push(platform === 'youtube' ? 'YT' : platform === 'tiktok' ? 'TikTok' : 'IG');
    }
    if ((platform === 'all' || platform === 'youtube') && contentType !== 'all') {
      parts.push(contentType === 'short' ? 'Shorts' : 'Long');
    }
    parts.push(dateRange === 'all' ? 'All time' : dateRange);
    return parts.join(' · ');
  })();

  const handleSelectMoreView = (view: NavView) => {
    onSelectView(view);
    setOpenSheet(null);
  };

  return (
    <>
      <div className="bys-mobile-dock" role="region" aria-label="Mobile navigation and controls">
        {/* Floating Control Strip */}
        <div className="bys-mobile-control-strip">
          <button
            type="button"
            className="bys-mobile-filter-pill"
            onClick={() => setOpenSheet(openSheet === 'filters' ? null : 'filters')}
            aria-expanded={openSheet === 'filters'}
            aria-label={`Filters: ${filterSummary}`}
          >
            <SlidersHorizontal size={14} strokeWidth={2} className="bys-mobile-pill-icon" />
            <span className="bys-truncate">{filterSummary}</span>
          </button>

          <button
            type="button"
            className="bys-mobile-icon-btn"
            onClick={() => {
              setOpenSheet(null);
              onOpenCommandPalette();
            }}
            aria-label="Search"
          >
            <Search size={17} strokeWidth={1.85} />
          </button>

          <button
            type="button"
            className="bys-mobile-icon-btn bys-mobile-sync-btn"
            onClick={onSyncNow}
            disabled={channels.length === 0 || syncing}
            aria-label={syncing ? 'Syncing…' : 'Sync now'}
          >
            <RefreshCw
              size={17}
              strokeWidth={1.9}
              className={syncing ? 'bys-spin' : undefined}
            />
          </button>
        </div>

        {/* 5-Tab iOS Bottom Tab Bar */}
        <nav className="bys-mobile-tabbar" aria-label="Primary">
          {TAB_ITEMS.map((tab) => {
            const isSelected = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className={`bys-mobile-tab ${isSelected ? 'is-active' : ''}`}
                aria-current={isSelected ? 'page' : undefined}
                onClick={() => {
                  if (tab.id === activeView) {
                    if (openSheet !== null) {
                      setOpenSheet(null);
                    } else {
                      scrollToTop(prefersReducedMotion);
                      if (!prefersReducedMotion) {
                        setNudgedTab(tab.id);
                      }
                    }
                    return;
                  }
                  setOpenSheet(null);
                  onSelectView(tab.id);
                }}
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

          <button
            type="button"
            className={`bys-mobile-tab ${isMoreActive || openSheet === 'more' ? 'is-active' : ''}`}
            aria-expanded={openSheet === 'more'}
            onClick={() => setOpenSheet(openSheet === 'more' ? null : 'more')}
          >
            <span className="bys-mobile-tab-icon">
              <MoreHorizontal size={20} strokeWidth={1.75} />
              {hasExpiredSessions && (
                <span className="bys-mobile-tab-dot" aria-label="Session expired" />
              )}
            </span>
            <span className="bys-mobile-tab-label">More</span>
          </button>
        </nav>
      </div>

      {/* Filters Bottom Sheet */}
      {filtersSheet.shouldRender && (
        <div
          className="bys-sheet-backdrop"
          data-state={filtersSheet.state}
          onClick={() => setOpenSheet(null)}
          role="presentation"
        >
          <div
            className="bys-bottom-sheet"
            data-state={filtersSheet.state}
            role="dialog"
            aria-modal="true"
            aria-label="Workspace Filters"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bys-sheet-handle-wrap">
              <div className="bys-sheet-handle" />
            </div>

            <div className="bys-sheet-header">
              <Text weight="semibold">
                Filters
              </Text>
              <Button
                size="sm"
                variant="primary"
                label="Done"
                onClick={() => setOpenSheet(null)}
              />
            </div>

            <div className="bys-sheet-body">
              <VStack gap={4}>
                <VStack gap={2}>
                  <Text size="xsm" weight="semibold" color="secondary">
                    Channel
                  </Text>
                  <div className="bys-sheet-channel-list">
                    <button
                      type="button"
                      className={`bys-sheet-list-item ${selectedChannelId === 'all' ? 'is-selected' : ''}`}
                      onClick={() => onSelectChannel('all')}
                    >
                      <Text size="sm" weight={selectedChannelId === 'all' ? 'semibold' : undefined}>
                        All Channels ({channels.length})
                      </Text>
                      {selectedChannelId === 'all' && (
                        <Check size={16} strokeWidth={2.2} className="bys-text-accent" />
                      )}
                    </button>
                    {channels.map((ch) => {
                      const isSelected = selectedChannelId === ch.id;
                      const dotVariant =
                        ch.session_status === 'expired'
                          ? 'warning'
                          : ch.session_status === 'active' || ch.api_enabled
                            ? 'success'
                            : 'neutral';
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          className={`bys-sheet-list-item ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => onSelectChannel(ch.id)}
                        >
                          <HStack gap={2} vAlign="center" style={{ minWidth: 0, flex: 1 }}>
                            <StatusDot variant={dotVariant} label={ch.session_status} />
                            <Text size="sm" weight={isSelected ? 'semibold' : undefined} maxLines={1}>
                              {ch.name}
                            </Text>
                            <Text type="supporting" color="secondary" size="xsm">
                              {platformMeta(ch.platform).short}
                            </Text>
                          </HStack>
                          {isSelected && (
                            <Check size={16} strokeWidth={2.2} className="bys-text-accent" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </VStack>

                <VStack gap={2}>
                  <Text size="xsm" weight="semibold" color="secondary">
                    Platform
                  </Text>
                  <SegmentedControl
                    label="Platform filter"
                    size="md"
                    layout="fill"
                    value={platform === 'instagram' ? 'all' : platform}
                    onChange={(val) => onChangePlatform(val as PlatformFilter)}
                  >
                    <SegmentedControlItem value="all" label="All" />
                    <SegmentedControlItem value="youtube" label="YT" />
                    <SegmentedControlItem value="tiktok" label="TikTok" />
                  </SegmentedControl>
                </VStack>

                {(platform === 'all' || platform === 'youtube') && (
                  <VStack gap={2}>
                    <Text size="xsm" weight="semibold" color="secondary">
                      Content Type
                    </Text>
                    <SegmentedControl
                      label="Content type filter"
                      size="md"
                      layout="fill"
                      value={contentType}
                      onChange={(val) => onChangeContentType(val as ContentFilter)}
                    >
                      <SegmentedControlItem value="all" label="All" />
                      <SegmentedControlItem value="short" label="Shorts" />
                      <SegmentedControlItem value="long_form" label="Long" />
                    </SegmentedControl>
                  </VStack>
                )}

                <VStack gap={2}>
                  <Text size="xsm" weight="semibold" color="secondary">
                    Date Range
                  </Text>
                  <SegmentedControl
                    label="Date range filter"
                    size="md"
                    layout="fill"
                    value={dateRange}
                    onChange={(val) => onChangeDateRange(val as DateRangeFilter)}
                  >
                    <SegmentedControlItem value="7d" label="7d" />
                    <SegmentedControlItem value="28d" label="28d" />
                    <SegmentedControlItem value="90d" label="90d" />
                    <SegmentedControlItem value="all" label="All" />
                  </SegmentedControl>
                </VStack>
              </VStack>
            </div>
          </div>
        </div>
      )}

      {/* More Bottom Sheet */}
      {moreSheet.shouldRender && (
        <div
          className="bys-sheet-backdrop"
          data-state={moreSheet.state}
          onClick={() => setOpenSheet(null)}
          role="presentation"
        >
          <div
            className="bys-bottom-sheet"
            data-state={moreSheet.state}
            role="dialog"
            aria-modal="true"
            aria-label="More navigation and appearance"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bys-sheet-handle-wrap">
              <div className="bys-sheet-handle" />
            </div>

            <div className="bys-sheet-header">
              <Text weight="semibold">
                More
              </Text>
              <Button
                size="sm"
                variant="ghost"
                label="Close"
                onClick={() => setOpenSheet(null)}
              />
            </div>

            <div className="bys-sheet-body">
              <VStack gap={4}>
                <div className="bys-sheet-nav-list">
                  <button
                    type="button"
                    className={`bys-sheet-list-item ${activeView === 'experiments' ? 'is-selected' : ''}`}
                    onClick={() => handleSelectMoreView('experiments')}
                  >
                    <HStack gap={3} vAlign="center">
                      <FlaskConical size={18} strokeWidth={1.75} />
                      <Text size="sm" weight={activeView === 'experiments' ? 'semibold' : 'medium'}>
                        Experiments
                      </Text>
                    </HStack>
                    <ChevronRight size={16} className="bys-text-secondary" />
                  </button>

                  <button
                    type="button"
                    className={`bys-sheet-list-item ${activeView === 'cross_platform' ? 'is-selected' : ''}`}
                    onClick={() => handleSelectMoreView('cross_platform')}
                  >
                    <HStack gap={3} vAlign="center">
                      <Layers size={18} strokeWidth={1.75} />
                      <Text size="sm" weight={activeView === 'cross_platform' ? 'semibold' : 'medium'}>
                        Cross-Platform
                      </Text>
                    </HStack>
                    <ChevronRight size={16} className="bys-text-secondary" />
                  </button>

                  <button
                    type="button"
                    className={`bys-sheet-list-item ${activeView === 'settings' ? 'is-selected' : ''}`}
                    onClick={() => handleSelectMoreView('settings')}
                  >
                    <HStack gap={3} vAlign="center">
                      <Settings size={18} strokeWidth={1.75} />
                      <Text size="sm" weight={activeView === 'settings' ? 'semibold' : 'medium'}>
                        Settings
                      </Text>
                      {hasExpiredSessions && (
                        <Badge variant="warning" label="Expired" />
                      )}
                    </HStack>
                    <ChevronRight size={16} className="bys-text-secondary" />
                  </button>
                </div>

                <VStack gap={2}>
                  <Text size="xsm" weight="semibold" color="secondary">
                    Appearance
                  </Text>
                  <SegmentedControl
                    label="Appearance"
                    size="md"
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
                      label="System"
                      icon={<Monitor size={14} strokeWidth={1.75} />}
                    />
                  </SegmentedControl>
                </VStack>

                <div className="bys-sheet-nav-list">
                  <button
                    type="button"
                    className="bys-sheet-list-item"
                    onClick={() => {
                      setOpenSheet(null);
                      window.location.reload();
                    }}
                  >
                    <HStack gap={3} vAlign="center">
                      <RotateCw size={18} strokeWidth={1.75} />
                      <Text size="sm" weight="medium">
                        Reload App
                      </Text>
                    </HStack>
                    <ChevronRight size={16} className="bys-text-secondary" />
                  </button>
                </div>
              </VStack>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
