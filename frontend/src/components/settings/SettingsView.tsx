import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Plus, RefreshCw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Switch } from '@/components/liquid-glass/controls/Switch';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { GlassSelect, type GlassSelectOption } from '@/components/liquid-glass/glass-select';
import {
  EmptyState,
  Input,
  SectionHeader,
  StatusBadge,
  SurfacePanel,
  useAppToast,
} from '@/components/ui';
import { api } from '../../api/client';
import type { AppSettings, Channel, SyncRun, SyncStatus } from '../../api/types';
import { formatRelativeTime } from '../../utils/format';
import { ConnectOnboarding } from '../onboarding/ConnectOnboarding';
import { PlatformBadge } from '../common/PlatformBadge';

interface SettingsViewProps {
  channels: Channel[];
  settings?: AppSettings;
  syncStatus?: SyncStatus;
  onSyncChannel: (channelId: string) => void;
  onDefaultChannelChanged?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  channels,
  settings,
  syncStatus,
  onSyncChannel,
  onDefaultChannelChanged,
}) => {
  const qc = useQueryClient();
  const { notify } = useAppToast();
  const cookieFileRef = useRef<HTMLInputElement | null>(null);
  const [showAddSource, setShowAddSource] = useState(false);

  const [apiKeyInput, setApiKeyInput] = useState('');
  const [queueSource, setQueueSource] = useState('');
  const [apiInterval, setApiInterval] = useState('60');
  const [studioInterval, setStudioInterval] = useState('150');
  const [deepInterval, setDeepInterval] = useState('30');
  const [histInterval, setHistInterval] = useState('360');
  const [breakoutTh, setBreakoutTh] = useState('1.8');
  const [flatlinedTh, setFlatlinedTh] = useState('0.5');
  const [minRateViews, setMinRateViews] = useState('100');
  const [minPublishedDate, setMinPublishedDate] = useState('');
  const [defaultChannelId, setDefaultChannelId] = useState('');
  const [switchResetMap, setSwitchResetMap] = useState<Record<string, number>>({});

  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [refreshingChannelId, setRefreshingChannelId] = useState<string | null>(null);
  const [sessionNotice, setSessionNotice] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [cookieEditChannelId, setCookieEditChannelId] = useState<string | null>(null);
  const [cookieInput, setCookieInput] = useState('');
  const [cookieSaving, setCookieSaving] = useState(false);
  const [pendingDeleteChannel, setPendingDeleteChannel] = useState<Channel | null>(null);
  const [deletingChannelId, setDeletingChannelId] = useState<string | null>(null);

  useEffect(() => {
    if (!settings) return;
    setQueueSource(settings.queue_feed_source);
    setApiInterval(String(settings.live_pulse_api_interval_sec));
    setStudioInterval(String(settings.live_pulse_studio_interval_sec));
    setDeepInterval(String(settings.deep_studio_interval_min));
    setHistInterval(String(settings.historical_interval_min));
    setBreakoutTh(String(settings.outlier_breakout_threshold));
    setFlatlinedTh(String(settings.outlier_flatlined_threshold));
    setMinRateViews(String(settings.min_views_for_rate_metrics ?? 100));
    setMinPublishedDate(settings.video_min_published_date ?? '');
    setDefaultChannelId(settings.default_channel_id ?? '');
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
        video_min_published_date: minPublishedDate.trim(),
        default_channel_id: defaultChannelId,
      });
      setApiKeyInput('');
      const msg = 'Settings saved and tiered scheduler updated.';
      setSaveNotice({ type: 'success', text: msg });
      notify({ tone: 'success', title: msg });
      if (defaultChannelId !== (settings?.default_channel_id ?? '')) {
        onDefaultChannelChanged?.();
      }
      qc.invalidateQueries({ queryKey: ['settings'] });
      qc.invalidateQueries({ queryKey: ['sync-status'] });
      qc.invalidateQueries({ queryKey: ['queue-feed'] });
      qc.invalidateQueries({ queryKey: ['videos'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      qc.invalidateQueries({ queryKey: ['experiments'] });
      qc.invalidateQueries({ queryKey: ['cross-platform'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings';
      setSaveNotice({ type: 'error', text: msg });
      notify({ tone: 'error', title: 'Save failed', description: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDeleteChannel = async () => {
    if (!pendingDeleteChannel) return;
    const target = pendingDeleteChannel;
    setSessionNotice(null);
    setDeletingChannelId(target.id);
    try {
      await api.deleteChannel(target.id);
      setPendingDeleteChannel(null);
      const msg = `Removed channel "${target.name}" and its local cached data.`;
      setSessionNotice({ type: 'success', text: msg });
      notify({ tone: 'success', title: 'Channel removed', description: msg });
      qc.invalidateQueries();
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to remove ${target.name}`;
      setSessionNotice({ type: 'error', text: msg });
      notify({ tone: 'error', title: 'Remove failed', description: msg });
    } finally {
      setDeletingChannelId(null);
    }
  };

  const handleToggleChannel = async (channelId: string, enabled: boolean) => {
    setSessionNotice(null);
    try {
      await api.setChannelEnabled(channelId, enabled);
      qc.invalidateQueries({ queryKey: ['channels'] });
      qc.invalidateQueries({ queryKey: ['sync-status'] });
    } catch (err) {
      setSwitchResetMap((prev) => ({ ...prev, [channelId]: (prev[channelId] ?? 0) + 1 }));
      const msg = err instanceof Error ? err.message : 'Failed to update channel state';
      setSessionNotice({ type: 'error', text: msg });
      notify({ tone: 'error', title: msg });
    }
  };

  const handleRefreshSession = async (ch: Channel) => {
    setSessionNotice(null);
    setRefreshingChannelId(ch.id);
    try {
      const res = await api.refreshChannelSession(ch.id);
      const msg = `${ch.name}: ${res.message}`;
      setSessionNotice({ type: res.ok ? 'success' : 'warning', text: msg });
      notify({ tone: res.ok ? 'success' : 'warning', title: msg });
      if (!res.ok) {
        setCookieEditChannelId(ch.id);
      }
      qc.invalidateQueries({ queryKey: ['channels'] });
      qc.invalidateQueries({ queryKey: ['sync-status'] });
    } catch (err) {
      const msg = `${ch.name}: ${err instanceof Error ? err.message : 'Session refresh failed'}`;
      setSessionNotice({ type: 'error', text: msg });
      notify({ tone: 'error', title: msg });
    } finally {
      setRefreshingChannelId(null);
    }
  };

  const handleSaveChannelCookies = async (ch: Channel) => {
    if (!cookieInput.trim()) return;
    setSessionNotice(null);
    setCookieSaving(true);
    try {
      const parsed = JSON.parse(cookieInput);
      await api.importCookies({
        account_name: ch.name,
        platform: ch.platform,
        channel_id: ch.id,
        youtube_channel_id: ch.youtube_channel_id ?? undefined,
        cookies_json: parsed,
      });
      setCookieInput('');
      setCookieEditChannelId(null);
      const msg = `${ch.name}: Fresh session cookies saved.`;
      setSessionNotice({ type: 'success', text: msg });
      notify({ tone: 'success', title: msg });
      qc.invalidateQueries({ queryKey: ['channels'] });
      qc.invalidateQueries({ queryKey: ['sync-status'] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid cookie JSON';
      setSessionNotice({ type: 'error', text: msg });
      notify({ tone: 'error', title: msg });
    } finally {
      setCookieSaving(false);
    }
  };

  const formatSessionExpiryLabel = (days: number): string => {
    if (days <= 0) return 'Cookies expired';
    if (days === 1) return 'Expires in 1d';
    return `Expires in ${days}d`;
  };

  const formatExpiryDate = (iso: string | null | undefined): string => {
    if (!iso) return 'Unknown';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const defaultChannelOptions = useMemo<GlassSelectOption[]>(() => {
    const opts: GlassSelectOption[] = [
      { value: '__auto__', label: 'Auto (Primary Channel)' },
      { value: 'all', label: 'All Channels' },
    ];
    for (const ch of channels) {
      const plat =
        ch.platform === 'tiktok'
          ? 'TikTok'
          : ch.platform === 'instagram'
            ? 'Instagram'
            : 'YouTube';
      opts.push({ value: ch.id, label: `${ch.name} (${plat})` });
    }
    return opts;
  }, [channels]);

  const effectiveDefaultSelectValue =
    defaultChannelId === ''
      ? '__auto__'
      : defaultChannelId === 'all' || channels.some((ch) => ch.id === defaultChannelId)
        ? defaultChannelId
        : '__auto__';

  const recentRuns: SyncRun[] = syncStatus?.recent_runs ?? [];

  return (
    <div className="space-y-6">
      <h1 className="hidden md:block text-[22px] font-semibold tracking-[-0.025em] text-[var(--lg-text-primary)]">
        Settings
      </h1>

      {/* Connected Channels */}
      <SurfacePanel padding="none" className="overflow-hidden">
        <div className="border-b border-[var(--lg-border)] px-5 py-4">
          <SectionHeader
            title="Connected Channels"
            subtitle="Studio sessions, CSV imports, and YouTube Data API v3 links"
            action={
              <GlassButton
                material="tinted"
                size="sm"
                icon={<Plus size={14} />}
                onClick={() => setShowAddSource((s) => !s)}
                className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
              >
                {showAddSource ? 'Hide Connect Panel' : 'Add Channel / CSV'}
              </GlassButton>
            }
          />
        </div>

        {sessionNotice ? (
          <div className="border-b border-[var(--lg-border)] px-5 py-3">
            <div
              role={sessionNotice.type === 'error' ? 'alert' : undefined}
              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-[12.5px] ${
                sessionNotice.type === 'error'
                  ? 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : sessionNotice.type === 'warning'
                    ? 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span>{sessionNotice.text}</span>
              <button
                type="button"
                onClick={() => setSessionNotice(null)}
                className="shrink-0 cursor-pointer text-[11px] font-medium opacity-70 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}

        {channels.length === 0 ? (
          <div className="p-6">
            <EmptyState title="No channels connected yet" />
          </div>
        ) : (
          <div className="divide-y divide-[var(--lg-border)]">
            {channels.map((ch) => {
              const hasSession = Boolean(ch.studio_session_path);
              const expDays = ch.session_expires_in_days;
              const expSoon = expDays !== null && expDays !== undefined && expDays <= 14;
              const expPast = expDays !== null && expDays !== undefined && expDays <= 0;
              const isRefreshing = refreshingChannelId === ch.id;
              const editingCookies = cookieEditChannelId === ch.id;

              return (
                <div key={ch.id} className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <PlatformBadge platform={ch.platform} compact />
                        <span className="text-[13.5px] font-semibold text-[var(--lg-text-primary)]">
                          {ch.name}
                        </span>
                        {ch.source_types.map((st) => (
                          <StatusBadge key={st} tone="neutral">
                            {st.replace('_', ' ')}
                          </StatusBadge>
                        ))}
                        {!ch.enabled ? <StatusBadge tone="neutral">Disabled</StatusBadge> : null}
                        {ch.session_status === 'expired' ? (
                          <StatusBadge tone="warning">
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                            Session Expired
                          </StatusBadge>
                        ) : null}
                        {ch.session_status === 'active' ? (
                          <StatusBadge tone="success">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Active
                          </StatusBadge>
                        ) : null}
                        {hasSession && expDays !== null && expDays !== undefined ? (
                          <span
                            title={
                              `Earliest auth cookie expires ${formatExpiryDate(ch.session_expires_at)}` +
                              (ch.session_refreshed_at
                                ? ` · Rotated ${formatRelativeTime(ch.session_refreshed_at)}`
                                : '') +
                              '. Click Refresh Session to verify and rotate cookies.'
                            }
                            className={`border-b border-dotted border-[var(--lg-text-muted)] text-[12px] tabular-nums cursor-help ${
                              expPast
                                ? 'text-rose-600 dark:text-rose-400'
                                : expSoon
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-[var(--lg-text-secondary)]'
                            }`}
                          >
                            {formatSessionExpiryLabel(expDays)}
                          </span>
                        ) : null}
                      </div>

                      <p className="text-[12px] text-[var(--lg-text-secondary)] tabular-nums">
                        {ch.video_count} videos ({ch.shorts_count} Shorts, {ch.long_form_count} Long-form) · Last synced{' '}
                        {formatRelativeTime(ch.last_synced_at)}
                        {hasSession && ch.session_expires_at
                          ? ` · Cookie exp ${formatExpiryDate(ch.session_expires_at)}`
                          : ''}
                      </p>

                      {ch.session_message ? (
                        <p
                          className={`text-[12px] ${
                            ch.session_status === 'expired'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[var(--lg-text-secondary)]'
                          }`}
                        >
                          {ch.session_message}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex [&_label]:sr-only [&>div]:gap-0">
                        <Switch
                          key={`${ch.id}-${switchResetMap[ch.id] ?? 0}`}
                          size="sm"
                          label={`Toggle fetching for ${ch.name}`}
                          color="#52525b"
                          checked={ch.enabled}
                          onChange={(checked) => handleToggleChannel(ch.id, checked)}
                        />
                      </div>

                      {hasSession ? (
                        <>
                          <button
                            type="button"
                            disabled={isRefreshing}
                            title="Verify login in headless Chromium and rotate auth cookies"
                            onClick={() => handleRefreshSession(ch)}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-black/[0.04] px-3 text-[12px] font-medium text-[var(--lg-text-primary)] transition-colors hover:bg-black/[0.08] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/[0.06] dark:hover:bg-white/[0.12]"
                          >
                            <ShieldCheck size={13} />
                            <span>{isRefreshing ? 'Refreshing…' : 'Refresh Session'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setCookieInput('');
                              setCookieEditChannelId(editingCookies ? null : ch.id);
                            }}
                            className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors ${
                              ch.session_status === 'expired'
                                ? 'border-transparent bg-neutral-800 text-white hover:bg-neutral-700 dark:bg-neutral-200 dark:text-neutral-950 dark:hover:bg-neutral-300'
                                : 'border-[var(--lg-border)] bg-transparent text-[var(--lg-text-secondary)] hover:bg-black/[0.05] hover:text-[var(--lg-text-primary)] dark:hover:bg-white/[0.08]'
                            }`}
                          >
                            <KeyRound size={13} />
                            <span>{editingCookies ? 'Cancel' : 'Cookies'}</span>
                          </button>
                        </>
                      ) : null}

                      <button
                        type="button"
                        disabled={!ch.enabled}
                        onClick={() => onSyncChannel(ch.id)}
                        className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-black/[0.04] px-3 text-[12px] font-medium text-[var(--lg-text-primary)] transition-colors hover:bg-black/[0.08] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-white/[0.06] dark:hover:bg-white/[0.12]"
                      >
                        <RefreshCw size={13} />
                        <span>Sync</span>
                      </button>

                      <button
                        type="button"
                        aria-label={`Remove channel ${ch.name}`}
                        title={`Remove ${ch.name}`}
                        disabled={deletingChannelId === ch.id}
                        onClick={() => setPendingDeleteChannel(ch)}
                        className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--lg-text-secondary)] transition-colors hover:bg-rose-500/12 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-45 dark:hover:text-rose-400"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {hasSession && editingCookies ? (
                    <div className="space-y-3 border-t border-[var(--lg-border)] pt-3">
                      <p className="text-[12px] text-[var(--lg-text-secondary)]">
                        Paste fresh Playwright{' '}
                        <code className="rounded bg-black/[0.06] px-1.5 py-0.5 font-mono text-[11px] dark:bg-white/[0.1]">
                          storage_state.json
                        </code>{' '}
                        or exported browser cookie array for <strong>{ch.name}</strong>:
                      </p>
                      <textarea
                        aria-label="Fresh cookie JSON"
                        rows={4}
                        value={cookieInput}
                        onChange={(e) => setCookieInput(e.target.value)}
                        placeholder='[{"name": "SAPISID", "value": "...", "domain": ".youtube.com", ...}]'
                        className="w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2 font-mono text-[12px] text-[var(--lg-text-primary)] placeholder:text-[var(--lg-text-muted)] backdrop-blur-md focus:border-[var(--lg-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--lg-accent)]/25"
                      />
                      <input
                        ref={cookieFileRef}
                        type="file"
                        hidden
                        accept=".json,application/json"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) setCookieInput(await file.text());
                          e.target.value = '';
                        }}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <GlassButton
                          size="sm"
                          onClick={() => cookieFileRef.current?.click()}
                        >
                          Load JSON File
                        </GlassButton>
                        <GlassButton
                          material="tinted"
                          size="sm"
                          disabled={cookieSaving || !cookieInput.trim()}
                          onClick={() => handleSaveChannelCookies(ch)}
                          className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
                        >
                          {cookieSaving ? 'Saving…' : 'Save Fresh Cookies'}
                        </GlassButton>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </SurfacePanel>

      {showAddSource ? (
        <SurfacePanel variant="subtle" padding="md">
          <ConnectOnboarding onConnected={() => setShowAddSource(false)} />
        </SurfacePanel>
      ) : null}

      {/* Sync Schedule, API & Thresholds */}
      <SurfacePanel padding="md">
        <form onSubmit={handleSaveSettings} className="space-y-5">
          <SectionHeader
            title="Sync Schedule, API & Thresholds"
            subtitle="Tiered sync intervals automatically add jitter to avoid Studio lockouts"
            action={
              <GlassButton
                type="submit"
                material="tinted"
                size="sm"
                disabled={saving}
                icon={<Save size={14} />}
                className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
              >
                {saving ? 'Saving…' : 'Save Settings'}
              </GlassButton>
            }
          />

          {saveNotice ? (
            <div
              role={saveNotice.type === 'error' ? 'alert' : undefined}
              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-[12.5px] ${
                saveNotice.type === 'error'
                  ? 'border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                  : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span>{saveNotice.text}</span>
              <button
                type="button"
                onClick={() => setSaveNotice(null)}
                className="shrink-0 cursor-pointer text-[11px] font-medium opacity-70 hover:opacity-100"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-api-key"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                YouTube Data API v3 Key <span className="text-[var(--lg-text-muted)]">(optional)</span>
              </label>
              <Input
                id="settings-api-key"
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  settings?.youtube_api_key_configured
                    ? `Configured (${settings.youtube_api_key_masked}) — enter new key to replace`
                    : 'AIzaSy...'
                }
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Enables 1-minute live pulse</p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-queue-source"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                External Queue Feed Source <span className="text-[var(--lg-text-muted)]">(optional)</span>
              </label>
              <Input
                id="settings-queue-source"
                value={queueSource}
                onChange={(e) => setQueueSource(e.target.value)}
                placeholder="queue/feed.json or https://example.com/queue.json"
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Local JSON in ./data/queue/ or URL</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[var(--lg-border)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-api-interval"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Live Pulse (API, sec)
              </label>
              <Input
                id="settings-api-interval"
                type="number"
                required
                min={30}
                max={3600}
                step={1}
                value={apiInterval}
                onChange={(e) => setApiInterval(e.target.value)}
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Videos ≤ 24h</p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-studio-interval"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Live Pulse (Studio, sec)
              </label>
              <Input
                id="settings-studio-interval"
                type="number"
                required
                min={60}
                max={3600}
                step={1}
                value={studioInterval}
                onChange={(e) => setStudioInterval(e.target.value)}
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Default 150s</p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-deep-interval"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Deep Studio (min)
              </label>
              <Input
                id="settings-deep-interval"
                type="number"
                required
                min={5}
                max={720}
                step={1}
                value={deepInterval}
                onChange={(e) => setDeepInterval(e.target.value)}
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Videos ≤ 48h</p>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-hist-interval"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Historical Sync (min)
              </label>
              <Input
                id="settings-hist-interval"
                type="number"
                required
                min={30}
                max={2880}
                step={1}
                value={histInterval}
                onChange={(e) => setHistInterval(e.target.value)}
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Videos &gt; 48h</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[var(--lg-border)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-breakout-th"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Breakout Threshold (× median)
              </label>
              <Input
                id="settings-breakout-th"
                type="number"
                required
                min={1.1}
                max={10}
                step={0.1}
                value={breakoutTh}
                onChange={(e) => setBreakoutTh(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-flatlined-th"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Flatlined Threshold (× median)
              </label>
              <Input
                id="settings-flatlined-th"
                type="number"
                required
                min={0.05}
                max={0.95}
                step={0.05}
                value={flatlinedTh}
                onChange={(e) => setFlatlinedTh(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-min-rate-views"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Min Views for Rate Metrics
              </label>
              <Input
                id="settings-min-rate-views"
                type="number"
                required
                min={0}
                max={100000}
                step={25}
                value={minRateViews}
                onChange={(e) => setMinRateViews(e.target.value)}
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">
                Min views for rate averages (0 = all)
              </p>
            </div>

            <div className="space-y-1.5">
              <GlassSelect
                label={
                  <span className="text-[12px] font-medium text-[var(--lg-text-secondary)]">
                    Default Channel on Load
                  </span>
                }
                value={effectiveDefaultSelectValue}
                onValueChange={(val) => {
                  if (!val || val === '__auto__') {
                    setDefaultChannelId('');
                  } else {
                    setDefaultChannelId(val);
                  }
                }}
                options={defaultChannelOptions}
                className="w-full! [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate [&_[data-glass-host]]:gap-1.5"
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Selected on load</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[var(--lg-border)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <label
                htmlFor="settings-min-published"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Show Videos Published After
              </label>
              <Input
                id="settings-min-published"
                placeholder="YYYY-MM-DD"
                value={minPublishedDate}
                onChange={(e) => setMinPublishedDate(e.target.value)}
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">Hide uploads before this date</p>
            </div>
          </div>
        </form>
      </SurfacePanel>

      {/* Recent Sync Activity */}
      <SurfacePanel padding="none" className="overflow-hidden">
        <div className="border-b border-[var(--lg-border)] px-5 py-4">
          <SectionHeader title="Recent Sync Activity" />
        </div>
        {recentRuns.length === 0 ? (
          <div className="p-6">
            <EmptyState title="No sync runs recorded yet" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[var(--lg-border)] bg-black/[0.02] dark:bg-white/[0.02]">
                  <th className="px-4 py-3 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    When
                  </th>
                  <th className="px-4 py-3 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Tier
                  </th>
                  <th className="px-4 py-3 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Provider
                  </th>
                  <th className="px-4 py-3 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Status
                  </th>
                  <th className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Videos
                  </th>
                  <th className="px-4 py-3 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                    Details
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--lg-border)]">
                {recentRuns.map((run) => {
                  const tone =
                    run.status === 'success'
                      ? 'success'
                      : run.status === 'session_expired' || run.status === 'partial'
                        ? 'warning'
                        : 'danger';
                  const dotClass =
                    tone === 'success'
                      ? 'bg-emerald-500'
                      : tone === 'warning'
                        ? 'bg-amber-500'
                        : 'bg-rose-500';
                  return (
                    <tr
                      key={run.id}
                      className="transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                    >
                      <td className="px-4 py-3 align-middle text-[13px] text-[var(--lg-text-secondary)] tabular-nums whitespace-nowrap">
                        {formatRelativeTime(run.started_at)}
                      </td>
                      <td className="px-4 py-3 align-middle text-[13px] text-[var(--lg-text-primary)] whitespace-nowrap">
                        {run.tier}
                      </td>
                      <td className="px-4 py-3 align-middle text-[13px] text-[var(--lg-text-secondary)] whitespace-nowrap">
                        {run.provider}
                      </td>
                      <td className="px-4 py-3 align-middle whitespace-nowrap">
                        <StatusBadge tone={tone}>
                          <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                          {run.status}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3 text-right align-middle text-[13px] text-[var(--lg-text-primary)] tabular-nums whitespace-nowrap">
                        {run.videos_updated}
                      </td>
                      <td className="px-4 py-3 align-middle text-[12px] text-[var(--lg-text-secondary)] max-w-[320px] truncate">
                        {run.message || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SurfacePanel>

      {/* Delete Channel Confirmation */}
      <GlassDialog
        alert
        open={Boolean(pendingDeleteChannel)}
        onOpenChange={(open) => {
          if (!open && !deletingChannelId) setPendingDeleteChannel(null);
        }}
      >
        <GlassDialogContent>
          <GlassDialogTitle>
            {pendingDeleteChannel ? `Remove "${pendingDeleteChannel.name}"?` : 'Remove channel?'}
          </GlassDialogTitle>
          <GlassDialogDescription>
            Deletes this channel, metrics, notes, comments, and cookies. Cannot be undone.
          </GlassDialogDescription>
          <GlassDialogFooter className="mt-5 flex items-center justify-end gap-2">
            <GlassDialogClose disabled={Boolean(deletingChannelId)}>Cancel</GlassDialogClose>
            <GlassButton
              material="tinted"
              size="md"
              disabled={Boolean(deletingChannelId)}
              onClick={handleConfirmDeleteChannel}
              className="bg-rose-600 text-white dark:bg-rose-500 dark:text-white"
            >
              {deletingChannelId ? 'Removing…' : 'Remove Channel'}
            </GlassButton>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
};
