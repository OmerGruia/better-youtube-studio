import React, { useEffect, useMemo, useRef } from 'react';
import { CommandPalette as AstryxCommandPalette } from '@astryxdesign/core/CommandPalette';
import { createStaticSource, type SearchableItem } from '@astryxdesign/core/Typeahead';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import {
  BarChart3,
  CalendarClock,
  Film,
  FlaskConical,
  Layers,
  MessageSquare,
  RefreshCw,
  Settings,
  Tv,
} from 'lucide-react';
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

interface PaletteAux {
  group: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ReactNode;
}

type PaletteItem = SearchableItem<PaletteAux>;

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

  const { items, actions } = useMemo(() => {
    const list: PaletteItem[] = [];
    const map = new Map<string, () => void>();

    const add = (
      id: string,
      label: string,
      aux: PaletteAux,
      action: () => void,
    ) => {
      list.push({ id, label, auxiliaryData: aux });
      map.set(id, action);
    };

    // Views
    add(
      'view:overview',
      'Overview',
      { group: 'Views', subtitle: 'KPIs & Live Watchlist', icon: <BarChart3 size={15} strokeWidth={1.75} /> },
      () => handlersRef.current.onSelectView('overview'),
    );
    add(
      'view:videos',
      'Videos & Shorts',
      { group: 'Views', subtitle: 'Outliers & Sparklines', icon: <Film size={15} strokeWidth={1.75} /> },
      () => handlersRef.current.onSelectView('videos'),
    );
    add(
      'view:comments',
      'Comments',
      { group: 'Views', subtitle: 'View & Heart Comments', icon: <MessageSquare size={15} strokeWidth={1.75} /> },
      () => handlersRef.current.onSelectView('comments'),
    );
    add(
      'view:experiments',
      'A/B Experiments & Tags',
      { group: 'Views', subtitle: 'Dimension Comparison', icon: <FlaskConical size={15} strokeWidth={1.75} /> },
      () => handlersRef.current.onSelectView('experiments'),
    );
    add(
      'view:queue',
      'Queue Feed',
      { group: 'Views', subtitle: 'Read-only Schedule', icon: <CalendarClock size={15} strokeWidth={1.75} /> },
      () => handlersRef.current.onSelectView('queue'),
    );
    add(
      'view:cross_platform',
      'Cross-Platform',
      { group: 'Views', subtitle: 'YouTube vs TikTok', icon: <Layers size={15} strokeWidth={1.75} /> },
      () => handlersRef.current.onSelectView('cross_platform'),
    );
    add(
      'view:settings',
      'Settings & Sources',
      { group: 'Views', subtitle: 'Sync Tiers & Imports', icon: <Settings size={15} strokeWidth={1.75} /> },
      () => handlersRef.current.onSelectView('settings'),
    );

    // Channels
    add(
      'channel:all',
      'All Channels',
      {
        group: 'Channels',
        subtitle: `${channels.length} connected`,
        icon: <Layers size={15} strokeWidth={1.75} />,
      },
      () => handlersRef.current.onSelectChannel('all'),
    );
    for (const ch of channels) {
      add(
        `channel:${ch.id}`,
        ch.name,
        {
          group: 'Channels',
          subtitle: `${ch.video_count} videos`,
          keywords: ch.handle ?? undefined,
          icon: <Tv size={15} strokeWidth={1.75} />,
        },
        () => handlersRef.current.onSelectChannel(ch.id),
      );
    }

    // Videos
    for (const v of videos.slice(0, 25)) {
      add(
        `video:${v.video_id}`,
        v.title,
        {
          group: 'Videos & Shorts',
          subtitle: `${formatCompactNumber(v.views)} views`,
          keywords: `${v.video_id} ${v.channel_name}`,
          icon: <Film size={14} strokeWidth={1.75} />,
        },
        () => handlersRef.current.onSelectVideo(v.video_id),
      );
    }

    // Actions
    add(
      'action:sync',
      'Sync Now',
      {
        group: 'Actions',
        subtitle: 'Trigger manual sync',
        icon: <RefreshCw size={15} strokeWidth={1.75} />,
      },
      () => handlersRef.current.onSyncNow(),
    );

    return { items: list, actions: map };
  }, [channels, videos]);

  const searchSource = useMemo(
    () =>
      createStaticSource<PaletteItem>(items, {
        keywords: (item) =>
          [
            item.auxiliaryData?.subtitle,
            item.auxiliaryData?.keywords,
            item.auxiliaryData?.group,
          ].filter((s): s is string => Boolean(s)),
      }),
    [items],
  );

  return (
    <AstryxCommandPalette<PaletteItem>
      isOpen={open}
      onOpenChange={onOpenChange}
      searchSource={searchSource}
      value=""
      onValueChange={(id) => {
        actions.get(id)?.();
      }}
      label="Better YouTube Studio Command Palette"
      emptySearchText="No matching channels, videos, or commands."
      renderItem={(item) => (
        <HStack
          gap={2}
          vAlign="center"
          hAlign="between"
          width="100%"
        >
          <HStack gap={2} vAlign="center" style={{ minWidth: 0, flex: 1 }}>
            <span style={{ color: 'var(--color-icon-secondary)', display: 'inline-flex', flexShrink: 0 }}>
              {item.auxiliaryData?.icon}
            </span>
            <Text size="sm" maxLines={1}>
              {item.label}
            </Text>
          </HStack>
          {item.auxiliaryData?.subtitle && (
            <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers style={{ flexShrink: 0 }}>
              {item.auxiliaryData.subtitle}
            </Text>
          )}
        </HStack>
      )}
    />
  );
};
