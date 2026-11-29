import React, { useState } from 'react';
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
  Activity,
  BarChart3,
  CalendarClock,
  Film,
  FlaskConical,
  Layers,
  MessageSquare,
  Monitor,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import type { NavView } from '../../api/types';

interface AppShellProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  channelCount: number;
  hasExpiredSessions: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  banner?: React.ReactNode;
  topBar: React.ReactNode;
  children: React.ReactNode;
}

const PRIMARY_NAV: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={16} strokeWidth={1.75} /> },
  { id: 'videos', label: 'Videos & Shorts', icon: <Film size={16} strokeWidth={1.75} /> },
  { id: 'comments', label: 'Comments', icon: <MessageSquare size={16} strokeWidth={1.75} /> },
  { id: 'experiments', label: 'A/B Experiments', icon: <FlaskConical size={16} strokeWidth={1.75} /> },
  { id: 'queue', label: 'Queue Feed', icon: <CalendarClock size={16} strokeWidth={1.75} /> },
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
  banner,
  topBar,
  children,
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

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
          icon={<Activity size={18} strokeWidth={2} />}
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

  return (
    <AstryxAppShell
      height="fill"
      variant="surface"
      contentPadding={0}
      banner={banner}
      topNav={topBar}
      sideNav={sideNav}
    >
      <div className="bys-page">{children}</div>
    </AstryxAppShell>
  );
};
