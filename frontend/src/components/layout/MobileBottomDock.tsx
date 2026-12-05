import React, { useEffect, useState } from 'react';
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
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { StatusBadge } from '@/components/ui';
import type {
  Channel,
  ContentFilter,
  DateRangeFilter,
  NavView,
  PlatformFilter,
  SyncStatus,
} from '../../api/types';
import { useAnimatedOpen } from '../../hooks/useAnimatedOpen';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import type { ThemeMode } from '../../theme';
import { scrollToTop } from '../../utils/scroll';
import { platformMeta } from '../common/PlatformBadge';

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
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={19} strokeWidth={1.8} /> },
  { id: 'videos', label: 'Videos', icon: <Film size={19} strokeWidth={1.8} /> },
  { id: 'comments', label: 'Comments', icon: <MessageSquare size={19} strokeWidth={1.8} /> },
  { id: 'queue', label: 'Queue', icon: <CalendarClock size={19} strokeWidth={1.8} /> },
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
      parts.push(contentType === 'short' ? 'Shorts' : 'Videos');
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
      <div
        role="region"
        aria-label="Mobile navigation and controls"
        className="bys-mobile-dock pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col items-center gap-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {/* Floating Control Strip */}
        <div className="pointer-events-auto flex w-full max-w-md items-center gap-2">
          <button
            type="button"
            onClick={() => setOpenSheet(openSheet === 'filters' ? null : 'filters')}
            aria-expanded={openSheet === 'filters'}
            aria-label={`Filters: ${filterSummary}`}
            className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-elevated)] px-3.5 text-[12.5px] font-medium text-[var(--lg-text-primary)] shadow-md backdrop-blur-2xl active:scale-[0.98]"
          >
            <SlidersHorizontal size={14} strokeWidth={2} className="shrink-0 opacity-70" />
            <span className="truncate">{filterSummary}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOpenSheet(null);
              onOpenCommandPalette();
            }}
            aria-label="Search"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-elevated)] text-[var(--lg-text-primary)] shadow-md backdrop-blur-2xl active:scale-[0.96]"
          >
            <Search size={16} strokeWidth={1.85} />
          </button>

          <button
            type="button"
            onClick={onSyncNow}
            disabled={channels.length === 0 || syncing}
            aria-label={syncing ? 'Syncing…' : 'Sync now'}
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-neutral-900 text-white shadow-md active:scale-[0.96] disabled:opacity-40 dark:bg-neutral-200 dark:text-neutral-950"
          >
            <RefreshCw
              size={16}
              strokeWidth={1.95}
              className={syncing ? 'bys-spin' : undefined}
            />
          </button>
        </div>

        {/* Floating iOS 26 Glass Bottom Tab Bar */}
        <nav
          aria-label="Primary"
          className="pointer-events-auto grid w-full max-w-md grid-cols-5 items-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-elevated)] p-1 shadow-[0_12px_36px_rgba(0,0,0,0.18)] backdrop-blur-2xl"
        >
          {TAB_ITEMS.map((tab) => {
            const isSelected = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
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
                className={`flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full py-1.5 transition-colors ${
                  isSelected
                    ? 'bg-black/[0.08] text-neutral-950 dark:bg-white/[0.16] dark:text-white'
                    : 'text-[var(--lg-text-secondary)]'
                }`}
              >
                <span
                  className={nudgedTab === tab.id ? 'bys-tab-nudge' : undefined}
                  onAnimationEnd={() => setNudgedTab((prev) => (prev === tab.id ? null : prev))}
                >
                  {tab.icon}
                </span>
                <span className="text-[10px] font-semibold tracking-[-0.01em]">
                  {tab.label}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            aria-expanded={openSheet === 'more'}
            onClick={() => setOpenSheet(openSheet === 'more' ? null : 'more')}
            className={`relative flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full py-1.5 transition-colors ${
              isMoreActive || openSheet === 'more'
                ? 'bg-black/[0.07] text-[#007AFF] dark:bg-white/[0.12] dark:text-[#0A84FF]'
                : 'text-[var(--lg-text-secondary)]'
            }`}
          >
            <span className="relative">
              <MoreHorizontal size={19} strokeWidth={1.8} />
              {hasExpiredSessions && (
                <span
                  aria-label="Session expired"
                  className="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-[var(--lg-surface-elevated)]"
                />
              )}
            </span>
            <span className="text-[10px] font-semibold tracking-[-0.01em]">More</span>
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
            className="bys-bottom-sheet border-t! border-[var(--lg-border)]! bg-[var(--lg-surface-elevated)]! text-[var(--lg-text-primary)]! backdrop-blur-2xl"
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
              <span className="text-[15px] font-semibold">Filters</span>
              <GlassButton
                size="sm"
                material="tinted"
                className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
                onClick={() => setOpenSheet(null)}
              >
                Done
              </GlassButton>
            </div>

            <div className="bys-sheet-body">
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-[var(--lg-text-secondary)]">
                    Channel
                  </span>
                  <div className="bys-sheet-channel-list">
                    <button
                      type="button"
                      className={`bys-sheet-list-item ${selectedChannelId === 'all' ? 'is-selected' : ''}`}
                      onClick={() => onSelectChannel('all')}
                    >
                      <span
                        className={`text-[13.5px] ${selectedChannelId === 'all' ? 'font-semibold' : ''}`}
                      >
                        All Channels ({channels.length})
                      </span>
                      {selectedChannelId === 'all' && (
                        <Check size={16} strokeWidth={2.2} className="text-neutral-900 dark:text-white" />
                      )}
                    </button>
                    {channels.map((ch) => {
                      const isSelected = selectedChannelId === ch.id;
                      const dotColor =
                        ch.session_status === 'expired'
                          ? 'bg-amber-500'
                          : ch.session_status === 'active' || ch.api_enabled
                            ? 'bg-emerald-500'
                            : 'bg-neutral-400';
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          className={`bys-sheet-list-item ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => onSelectChannel(ch.id)}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
                            <span className={`truncate text-[13.5px] ${isSelected ? 'font-semibold' : ''}`}>
                              {ch.name}
                            </span>
                            <span className="text-[11.5px] text-[var(--lg-text-secondary)]">
                              {platformMeta(ch.platform).short}
                            </span>
                          </span>
                          {isSelected && (
                            <Check size={16} strokeWidth={2.2} className="text-neutral-900 dark:text-white" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-[var(--lg-text-secondary)]">
                    Platform
                  </span>
                  <GlassTabs
                    aria-label="Platform filter"
                    size="sm"
                    value={platform}
                    onValueChange={onChangePlatform}
                    options={[
                      { value: 'all', label: 'All' },
                      { value: 'youtube', label: 'YouTube' },
                      { value: 'tiktok', label: 'TikTok' },
                      { value: 'instagram', label: 'IG' },
                    ]}
                    className="w-full justify-between"
                  />
                </div>

                {(platform === 'all' || platform === 'youtube') && (
                  <div className="flex flex-col gap-2">
                    <span className="text-[12px] font-semibold text-[var(--lg-text-secondary)]">
                      Content Type
                    </span>
                    <GlassTabs
                      aria-label="Content type filter"
                      size="sm"
                      value={contentType}
                      onValueChange={onChangeContentType}
                      options={[
                        { value: 'all', label: 'All' },
                        { value: 'long_form', label: 'Videos' },
                        { value: 'short', label: 'Shorts' },
                      ]}
                      className="w-full justify-between"
                    />
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-[var(--lg-text-secondary)]">
                    Date Range
                  </span>
                  <GlassTabs
                    aria-label="Date range filter"
                    size="sm"
                    value={dateRange}
                    onValueChange={onChangeDateRange}
                    options={[
                      { value: '7d', label: '7d' },
                      { value: '28d', label: '28d' },
                      { value: '90d', label: '90d' },
                      { value: 'all', label: 'All' },
                    ]}
                    className="w-full justify-between"
                  />
                </div>
              </div>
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
            className="bys-bottom-sheet border-t! border-[var(--lg-border)]! bg-[var(--lg-surface-elevated)]! text-[var(--lg-text-primary)]! backdrop-blur-2xl"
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
              <span className="text-[15px] font-semibold">More</span>
              <GlassButton size="sm" onClick={() => setOpenSheet(null)}>
                Close
              </GlassButton>
            </div>

            <div className="bys-sheet-body">
              <div className="flex flex-col gap-4">
                <div className="bys-sheet-nav-list">
                  <button
                    type="button"
                    className={`bys-sheet-list-item ${activeView === 'experiments' ? 'is-selected' : ''}`}
                    onClick={() => handleSelectMoreView('experiments')}
                  >
                    <span className="flex items-center gap-3">
                      <FlaskConical size={18} strokeWidth={1.75} />
                      <span className={`text-[14px] ${activeView === 'experiments' ? 'font-semibold' : 'font-medium'}`}>
                        Experiments
                      </span>
                    </span>
                    <ChevronRight size={16} className="opacity-55" />
                  </button>

                  <button
                    type="button"
                    className={`bys-sheet-list-item ${activeView === 'cross_platform' ? 'is-selected' : ''}`}
                    onClick={() => handleSelectMoreView('cross_platform')}
                  >
                    <span className="flex items-center gap-3">
                      <Layers size={18} strokeWidth={1.75} />
                      <span className={`text-[14px] ${activeView === 'cross_platform' ? 'font-semibold' : 'font-medium'}`}>
                        Cross-Platform
                      </span>
                    </span>
                    <ChevronRight size={16} className="opacity-55" />
                  </button>

                  <button
                    type="button"
                    className={`bys-sheet-list-item ${activeView === 'settings' ? 'is-selected' : ''}`}
                    onClick={() => handleSelectMoreView('settings')}
                  >
                    <span className="flex items-center gap-3">
                      <Settings size={18} strokeWidth={1.75} />
                      <span className={`text-[14px] ${activeView === 'settings' ? 'font-semibold' : 'font-medium'}`}>
                        Settings
                      </span>
                      {hasExpiredSessions && (
                        <StatusBadge tone="warning">Expired</StatusBadge>
                      )}
                    </span>
                    <ChevronRight size={16} className="opacity-55" />
                  </button>
                </div>

                <div className="flex flex-col gap-2">
                  <span className="text-[12px] font-semibold text-[var(--lg-text-secondary)]">
                    Appearance
                  </span>
                  <GlassTabs
                    aria-label="Appearance"
                    size="sm"
                    value={themeMode}
                    onValueChange={onChangeThemeMode}
                    options={[
                      { value: 'light', label: 'Light', icon: <Sun size={14} strokeWidth={1.75} /> },
                      { value: 'dark', label: 'Dark', icon: <Moon size={14} strokeWidth={1.75} /> },
                      { value: 'system', label: 'System', icon: <Monitor size={14} strokeWidth={1.75} /> },
                    ]}
                    className="w-full justify-between"
                  />
                </div>

                <div className="bys-sheet-nav-list">
                  <button
                    type="button"
                    className="bys-sheet-list-item"
                    onClick={() => {
                      setOpenSheet(null);
                      window.location.reload();
                    }}
                  >
                    <span className="flex items-center gap-3">
                      <RotateCw size={18} strokeWidth={1.75} />
                      <span className="text-[14px] font-medium">Reload App</span>
                    </span>
                    <ChevronRight size={16} className="opacity-55" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
