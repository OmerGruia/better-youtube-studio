import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import type { Channel, NavView, VideoRow } from '../../api/types';
import { formatCompactNumber } from '../../utils/format';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: Channel[];
  videos: VideoRow[];
  onSelectView: (view: NavView) => void;
  onSelectChannel: (channelId: string) => void;
  onSelectVideo: (videoId: string) => void;
  onSyncNow: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  group: 'Views' | 'Channels' | 'Videos' | 'Actions';
  subtitle?: string;
  keywords?: string;
  icon: React.ReactNode;
  action: () => void;
}

const GROUP_ORDER: PaletteItem['group'][] = ['Views', 'Channels', 'Videos', 'Actions'];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onOpenChange,
  channels,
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

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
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
        id: 'view:queue',
        label: 'Queue',
        group: 'Views',
        icon: <CalendarClock size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('queue'),
      },
      {
        id: 'view:cross_platform',
        label: 'Cross-Platform',
        group: 'Views',
        icon: <Layers size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('cross_platform'),
      },
      {
        id: 'view:experiments',
        label: 'Experiments',
        group: 'Views',
        icon: <FlaskConical size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('experiments'),
      },
      {
        id: 'view:settings',
        label: 'Settings',
        group: 'Views',
        icon: <Settings size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectView('settings'),
      },
      {
        id: 'channel:all',
        label: 'All Channels',
        group: 'Channels',
        subtitle: `${channels.length} connected`,
        icon: <Layers size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectChannel('all'),
      },
      ...channels.map((ch) => ({
        id: `channel:${ch.id}`,
        label: ch.name,
        group: 'Channels' as const,
        subtitle: `${ch.video_count} videos`,
        keywords: ch.handle ?? undefined,
        icon: <Tv size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectChannel(ch.id),
      })),
      ...videos.slice(0, 25).map((v) => ({
        id: `video:${v.video_id}`,
        label: v.title,
        group: 'Videos' as const,
        subtitle: `${formatCompactNumber(v.views)} views`,
        keywords: `${v.video_id} ${v.channel_name}`,
        icon: <Film size={14} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSelectVideo(v.video_id),
      })),
      {
        id: 'action:sync',
        label: 'Sync Now',
        group: 'Actions',
        icon: <RefreshCw size={15} strokeWidth={1.75} />,
        action: () => handlersRef.current.onSyncNow(),
      },
    ];
    return list;
  }, [channels, videos]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const haystack = [item.label, item.subtitle, item.keywords, item.group]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query]);

  const groupedSections = useMemo(() => {
    const map = new Map<PaletteItem['group'], PaletteItem[]>();
    for (const group of GROUP_ORDER) {
      map.set(group, []);
    }
    for (const item of filteredItems) {
      map.get(item.group)?.push(item);
    }
    return GROUP_ORDER.map((group) => ({
      group,
      items: map.get(group) ?? [],
    })).filter((s) => s.items.length > 0);
  }, [filteredItems]);

  const flatOrdered = useMemo(
    () => groupedSections.flatMap((s) => s.items),
    [groupedSections],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (activeIndex >= flatOrdered.length && flatOrdered.length > 0) {
      setActiveIndex(flatOrdered.length - 1);
    }
  }, [activeIndex, flatOrdered.length]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-palette-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const executeItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    item.action();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (flatOrdered.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % flatOrdered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (flatOrdered.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + flatOrdered.length) % flatOrdered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(flatOrdered[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onOpenChange(false);
    }
  };

  let runningIndex = 0;

  return (
    <GlassDialog open={open} onOpenChange={onOpenChange}>
      <GlassDialogContent
        className="w-[min(36rem,calc(100%-2rem))]! gap-0! p-0!"
        onKeyDown={handleKeyDown}
      >
        <GlassDialogTitle className="sr-only">
          Better YouTube Studio Command Palette
        </GlassDialogTitle>

        <div className="flex items-center gap-3 border-b border-black/[0.08] px-4 py-3 dark:border-white/[0.1]">
          <Search
            size={16}
            strokeWidth={1.85}
            aria-hidden="true"
            className="shrink-0 opacity-55"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a view, channel, video, or action…"
            aria-label="Search commands"
            className="w-full bg-transparent text-[14px] font-medium outline-none placeholder:opacity-50"
          />
          <kbd className="hidden shrink-0 rounded-md border border-black/[0.1] bg-black/[0.05] px-1.5 py-0.5 text-[11px] font-medium opacity-70 sm:inline-block dark:border-white/[0.14] dark:bg-white/[0.08]">
            Esc
          </kbd>
        </div>

        <div
          ref={listRef}
          role="listbox"
          aria-label="Command results"
          className="max-h-[min(60dvh,400px)] min-h-0 overflow-y-auto p-2"
        >
          {flatOrdered.length === 0 ? (
            <div className="py-10 text-center text-[13px] opacity-60">
              No results
            </div>
          ) : (
            groupedSections.map((section) => (
              <div key={section.group} className="mb-2 last:mb-0">
                <div className="px-2.5 py-1 text-[11px] font-semibold tracking-wide uppercase opacity-50">
                  {section.group}
                </div>
                <div className="flex flex-col gap-0.5">
                  {section.items.map((item) => {
                    const idx = runningIndex++;
                    const isActive = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        data-palette-index={idx}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => executeItem(item)}
                        className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-[13.5px] transition-colors outline-none ${
                          isActive
                            ? 'bg-[#007AFF]/15 text-[#007AFF] dark:bg-[#0A84FF]/22 dark:text-[#64B5FF]'
                            : 'hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
                        }`}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2.5">
                          <span className="inline-flex shrink-0 opacity-75">
                            {item.icon}
                          </span>
                          <span className="truncate font-medium">
                            {item.label}
                          </span>
                        </span>
                        {item.subtitle && (
                          <span className="shrink-0 text-[12px] tabular-nums opacity-60">
                            {item.subtitle}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
};
