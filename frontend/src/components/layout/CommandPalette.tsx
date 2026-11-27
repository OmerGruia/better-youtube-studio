import React, { useEffect } from 'react';
import { Command } from 'cmdk';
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
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === 'Escape' && open) {
        onOpenChange(false);
      }
    };
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [open, onOpenChange]);

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Better YouTube Studio Command Palette"
    >
      <Command.Input placeholder="Search channels, videos, views, or actions..." />
      <Command.List>
        <Command.Empty>No matching channels, videos, or commands.</Command.Empty>

        <Command.Group heading="Views">
          <Command.Item
            value="view overview dashboard kpis"
            onSelect={() => {
              onSelectView('overview');
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <BarChart3 size={14} strokeWidth={1.75} /> Overview
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>KPIs & Live Watchlist</span>
          </Command.Item>
          <Command.Item
            value="view videos shorts table data grid"
            onSelect={() => {
              onSelectView('videos');
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Film size={14} strokeWidth={1.75} /> Videos &amp; Shorts
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>Outliers &amp; Sparklines</span>
          </Command.Item>
          <Command.Item
            value="view comments heart replies inbox"
            onSelect={() => {
              onSelectView('comments');
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MessageSquare size={14} strokeWidth={1.75} /> Comments
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>View &amp; Heart Comments</span>
          </Command.Item>
          <Command.Item
            value="view ab experiments custom tags"
            onSelect={() => {
              onSelectView('experiments');
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FlaskConical size={14} strokeWidth={1.75} /> A/B Experiments &amp; Tags
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>Dimension Comparison</span>
          </Command.Item>
          <Command.Item
            value="view external queue feed schedule"
            onSelect={() => {
              onSelectView('queue');
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <CalendarClock size={14} strokeWidth={1.75} /> External Queue Feed
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>Read-only Schedule</span>
          </Command.Item>
          <Command.Item
            value="view settings channels csv api cookies"
            onSelect={() => {
              onSelectView('settings');
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Settings size={14} strokeWidth={1.75} /> Settings &amp; Sources
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>Sync Tiers &amp; Imports</span>
          </Command.Item>
        </Command.Group>

        <Command.Separator />

        <Command.Group heading="Channels">
          <Command.Item
            value="channel all channels unified"
            onSelect={() => {
              onSelectChannel('all');
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Layers size={14} strokeWidth={1.75} /> All Channels
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>{channels.length} connected</span>
          </Command.Item>
          {channels.map((ch) => (
            <Command.Item
              key={ch.id}
              value={`channel ${ch.name} ${ch.handle ?? ''}`}
              onSelect={() => {
                onSelectChannel(ch.id);
                onOpenChange(false);
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Tv size={14} strokeWidth={1.75} /> {ch.name}
              </span>
              <span style={{ fontSize: 11, color: '#71717A' }} className="tabular-nums">
                {ch.video_count} videos
              </span>
            </Command.Item>
          ))}
        </Command.Group>

        {videos.length > 0 && (
          <>
            <Command.Separator />
            <Command.Group heading="Videos & Shorts">
              {videos.slice(0, 25).map((v) => (
                <Command.Item
                  key={v.video_id}
                  value={`video ${v.title} ${v.video_id} ${v.channel_name}`}
                  onSelect={() => {
                    onSelectVideo(v.video_id);
                    onOpenChange(false);
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      maxWidth: 380,
                    }}
                  >
                    <Film size={13} strokeWidth={1.75} /> {v.title}
                  </span>
                  <span style={{ fontSize: 11, color: '#A1A1AA' }} className="tabular-nums">
                    {formatCompactNumber(v.views)} views
                  </span>
                </Command.Item>
              ))}
            </Command.Group>
          </>
        )}

        <Command.Separator />

        <Command.Group heading="Actions">
          <Command.Item
            value="action sync now refresh data"
            onSelect={() => {
              onSyncNow();
              onOpenChange(false);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <RefreshCw size={14} strokeWidth={1.75} /> Sync Now
            </span>
            <span style={{ fontSize: 11, color: '#71717A' }}>Trigger manual sync</span>
          </Command.Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
};
