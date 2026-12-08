import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  CalendarClock,
  Film,
  FlaskConical,
  Layers,
  MessageSquare,
  RefreshCw,
  Search,
  Settings,
  Tv,
} from 'lucide-react';
import type { Channel, NavView, VideoRow } from '../../api/types';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { Text } from '../../ui';
import { formatCompactNumber } from '../../utils/format';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: Channel[];
  connectedPlatforms: Set<string>;
  videos: VideoRow[];
  onSelectView: (view: NavView) => void;
  onSelectChannel: (channelId: string) => void;
  onSelectVideo: (videoId: string) => void;
  onSyncNow: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  group: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onOpenChange,
  channels,
  connectedPlatforms,
  videos,
  onSelectView,
  onSelectChannel,
  onSelectVideo,
  onSyncNow,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const handlersRef = useRef({
    onSelectView,
    onSelectChannel,
    onSelectVideo,
    onSyncNow,
  });
  handlersRef.current = {
    onSelectView,
    onSelectChannel,
    onSelectVideo,
    onSyncNow,
  };

  useBodyScrollLock(open);

  useEffect(() => {
    setQuery('');
    setActiveIndex(0);
    if (!open) return;
    const raf = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [
      {
        id: 'view:overview',
        label: 'Overview',
        group: 'Views',
        icon: <BarChart3 size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('overview'),
      },
      {
        id: 'view:videos',
        label: 'Videos',
        group: 'Views',
        icon: <Film size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('videos'),
      },
      {
        id: 'view:comments',
        label: 'Comments',
        group: 'Views',
        icon: <MessageSquare size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('comments'),
      },
      {
        id: 'view:experiments',
        label: 'Experiments',
        group: 'Views',
        icon: <FlaskConical size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('experiments'),
      },
      {
        id: 'view:queue',
        label: 'Queue',
        group: 'Views',
        icon: <CalendarClock size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('queue'),
      },
    ];

    if (connectedPlatforms.size >= 2) {
      list.push({
        id: 'view:cross_platform',
        label: 'Cross-Platform',
        group: 'Views',
        icon: <Layers size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('cross_platform'),
      });
    }

    list.push({
      id: 'view:settings',
      label: 'Settings',
      group: 'Views',
      icon: <Settings size={15} strokeWidth={1.75} />,
      action: () => handlersRef.current.onSelectView('settings'),
    });

    list.push({
      id: 'channel:all',
      label: 'All Channels',
      group: 'Channels',
      subtitle: `${channels.length} connected`,
      icon: <Layers size={15} strokeWidth={1.75} />,
      action: () => handlersRef.current.onSelectChannel('all'),
    });

    for (const ch of channels) {
      list.push({
        id: `channel:${ch.id}`,
        label: ch.name,
        group: 'Channels',
        subtitle: `${ch.video_count} videos`,
        keywords: ch.handle ?? undefined,
        icon: <Tv size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectChannel(ch.id),
      });
    }

    for (const v of videos.slice(0, 25)) {
      list.push({
        id: `video:${v.video_id}`,
        label: v.title,
        group: 'Videos',
        subtitle: `${formatCompactNumber(v.views)} views`,
        keywords: `${v.video_id} ${v.channel_name}`,
        icon: <Film size={14} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectVideo(v.video_id),
      });
    }

    list.push({
      id: 'action:sync',
      label: 'Sync Now',
      group: 'Actions',
      icon: <RefreshCw size={15} strokeWidth={1.75} />,
      action: () => handlersRef.current.onSyncNow(),
    });

    return list;
  }, [channels, connectedPlatforms, videos]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const hay = `${item.label} ${item.subtitle ?? ''} ${item.keywords ?? ''} ${item.group}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const grouped = useMemo(() => {
    const groups: Array<{ group: string; entries: Array<{ item: PaletteItem; flatIdx: number }> }> = [];
    const byName = new Map<string, Array<{ item: PaletteItem; flatIdx: number }>>();
    filtered.forEach((item, flatIdx) => {
      let arr = byName.get(item.group);
      if (!arr) {
        arr = [];
        byName.set(item.group, arr);
        groups.push({ group: item.group, entries: arr });
      }
      arr.push({ item, flatIdx });
    });
    return groups;
  }, [filtered]);

  const executeItem = useCallback(
    (item: PaletteItem | undefined) => {
      if (!item) return;
      item.action();
      onOpenChange(false);
    },
    [onOpenChange],
  );

  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const backdropDownRef = useRef(false);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    if (document.activeElement instanceof HTMLElement) {
      restoreFocusRef.current = document.activeElement;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const el = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (el && el.isConnected) {
        requestAnimationFrame(() => el.focus());
      }
    };
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(`[data-cmd-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  if (!open || typeof document === 'undefined') return null;

  const safeIdx = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : -1;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(filtered[safeIdx]);
    }
  };

  return createPortal(
    <div
      className="st-cmd-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        backdropDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropDownRef.current && e.target === e.currentTarget) {
          onOpenChange(false);
        }
        backdropDownRef.current = false;
      }}
    >
      <div
        className="st-cmd-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Better YouTube Studio Command Palette"
      >
        <div className="st-cmd-input-row">
          <Search size={15} className="st-cmd-input-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            className="st-cmd-input"
            placeholder="Jump to view, channel, video, or action…"
            aria-label="Command search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <span className="st-cmd-kbd">ESC</span>
        </div>

        <div ref={listRef} className="st-cmd-list" role="listbox" aria-label="Commands">
          {filtered.length === 0 ? (
            <div className="st-cmd-empty">No results</div>
          ) : (
            grouped.map((g) => (
              <div key={g.group}>
                <div className="st-cmd-group-label">{g.group}</div>
                {g.entries.map(({ item, flatIdx }) => {
                  const isActive = flatIdx === safeIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      data-cmd-idx={flatIdx}
                      className={`st-cmd-item ${isActive ? 'is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(flatIdx)}
                      onClick={() => executeItem(item)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                          <span style={{ color: 'var(--color-icon-secondary)', display: 'inline-flex', flexShrink: 0 }}>
                            {item.icon}
                          </span>
                          <Text size="sm" maxLines={1}>
                            {item.label}
                          </Text>
                        </div>
                        {item.subtitle && (
                          <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers style={{ flexShrink: 0 }}>
                            {item.subtitle}
                          </Text>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
};
