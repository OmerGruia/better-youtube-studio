import React from 'react';
import {
  Box,
  Button,
  Chip,
  MenuItem,
  Select,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  AlertTriangle,
  Command,
  Menu,
  RefreshCw,
} from 'lucide-react';
import type { Channel, ContentFilter, DateRangeFilter, SyncStatus } from '../../api/types';
import { formatRelativeTime } from '../../utils/format';

interface TopBarProps {
  channels: Channel[];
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
  onOpenMobileMenu: () => void;
  onNavigateSettings: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  channels,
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
  onOpenMobileMenu,
  onNavigateSettings,
}) => {
  const syncing = isSyncing || Boolean(syncStatus?.is_syncing);
  const expired = Boolean(syncStatus?.has_expired_sessions);

  return (
    <Box
      component="header"
      sx={{
        position: 'sticky',
        top: 0,
        zIndex: 1100,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: { xs: 1, sm: 1.5 },
        px: { xs: 1.5, sm: 2.5, md: 3 },
        pt: 'max(10px, env(safe-area-inset-top))',
        pb: 1.25,
        minHeight: 56,
        backgroundColor: 'rgba(9, 9, 11, 0.9)',
        backdropFilter: 'blur(12px)',
        borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
      }}
    >
      {/* Left group: mobile menu + channel switcher + cmdk trigger */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'nowrap', width: { xs: '100%', md: 'auto' } }}>
        <Button
          variant="outlined"
          size="small"
          aria-label="Open navigation menu"
          onClick={onOpenMobileMenu}
          sx={{ display: { xs: 'inline-flex', md: 'none' }, minWidth: 38, minHeight: 36, px: 1 }}
        >
          <Menu size={16} strokeWidth={1.75} aria-hidden="true" />
        </Button>

        <Select
          size="small"
          aria-label="Channel filter"
          value={selectedChannelId}
          onChange={(e) => onSelectChannel(e.target.value)}
          sx={{
            minWidth: { xs: 0, sm: 175 },
            flex: { xs: 1, md: 'none' },
            height: { xs: 36, md: 32 },
            backgroundColor: '#111114',
            fontSize: '0.8125rem',
            fontWeight: 500,
            '& .MuiSelect-select': { py: 0.5, px: 1.25 },
          }}
        >
          <MenuItem value="all">
            All Channels ({channels.length})
          </MenuItem>
          {channels.map((ch) => (
            <MenuItem key={ch.id} value={ch.id}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
                <Box
                  sx={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    flexShrink: 0,
                    backgroundColor:
                      ch.session_status === 'expired'
                        ? '#F59E0B'
                        : ch.session_status === 'active' || ch.api_enabled
                          ? '#22C55E'
                          : '#71717A',
                  }}
                />
                <Typography variant="body2" noWrap sx={{ maxWidth: 160 }}>
                  {ch.name}
                </Typography>
              </Box>
            </MenuItem>
          ))}
        </Select>

        <Button
          variant="outlined"
          size="small"
          onClick={onOpenCommandPalette}
          aria-label="Open command palette"
          sx={{
            height: { xs: 36, md: 32 },
            minWidth: { xs: 38, sm: 'auto' },
            px: { xs: 1, sm: 1.25 },
            gap: 1,
            color: '#A1A1AA',
            borderColor: 'rgba(255,255,255,0.09)',
            backgroundColor: '#0D0D10',
            display: 'inline-flex',
          }}
        >
          <Command size={14} strokeWidth={1.75} aria-hidden="true" />
          <Typography
            component="span"
            sx={{ fontSize: '0.75rem', color: '#71717A', display: { xs: 'none', sm: 'inline' } }}
          >
            Jump to…
          </Typography>
          <Box
            component="kbd"
            sx={{
              ml: 0.5,
              px: 0.6,
              py: 0.1,
              borderRadius: '4px',
              border: '1px solid rgba(255,255,255,0.12)',
              fontSize: '0.6875rem',
              fontFamily: 'JetBrains Mono, monospace',
              color: '#A1A1AA',
              display: { xs: 'none', sm: 'inline' },
            }}
          >
            ⌘K
          </Box>
        </Button>
      </Box>

      {/* Center/Right group: Content filter + Date range + Sync status + Sync Now */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="Content type filter"
          value={contentType}
          onChange={(_, val) => {
            if (val) onChangeContentType(val as ContentFilter);
          }}
        >
          <ToggleButton value="all">All</ToggleButton>
          <ToggleButton value="short">Shorts</ToggleButton>
          <ToggleButton value="long_form">Long-form</ToggleButton>
        </ToggleButtonGroup>

        <ToggleButtonGroup
          exclusive
          size="small"
          aria-label="Date range filter"
          value={dateRange}
          onChange={(_, val) => {
            if (val) onChangeDateRange(val as DateRangeFilter);
          }}
        >
          <ToggleButton value="7d">7d</ToggleButton>
          <ToggleButton value="28d">28d</ToggleButton>
          <ToggleButton value="90d">90d</ToggleButton>
          <ToggleButton value="all">All</ToggleButton>
        </ToggleButtonGroup>

        {expired && (
          <Tooltip
            title={`Studio session expired for: ${syncStatus?.expired_channels.join(', ')}. Click to refresh session.`}
          >
            <Chip
              icon={<AlertTriangle size={13} strokeWidth={2} color="#F59E0B" />}
              label="Session Expired"
              size="small"
              onClick={onNavigateSettings}
              sx={{
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                color: '#FBBF24',
                cursor: 'pointer',
              }}
            />
          </Tooltip>
        )}

        <Tooltip
          title={
            syncStatus?.last_synced_at
              ? `Last synced ${new Date(syncStatus.last_synced_at).toLocaleString()} • Live pulse: ${syncStatus.active_tier_intervals.live_pulse_mode === 'youtube_api' ? 'API' : 'Studio'} (${syncStatus.active_tier_intervals.live_pulse_interval_sec ?? 150}s)`
              : 'No sync recorded yet'
          }
        >
          <Box
            sx={{
              display: { xs: 'none', lg: 'flex' },
              alignItems: 'center',
              gap: 0.75,
              px: 1.25,
              py: 0.5,
              borderRadius: 1.5,
              border: '1px solid rgba(255,255,255,0.07)',
              backgroundColor: '#0D0D10',
            }}
          >
            <Box
              sx={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                backgroundColor: syncing ? '#38BDF8' : expired ? '#F59E0B' : '#22C55E',
              }}
            />
            <Typography
              variant="caption"
              className="tabular-nums"
              sx={{ color: '#A1A1AA', fontSize: '0.72rem' }}
            >
              {syncing ? 'Syncing…' : formatRelativeTime(syncStatus?.last_synced_at)}
            </Typography>
          </Box>
        </Tooltip>

        <Button
          variant="contained"
          size="small"
          disabled={syncing || channels.length === 0}
          onClick={onSyncNow}
          startIcon={
            <RefreshCw
              size={13}
              strokeWidth={2}
              style={{
                animation: syncing ? 'spin 1s linear infinite' : undefined,
              }}
              aria-hidden="true"
            />
          }
          sx={{ height: 32, px: 1.5 }}
        >
          {syncing ? 'Syncing' : 'Sync Now'}
        </Button>
      </Box>
    </Box>
  );
};
