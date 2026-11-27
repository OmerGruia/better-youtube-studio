import React, { useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Divider,
  Grid,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import {
  Check,
  Copy,
  FileSpreadsheet,
  KeyRound,
  Terminal,
  Upload,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { PlatformType } from '../../api/types';

interface ConnectOnboardingProps {
  onConnected: () => void;
}

export const ConnectOnboarding: React.FC<ConnectOnboardingProps> = ({ onConnected }) => {
  const qc = useQueryClient();
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const [copiedCli, setCopiedCli] = useState(false);

  // CSV state
  const [csvChannelName, setCsvChannelName] = useState('');
  const [csvDragActive, setCsvDragActive] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [csvSuccess, setCsvSuccess] = useState<string | null>(null);

  // Cookie JSON state
  const [cookiePlatform, setCookiePlatform] = useState<PlatformType>('youtube');
  const [cookieAccount, setCookieAccount] = useState('');
  const [cookieYtId, setCookieYtId] = useState('');
  const [cookieRaw, setCookieRaw] = useState('');
  const [cookieBusy, setCookieBusy] = useState(false);
  const [cookieError, setCookieError] = useState<string | null>(null);

  // Google API state
  const [apiChannelId, setApiChannelId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiBusy, setApiBusy] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const cliCommand =
    cookiePlatform === 'tiktok'
      ? '.venv/bin/python -m backend.cli tiktok-login --account sirgru'
      : '.venv/bin/python -m backend.cli login --account main-channel';

  const refreshAll = async () => {
    await qc.invalidateQueries();
    onConnected();
  };

  const handleCopyCli = () => {
    navigator.clipboard?.writeText(cliCommand);
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 1800);
  };

  const handleCsvFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setCsvError(null);
    setCsvSuccess(null);
    setCsvBusy(true);
    try {
      const res = await api.uploadCsv(
        Array.from(fileList),
        csvChannelName.trim() || 'My YouTube Channel',
      );
      setCsvSuccess(
        `Imported ${res.videos_upserted} video(s) and ${res.daily_rows_upserted} daily row(s) from ${res.files_processed.join(', ')}.`,
      );
      await refreshAll();
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Failed to import CSV');
    } finally {
      setCsvBusy(false);
    }
  };

  const handleCookieFileRead = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCookieRaw(text);
  };

  const handleImportCookies = async () => {
    setCookieError(null);
    if (!cookieAccount.trim()) {
      setCookieError('Enter a channel/account name.');
      return;
    }
    if (!cookieRaw.trim()) {
      setCookieError('Paste or upload a cookie JSON file first.');
      return;
    }
    setCookieBusy(true);
    try {
      const parsed = JSON.parse(cookieRaw);
      await api.importCookies({
        account_name: cookieAccount.trim(),
        platform: cookiePlatform,
        youtube_channel_id: cookiePlatform === 'youtube' ? cookieYtId.trim() || undefined : undefined,
        cookies_json: parsed,
      });
      await refreshAll();
    } catch (err) {
      setCookieError(err instanceof Error ? err.message : 'Invalid cookie JSON');
    } finally {
      setCookieBusy(false);
    }
  };

  const handleConnectApi = async () => {
    setApiError(null);
    if (!apiChannelId.trim()) {
      setApiError('Enter a YouTube Channel ID (UC...) or @handle.');
      return;
    }
    setApiBusy(true);
    try {
      await api.connectApiChannel({
        youtube_channel_id: apiChannelId.trim(),
        api_key: apiKey.trim() || undefined,
      });
      await refreshAll();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to connect API channel');
    } finally {
      setApiBusy(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 1120, mx: 'auto', py: { xs: 1, md: 3 } }}>
      <Box sx={{ mb: 4 }}>
        <Typography variant="h4" sx={{ mb: 1 }}>
          Connect your first YouTube channel
        </Typography>
        <Typography variant="body1" sx={{ color: '#A1A1AA', maxWidth: 680 }}>
          Choose any data source below to populate your workspace. All SQLite snapshots, Studio
          sessions, and CSV imports remain strictly in your local <code style={{ color: '#E4E4E7' }}>./data/</code>{' '}
          volume.
        </Typography>
      </Box>

      <Grid container spacing={2.5}>
        {/* Option 1: Zero-Auth CSV Drag-and-Drop */}
        <Grid item xs={12} md={4}>
          <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <FileSpreadsheet size={18} color="#38BDF8" strokeWidth={1.75} aria-hidden="true" />
                <Typography variant="h6">Studio CSV / ZIP Import</Typography>
              </Box>
              <Typography variant="body2" sx={{ color: '#A1A1AA' }}>
                Fastest way to start with zero auth. Export from YouTube Studio Analytics (ZIP or{' '}
                <code style={{ color: '#D4D4D8' }}>Table data.csv</code>,{' '}
                <code style={{ color: '#D4D4D8' }}>Totals.csv</code>,{' '}
                <code style={{ color: '#D4D4D8' }}>Chart data.csv</code>).
              </Typography>

              <TextField
                label="Channel Name"
                placeholder="e.g. Main Shorts Channel"
                value={csvChannelName}
                onChange={(e) => setCsvChannelName(e.target.value)}
                fullWidth
              />

              <Box
                role="button"
                tabIndex={0}
                aria-label="Drop YouTube Studio CSV or ZIP files here"
                onClick={() => csvInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') csvInputRef.current?.click();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setCsvDragActive(true);
                }}
                onDragLeave={() => setCsvDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setCsvDragActive(false);
                  handleCsvFiles(e.dataTransfer.files);
                }}
                sx={{
                  mt: 'auto',
                  p: 3,
                  borderRadius: 2,
                  border: `1px dashed ${csvDragActive ? '#38BDF8' : 'rgba(255,255,255,0.16)'}`,
                  backgroundColor: csvDragActive ? 'rgba(56,189,248,0.07)' : '#0D0D10',
                  textAlign: 'center',
                  cursor: 'pointer',
                  transition: 'border-color 140ms ease, background-color 140ms ease',
                  '&:hover': { borderColor: 'rgba(255,255,255,0.32)' },
                }}
              >
                <input
                  ref={csvInputRef}
                  type="file"
                  multiple
                  accept=".csv,.zip"
                  hidden
                  onChange={(e) => handleCsvFiles(e.target.files)}
                />
                <Upload size={20} color="#A1A1AA" style={{ marginBottom: 8 }} aria-hidden="true" />
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                  {csvBusy ? 'Importing Studio files…' : 'Drop CSV / ZIP or click to browse'}
                </Typography>
                <Typography variant="caption" sx={{ color: '#71717A' }}>
                  Deduplicated upserts • Instant KPIs &amp; VVSA
                </Typography>
              </Box>

              {csvError && <Alert severity="error">{csvError}</Alert>}
              {csvSuccess && <Alert severity="success">{csvSuccess}</Alert>}
            </CardContent>
          </Card>
        </Grid>

        {/* Option 2: Studio Session (CLI + Cookie JSON) */}
        <Grid item xs={12} md={4}>
          <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Terminal size={18} color="#A78BFA" strokeWidth={1.75} aria-hidden="true" />
                  <Typography variant="h6">Studio / Platform Session</Typography>
                </Box>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={cookiePlatform}
                  onChange={(_, val) => {
                    if (val) setCookiePlatform(val as PlatformType);
                  }}
                >
                  <ToggleButton value="youtube" sx={{ px: 1, py: 0.25, fontSize: '0.7rem' }}>YT</ToggleButton>
                  <ToggleButton value="tiktok" sx={{ px: 1, py: 0.25, fontSize: '0.7rem' }}>TikTok</ToggleButton>
                  <ToggleButton value="instagram" sx={{ px: 1, py: 0.25, fontSize: '0.7rem' }}>IG</ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Typography variant="body2" sx={{ color: '#A1A1AA' }}>
                Connect YouTube Studio, TikTok Studio, or Instagram sessions via local Chrome login or imported cookie JSON.
              </Typography>

              <Box
                sx={{
                  p: 1.25,
                  borderRadius: 1.5,
                  backgroundColor: '#09090B',
                  border: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1,
                }}
              >
                <Typography
                  component="code"
                  sx={{
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: '0.72rem',
                    color: '#E4E4E7',
                    overflowX: 'auto',
                  }}
                >
                  {cliCommand}
                </Typography>
                <Button
                  size="small"
                  variant="text"
                  onClick={handleCopyCli}
                  aria-label="Copy login CLI command"
                  sx={{ minWidth: 28, px: 0.75 }}
                >
                  {copiedCli ? <Check size={14} color="#22C55E" /> : <Copy size={14} />}
                </Button>
              </Box>

              <Divider sx={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                <Typography variant="caption" sx={{ color: '#71717A' }}>
                  or import cookie JSON
                </Typography>
              </Divider>

              <Stack spacing={1.25}>
                <TextField
                  label="Account / Channel Label"
                  placeholder="e.g. Main Channel"
                  value={cookieAccount}
                  onChange={(e) => setCookieAccount(e.target.value)}
                  fullWidth
                />
                <TextField
                  label="YouTube Channel ID (optional)"
                  placeholder="UC..."
                  value={cookieYtId}
                  onChange={(e) => setCookieYtId(e.target.value)}
                  fullWidth
                />
                <TextField
                  label="storage_state.json or Cookie Array"
                  placeholder='[{"name": "SAPISID", "value": "...", "domain": ".youtube.com"}]'
                  value={cookieRaw}
                  onChange={(e) => setCookieRaw(e.target.value)}
                  multiline
                  minRows={3}
                  maxRows={5}
                  fullWidth
                />
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <Button variant="outlined" component="label" size="small" sx={{ flex: 1 }}>
                    Load JSON File
                    <input
                      type="file"
                      accept=".json"
                      hidden
                      onChange={(e) => handleCookieFileRead(e.target.files?.[0])}
                    />
                  </Button>
                  <Button
                    variant="contained"
                    size="small"
                    disabled={cookieBusy}
                    onClick={handleImportCookies}
                    sx={{ flex: 1 }}
                  >
                    {cookieBusy ? 'Saving…' : 'Save Session'}
                  </Button>
                </Box>
              </Stack>

              {cookieError && <Alert severity="error">{cookieError}</Alert>}
            </CardContent>
          </Card>
        </Grid>

        {/* Option 3: Optional YouTube Data API v3 */}
        <Grid item xs={12} md={4}>
          <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <KeyRound size={18} color="#22C55E" strokeWidth={1.75} aria-hidden="true" />
                <Typography variant="h6">YouTube Data API v3</Typography>
              </Box>
              <Typography variant="body2" sx={{ color: '#A1A1AA' }}>
                Optional zero-risk polling every 1 minute for live views, likes, and comments using
                batched <code style={{ color: '#D4D4D8' }}>videos.list</code> (1 quota unit per 50
                videos).
              </Typography>

              <Stack spacing={1.5} sx={{ mt: 0.5 }}>
                <TextField
                  label="YouTube Channel ID or @handle"
                  placeholder="@yourchannel or UC..."
                  value={apiChannelId}
                  onChange={(e) => setApiChannelId(e.target.value)}
                  fullWidth
                />
                <TextField
                  label="Google Cloud API Key"
                  type="password"
                  placeholder="AIzaSy..."
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  helperText="Stored locally in SQLite. Never committed or shared."
                  fullWidth
                />
                <Button
                  variant="contained"
                  disabled={apiBusy}
                  onClick={handleConnectApi}
                  fullWidth
                >
                  {apiBusy ? 'Connecting…' : 'Connect via API'}
                </Button>
              </Stack>

              {apiError && <Alert severity="error">{apiError}</Alert>}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
};
