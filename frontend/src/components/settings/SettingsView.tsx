import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid,
  IconButton,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { AppSettings, Channel, SyncStatus } from '../../api/types';
import { formatRelativeTime } from '../../utils/format';
import { ConnectOnboarding } from '../onboarding/ConnectOnboarding';
import { PlatformBadge } from '../common/PlatformBadge';

interface SettingsViewProps {
  channels: Channel[];
  settings?: AppSettings;
  syncStatus?: SyncStatus;
  onSyncChannel: (channelId: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  channels,
  settings,
  syncStatus,
  onSyncChannel,
}) => {
  const qc = useQueryClient();
  const [showAddSource, setShowAddSource] = useState(false);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [queueSource, setQueueSource] = useState('');
  const [apiInterval, setApiInterval] = useState(60);
  const [studioInterval, setStudioInterval] = useState(150);
  const [deepInterval, setDeepInterval] = useState(30);
  const [histInterval, setHistInterval] = useState(360);
  const [breakoutTh, setBreakoutTh] = useState(1.8);
  const [flatlinedTh, setFlatlinedTh] = useState(0.5);
  const [minRateViews, setMinRateViews] = useState(100);

  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!settings) return;
    setQueueSource(settings.queue_feed_source);
    setApiInterval(settings.live_pulse_api_interval_sec);
    setStudioInterval(settings.live_pulse_studio_interval_sec);
    setDeepInterval(settings.deep_studio_interval_min);
    setHistInterval(settings.historical_interval_min);
    setBreakoutTh(settings.outlier_breakout_threshold);
    setFlatlinedTh(settings.outlier_flatlined_threshold);
    setMinRateViews(settings.min_views_for_rate_metrics ?? 100);
  }, [settings]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveNotice(null);
    setSaving(true);
    try {
      await api.updateSettings({
        ...(apiKeyInput.trim() ? { youtube_api_key: apiKeyInput.trim() } : {}),
        queue_feed_source: queueSource.trim(),
        live_pulse_api_interval_sec: Number(apiInterval),
        live_pulse_studio_interval_sec: Number(studioInterval),
        deep_studio_interval_min: Number(deepInterval),
        historical_interval_min: Number(histInterval),
        outlier_breakout_threshold: Number(breakoutTh),
        outlier_flatlined_threshold: Number(flatlinedTh),
        min_views_for_rate_metrics: Math.max(0, Math.round(Number(minRateViews) || 0)),
      });
      setApiKeyInput('');
      setSaveNotice({ type: 'success', text: 'Settings saved and tiered scheduler updated.' });
      qc.invalidateQueries({ queryKey: ['settings'] });
      qc.invalidateQueries({ queryKey: ['sync-status'] });
      qc.invalidateQueries({ queryKey: ['queue-feed'] });
      qc.invalidateQueries({ queryKey: ['videos'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      qc.invalidateQueries({ queryKey: ['experiments'] });
      qc.invalidateQueries({ queryKey: ['cross-platform'] });
    } catch (err) {
      setSaveNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save settings',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteChannel = async (channelId: string) => {
    await api.deleteChannel(channelId);
    qc.invalidateQueries();
  };

  const handleToggleChannel = async (channelId: string, enabled: boolean) => {
    await api.setChannelEnabled(channelId, enabled);
    qc.invalidateQueries({ queryKey: ['channels'] });
    qc.invalidateQueries({ queryKey: ['sync-status'] });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {/* Connected Channels */}
      <Card>
        <CardContent sx={{ p: 2.5 }}>
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 1,
              mb: 2,
            }}
          >
            <Box>
              <Typography variant="h6">Connected Channels &amp; Data Sources</Typography>
              <Typography variant="caption" sx={{ color: '#71717A' }}>
                Manage Studio sessions, CSV imports, and YouTube Data API v3 links
              </Typography>
            </Box>
            <Button
              variant="contained"
              size="small"
              startIcon={<Plus size={14} />}
              onClick={() => setShowAddSource((s) => !s)}
            >
              {showAddSource ? 'Hide Connect Panel' : 'Add Channel / Import CSV'}
            </Button>
          </Box>

          {channels.length === 0 ? (
            <Typography variant="body2" sx={{ color: '#71717A' }}>
              No channels connected yet.
            </Typography>
          ) : (
            <Stack spacing={1.25}>
              {channels.map((ch) => (
                <Box
                  key={ch.id}
                  sx={{
                    p: 1.5,
                    borderRadius: 1.5,
                    backgroundColor: '#0D0D10',
                    border: `1px solid ${
                      ch.session_status === 'expired'
                        ? 'rgba(245, 158, 11, 0.35)'
                        : 'rgba(255,255,255,0.08)'
                    }`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 1.5,
                  }}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                      <PlatformBadge platform={ch.platform} compact />
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {ch.name}
                      </Typography>
                      {ch.source_types.map((st) => (
                        <Chip
                          key={st}
                          size="small"
                          label={st.replace('_', ' ')}
                          sx={{ height: 20, fontSize: '0.68rem', backgroundColor: 'rgba(255,255,255,0.06)' }}
                        />
                      ))}
                      {!ch.enabled && (
                        <Chip
                          size="small"
                          label="Disabled"
                          sx={{
                            height: 20,
                            fontSize: '0.68rem',
                            backgroundColor: 'rgba(113,113,122,0.18)',
                            color: '#A1A1AA',
                          }}
                        />
                      )}
                      {ch.session_status === 'expired' && (
                        <Chip
                          size="small"
                          icon={<AlertTriangle size={12} color="#FBBF24" />}
                          label="Session Expired"
                          sx={{
                            height: 20,
                            fontSize: '0.68rem',
                            backgroundColor: 'rgba(245,158,11,0.14)',
                            color: '#FBBF24',
                          }}
                        />
                      )}
                      {ch.session_status === 'active' && (
                        <Chip
                          size="small"
                          icon={<CheckCircle2 size={12} color="#4ADE80" />}
                          label="Studio Active"
                          sx={{
                            height: 20,
                            fontSize: '0.68rem',
                            backgroundColor: 'rgba(34,197,94,0.12)',
                            color: '#4ADE80',
                          }}
                        />
                      )}
                    </Box>
                    <Typography variant="caption" className="tabular-nums" sx={{ color: '#71717A', display: 'block', mt: 0.4 }}>
                      {ch.video_count} videos ({ch.shorts_count} Shorts, {ch.long_form_count} Long-form) • Last synced{' '}
                      {formatRelativeTime(ch.last_synced_at)}
                    </Typography>
                    {ch.session_message && (
                      <Typography
                        variant="caption"
                        sx={{
                          color: ch.session_status === 'expired' ? '#FBBF24' : '#A1A1AA',
                          display: 'block',
                          mt: 0.25,
                        }}
                      >
                        {ch.session_message}
                      </Typography>
                    )}
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Tooltip title={ch.enabled ? 'Disable fetching for this channel' : 'Enable fetching for this channel'}>
                      <Switch
                        size="small"
                        checked={ch.enabled}
                        onChange={(e) => handleToggleChannel(ch.id, e.target.checked)}
                        inputProps={{ 'aria-label': `Toggle fetching for ${ch.name}` }}
                      />
                    </Tooltip>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!ch.enabled}
                      startIcon={<RefreshCw size={13} />}
                      onClick={() => onSyncChannel(ch.id)}
                    >
                      Sync
                    </Button>
                    <IconButton
                      size="small"
                      aria-label={`Remove channel ${ch.name}`}
                      onClick={() => handleDeleteChannel(ch.id)}
                      sx={{ color: '#71717A', '&:hover': { color: '#FB7185' } }}
                    >
                      <Trash2 size={15} />
                    </IconButton>
                  </Box>
                </Box>
              ))}
            </Stack>
          )}
        </CardContent>
      </Card>

      {showAddSource && (
        <Box sx={{ border: '1px solid rgba(255,255,255,0.08)', borderRadius: 2, p: 2, backgroundColor: '#0D0D10' }}>
          <ConnectOnboarding onConnected={() => setShowAddSource(false)} />
        </Box>
      )}

      {/* Sync Tiers, Google API Key, Queue Feed, Outlier Thresholds */}
      <Card component="form" onSubmit={handleSaveSettings}>
        <CardContent sx={{ p: 2.5, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Box>
              <Typography variant="h6">Sync Schedule, API &amp; Integrations</Typography>
              <Typography variant="caption" sx={{ color: '#71717A' }}>
                Smart tiered sync intervals (Studio tiers automatically add jitter to avoid lockouts)
              </Typography>
            </Box>
            <Button type="submit" variant="contained" size="small" disabled={saving} startIcon={<Save size={14} />}>
              {saving ? 'Saving…' : 'Save Settings'}
            </Button>
          </Box>

          {saveNotice && <Alert severity={saveNotice.type}>{saveNotice.text}</Alert>}

          <Grid container spacing={2}>
            <Grid item xs={12} md={6}>
              <TextField
                label="YouTube Data API v3 Key (Optional)"
                type="password"
                fullWidth
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  settings?.youtube_api_key_configured
                    ? `Configured (${settings.youtube_api_key_masked}) — enter new key to replace`
                    : 'AIzaSy...'
                }
                helperText="Enables 1-minute batched videos.list live pulse (1 unit per 50 videos)."
              />
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                label="External Queue Feed Source (Optional, Read-Only)"
                fullWidth
                value={queueSource}
                onChange={(e) => setQueueSource(e.target.value)}
                placeholder="queue/feed.json or https://example.local/queue.json"
                helperText="Relative paths resolve inside ./data/. Leave blank to disable."
              />
            </Grid>

            <Grid item xs={6} md={3}>
              <TextField
                label="Live Pulse (API, sec)"
                type="number"
                fullWidth
                value={apiInterval}
                onChange={(e) => setApiInterval(Number(e.target.value))}
                inputProps={{ min: 30, max: 3600 }}
                helperText="Videos ≤ 24h old"
              />
            </Grid>
            <Grid item xs={6} md={3}>
              <TextField
                label="Live Pulse (Studio, sec)"
                type="number"
                fullWidth
                value={studioInterval}
                onChange={(e) => setStudioInterval(Number(e.target.value))}
                inputProps={{ min: 60, max: 3600 }}
                helperText="Default 150s (+jitter), min 60s"
              />
            </Grid>
            <Grid item xs={6} md={3}>
              <TextField
                label="Deep Studio (min)"
                type="number"
                fullWidth
                value={deepInterval}
                onChange={(e) => setDeepInterval(Number(e.target.value))}
                inputProps={{ min: 5, max: 720 }}
                helperText="Videos ≤ 48h (VVSA/CTR/AVD)"
              />
            </Grid>
            <Grid item xs={6} md={3}>
              <TextField
                label="Historical Sync (min)"
                type="number"
                fullWidth
                value={histInterval}
                onChange={(e) => setHistInterval(Number(e.target.value))}
                inputProps={{ min: 30, max: 2880 }}
                helperText="Videos > 48h (default 360m)"
              />
            </Grid>

            <Grid item xs={6} md={3}>
              <TextField
                label="Breakout Threshold (x median)"
                type="number"
                fullWidth
                value={breakoutTh}
                onChange={(e) => setBreakoutTh(Number(e.target.value))}
                inputProps={{ min: 1.1, max: 10, step: 0.1 }}
              />
            </Grid>
            <Grid item xs={6} md={3}>
              <TextField
                label="Flatlined Threshold (x median)"
                type="number"
                fullWidth
                value={flatlinedTh}
                onChange={(e) => setFlatlinedTh(Number(e.target.value))}
                inputProps={{ min: 0.05, max: 0.95, step: 0.05 }}
              />
            </Grid>
            <Grid item xs={12} md={6}>
              <TextField
                label="Min Views for Rate Metrics"
                type="number"
                fullWidth
                value={minRateViews}
                onChange={(e) => setMinRateViews(Number(e.target.value))}
                inputProps={{ min: 0, max: 100000, step: 25 }}
                helperText="Exclude low-view videos below this count from Retention, VVSA, CTR, AVD & Top leaderboards (0 = include all)."
              />
            </Grid>
          </Grid>
        </CardContent>
      </Card>

      {/* Sync History */}
      <Card>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="h6" sx={{ mb: 1.5 }}>
            Recent Sync Activity
          </Typography>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ backgroundColor: '#0D0D10' }}>
                  <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>When</TableCell>
                  <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Tier</TableCell>
                  <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Provider</TableCell>
                  <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Status</TableCell>
                  <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>Videos</TableCell>
                  <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Details</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(syncStatus?.recent_runs ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ py: 3, color: '#71717A' }}>
                      No sync runs recorded yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  (syncStatus?.recent_runs ?? []).map((run) => (
                    <TableRow key={run.id}>
                      <TableCell className="tabular-nums" sx={{ color: '#A1A1AA' }}>
                        {formatRelativeTime(run.started_at)}
                      </TableCell>
                      <TableCell>{run.tier}</TableCell>
                      <TableCell>{run.provider}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={run.status}
                          sx={{
                            height: 20,
                            fontSize: '0.68rem',
                            backgroundColor:
                              run.status === 'success'
                                ? 'rgba(34,197,94,0.14)'
                                : run.status === 'session_expired' || run.status === 'partial'
                                  ? 'rgba(245,158,11,0.14)'
                                  : 'rgba(244,63,94,0.14)',
                            color:
                              run.status === 'success'
                                ? '#4ADE80'
                                : run.status === 'session_expired' || run.status === 'partial'
                                  ? '#FBBF24'
                                  : '#FB7185',
                          }}
                        />
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {run.videos_updated}
                      </TableCell>
                      <TableCell sx={{ color: '#A1A1AA', maxWidth: 360 }}>
                        <Typography variant="caption" noWrap sx={{ display: 'block' }}>
                          {run.message || '—'}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    </Box>
  );
};
