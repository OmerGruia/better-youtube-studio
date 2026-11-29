import React, { useState } from 'react';
import {
  Box,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  Activity,
  BarChart3,
  CalendarClock,
  Film,
  FlaskConical,
  Layers,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from 'lucide-react';
import type { NavView } from '../../api/types';

interface AppShellProps {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  channelCount: number;
  hasExpiredSessions: boolean;
  topBar: React.ReactNode;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavView; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <BarChart3 size={16} strokeWidth={1.75} /> },
  { id: 'videos', label: 'Videos & Shorts', icon: <Film size={16} strokeWidth={1.75} /> },
  { id: 'comments', label: 'Comments', icon: <MessageSquare size={16} strokeWidth={1.75} /> },
  { id: 'experiments', label: 'A/B Experiments', icon: <FlaskConical size={16} strokeWidth={1.75} /> },
  { id: 'queue', label: 'Queue Feed', icon: <CalendarClock size={16} strokeWidth={1.75} /> },
  { id: 'cross_platform', label: 'Cross-Platform', icon: <Layers size={16} strokeWidth={1.75} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={16} strokeWidth={1.75} /> },
];

const SIDEBAR_EXPANDED = 220;
const SIDEBAR_COLLAPSED = 64;
const COLLAPSE_STORAGE_KEY = 'bys_sidebar_collapsed';

export const AppShell: React.FC<AppShellProps> = ({
  activeView,
  onSelectView,
  mobileOpen,
  onCloseMobile,
  channelCount,
  hasExpiredSessions,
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

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const desktopWidth = collapsed ? SIDEBAR_COLLAPSED : SIDEBAR_EXPANDED;

  const renderSidebarContent = (isCollapsed: boolean, showCollapseControl: boolean) => (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        backgroundColor: '#0D0D10',
        borderRight: '1px solid rgba(255, 255, 255, 0.08)',
        overflow: 'hidden',
      }}
    >
      {/* Brand header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: isCollapsed ? 'center' : 'space-between',
          gap: 1,
          px: isCollapsed ? 1 : 1.75,
          pt: 'env(safe-area-inset-top, 0px)',
          minHeight: 'calc(56px + env(safe-area-inset-top, 0px))',
          flexShrink: 0,
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
          <Box
            sx={{
              width: 26,
              height: 26,
              borderRadius: 1.5,
              background: 'linear-gradient(135deg, #5E6AD2 0%, #38BDF8 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FAFAFA',
              flexShrink: 0,
            }}
          >
            <Activity size={15} strokeWidth={2.2} aria-hidden="true" />
          </Box>
          {!isCollapsed && (
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="subtitle2"
                noWrap
                sx={{ color: '#FAFAFA', fontWeight: 600, fontSize: '0.84rem', lineHeight: 1.2 }}
              >
                Better YT Studio
              </Typography>
              <Typography variant="caption" noWrap sx={{ color: '#71717A', fontSize: '0.68rem', display: 'block' }}>
                Self-hosted • Local Studio
              </Typography>
            </Box>
          )}
        </Box>

        {showCollapseControl && !isCollapsed && (
          <Tooltip title="Collapse sidebar" placement="right" arrow>
            <IconButton
              size="small"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              sx={{ color: '#71717A', '&:hover': { color: '#FAFAFA', backgroundColor: 'rgba(255,255,255,0.06)' } }}
            >
              <PanelLeftClose size={15} strokeWidth={1.75} />
            </IconButton>
          </Tooltip>
        )}
      </Box>

      {/* Primary navigation */}
      <List sx={{ px: 1, py: 1.5, flex: 1, overflowY: 'auto' }}>
        {NAV_ITEMS.map((item) => {
          const selected = activeView === item.id;
          const btn = (
            <ListItemButton
              key={item.id}
              selected={selected}
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              sx={{
                borderRadius: 1.5,
                mb: 0.5,
                py: 0.85,
                px: isCollapsed ? 0 : 1.25,
                minHeight: 38,
                justifyContent: isCollapsed ? 'center' : 'flex-start',
                color: selected ? '#FAFAFA' : '#A1A1AA',
                backgroundColor: selected ? 'rgba(255, 255, 255, 0.07) !important' : 'transparent',
                '&:hover': {
                  backgroundColor: 'rgba(255, 255, 255, 0.045)',
                  color: '#FAFAFA',
                },
                position: 'relative',
              }}
            >
              <ListItemIcon
                sx={{
                  minWidth: isCollapsed ? 0 : 28,
                  justifyContent: 'center',
                  color: selected ? '#FAFAFA' : '#71717A',
                }}
              >
                {item.icon}
              </ListItemIcon>
              {!isCollapsed && (
                <ListItemText
                  primary={item.label}
                  primaryTypographyProps={{
                    fontSize: '0.8125rem',
                    fontWeight: selected ? 600 : 500,
                    noWrap: true,
                  }}
                />
              )}
              {item.id === 'settings' && hasExpiredSessions && (
                <Box
                  sx={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    backgroundColor: '#F59E0B',
                    ...(isCollapsed ? { position: 'absolute', top: 7, right: 9 } : {}),
                  }}
                />
              )}
            </ListItemButton>
          );

          return isCollapsed ? (
            <Tooltip key={item.id} title={item.label} placement="right" arrow>
              {btn}
            </Tooltip>
          ) : (
            btn
          );
        })}
      </List>

      <Divider sx={{ borderColor: 'rgba(255, 255, 255, 0.08)' }} />
      {isCollapsed ? (
        <Box sx={{ py: 1.25, display: 'flex', justifyContent: 'center' }}>
          {showCollapseControl && (
            <Tooltip title="Expand sidebar" placement="right" arrow>
              <IconButton
                size="small"
                onClick={toggleCollapsed}
                aria-label="Expand sidebar"
                sx={{ color: '#A1A1AA', '&:hover': { color: '#FAFAFA', backgroundColor: 'rgba(255,255,255,0.06)' } }}
              >
                <PanelLeftOpen size={16} strokeWidth={1.75} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      ) : (
        <Box sx={{ p: 2, pb: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}>
          <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 0.5 }}>
            Workspace
          </Typography>
          <Typography variant="body2" className="tabular-nums" sx={{ color: '#A1A1AA', fontSize: '0.75rem' }}>
            {channelCount} {channelCount === 1 ? 'channel' : 'channels'} connected
          </Typography>
        </Box>
      )}
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100dvh', backgroundColor: '#09090B', overflowX: 'clip' }}>
      {/* Fixed desktop sidebar — always stays pinned while scrolling */}
      <Box
        component="nav"
        aria-label="Primary navigation"
        sx={{
          width: desktopWidth,
          flexShrink: 0,
          display: { xs: 'none', md: 'block' },
          position: 'fixed',
          top: 0,
          left: 0,
          bottom: 0,
          zIndex: 1200,
          transition: 'width 150ms ease',
        }}
      >
        {renderSidebarContent(collapsed, true)}
      </Box>

      {/* Mobile drawer (always expanded) */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={onCloseMobile}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': { width: SIDEBAR_EXPANDED, borderLeft: 'none' },
        }}
      >
        {renderSidebarContent(false, false)}
      </Drawer>

      {/* Main area */}
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          ml: { xs: 0, md: `${desktopWidth}px` },
          display: 'flex',
          flexDirection: 'column',
          transition: 'margin-left 150ms ease',
        }}
      >
        {topBar}
        <Box
          component="main"
          sx={{
            flex: 1,
            px: { xs: 1.5, sm: 2.5, md: 3 },
            pt: { xs: 2, md: 3 },
            pb: 'max(28px, env(safe-area-inset-bottom))',
            maxWidth: 1600,
            width: '100%',
            mx: 'auto',
          }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
};
