import React from 'react';
import {
  Box,
  Divider,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Typography,
} from '@mui/material';
import {
  Activity,
  BarChart3,
  CalendarClock,
  Film,
  FlaskConical,
  MessageSquare,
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
  { id: 'settings', label: 'Settings', icon: <Settings size={16} strokeWidth={1.75} /> },
];

const SIDEBAR_WIDTH = 220;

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
  const sidebarContent = (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        backgroundColor: '#0D0D10',
        borderRight: '1px solid rgba(255, 255, 255, 0.08)',
      }}
    >
      {/* Brand header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.25,
          px: 2,
          height: 56,
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
        }}
      >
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
        <Box sx={{ minWidth: 0 }}>
          <Typography
            variant="subtitle2"
            noWrap
            sx={{ color: '#FAFAFA', fontWeight: 600, fontSize: '0.84rem', lineHeight: 1.2 }}
          >
            Better YT Studio
          </Typography>
          <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.68rem' }}>
            Self-hosted • Local Studio
          </Typography>
        </Box>
      </Box>

      {/* Primary navigation */}
      <List sx={{ px: 1, py: 1.5, flex: 1 }}>
        {NAV_ITEMS.map((item) => {
          const selected = activeView === item.id;
          return (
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
                px: 1.25,
                minHeight: 36,
                color: selected ? '#FAFAFA' : '#A1A1AA',
                backgroundColor: selected ? 'rgba(255, 255, 255, 0.07) !important' : 'transparent',
                '&:hover': {
                  backgroundColor: 'rgba(255, 255, 255, 0.045)',
                  color: '#FAFAFA',
                },
              }}
            >
              <ListItemIcon
                sx={{
                  minWidth: 28,
                  color: selected ? '#FAFAFA' : '#71717A',
                }}
              >
                {item.icon}
              </ListItemIcon>
              <ListItemText
                primary={item.label}
                primaryTypographyProps={{
                  fontSize: '0.8125rem',
                  fontWeight: selected ? 600 : 500,
                }}
              />
              {item.id === 'settings' && hasExpiredSessions && (
                <Box
                  sx={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    backgroundColor: '#F59E0B',
                  }}
                />
              )}
            </ListItemButton>
          );
        })}
      </List>

      <Divider sx={{ borderColor: 'rgba(255, 255, 255, 0.08)' }} />
      <Box sx={{ p: 2 }}>
        <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 0.5 }}>
          Workspace
        </Typography>
        <Typography variant="body2" className="tabular-nums" sx={{ color: '#A1A1AA', fontSize: '0.75rem' }}>
          {channelCount} {channelCount === 1 ? 'channel' : 'channels'} connected
        </Typography>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100dvh', backgroundColor: '#09090B', overflowX: 'hidden' }}>
      {/* Desktop sidebar */}
      <Box
        component="nav"
        aria-label="Primary navigation"
        sx={{
          width: SIDEBAR_WIDTH,
          flexShrink: 0,
          display: { xs: 'none', md: 'block' },
          position: 'sticky',
          top: 0,
          height: '100vh',
        }}
      >
        {sidebarContent}
      </Box>

      {/* Mobile drawer */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={onCloseMobile}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': { width: SIDEBAR_WIDTH, borderLeft: 'none' },
        }}
      >
        {sidebarContent}
      </Drawer>

      {/* Main area */}
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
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
