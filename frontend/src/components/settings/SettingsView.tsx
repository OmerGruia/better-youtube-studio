import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector, type SelectorOptionData } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Switch } from '@astryxdesign/core/Switch';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { KeyRound, Plus, RefreshCw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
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

type SyncRunRow = SyncRun & Record<string, unknown>;

export const SettingsView: React.FC<SettingsViewProps> = ({
  channels,
  settings,
  syncStatus,
  onSyncChannel,
  onDefaultChannelChanged,
}) => {
  const qc = useQueryClient();
  const cookieFileRef = useRef<HTMLInputElement | null>(null);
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
  const [minPublishedDate, setMinPublishedDate] = useState('');
  const [defaultChannelId, setDefaultChannelId] = useState('');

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
    setApiInterval(settings.live_pulse_api_interval_sec);
    setStudioInterval(settings.live_pulse_studio_interval_sec);
    setDeepInterval(settings.deep_studio_interval_min);
    setHistInterval(settings.historical_interval_min);
    setBreakoutTh(settings.outlier_breakout_threshold);
    setFlatlinedTh(settings.outlier_flatlined_threshold);
    setMinRateViews(settings.min_views_for_rate_metrics ?? 100);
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
      setSaveNotice({ type: 'success', text: 'Settings saved and tiered scheduler updated.' });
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
      setSaveNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save settings',
      });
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
      setSessionNotice({
        type: 'success',
        text: `Removed channel "${target.name}" and its local cached data.`,
      });
      qc.invalidateQueries();
    } catch (err) {
      setSessionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : `Failed to remove ${target.name}`,
      });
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
      setSessionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update channel state',
      });
    }
  };

  const handleRefreshSession = async (ch: Channel) => {
    setSessionNotice(null);
    setRefreshingChannelId(ch.id);
    try {
      const res = await api.refreshChannelSession(ch.id);
      setSessionNotice({
        type: res.ok ? 'success' : 'warning',
        text: `${ch.name}: ${res.message}`,
      });
      if (!res.ok) {
        setCookieEditChannelId(ch.id);
      }
      qc.invalidateQueries({ queryKey: ['channels'] });
      qc.invalidateQueries({ queryKey: ['sync-status'] });
    } catch (err) {
      setSessionNotice({
        type: 'error',
        text: `${ch.name}: ${err instanceof Error ? err.message : 'Session refresh failed'}`,
      });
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
      setSessionNotice({
        type: 'success',
        text: `${ch.name}: Fresh session cookies saved.`,
      });
      qc.invalidateQueries({ queryKey: ['channels'] });
      qc.invalidateQueries({ queryKey: ['sync-status'] });
    } catch (err) {
      setSessionNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Invalid cookie JSON',
      });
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

  const defaultChannelOptions = useMemo<SelectorOptionData[]>(() => {
    const opts: SelectorOptionData[] = [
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

  const syncRunColumns = useMemo<TableColumn<SyncRunRow>[]>(
    () => [
      {
        key: 'started_at',
        header: 'When',
        width: pixel(118),
        renderCell: (run) => (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {formatRelativeTime(run.started_at)}
          </Text>
        ),
      },
      {
        key: 'tier',
        header: 'Tier',
        width: pixel(112),
        renderCell: (run) => <Text size="sm">{run.tier}</Text>,
      },
      {
        key: 'provider',
        header: 'Provider',
        width: pixel(120),
        renderCell: (run) => <Text size="sm" color="secondary">{run.provider}</Text>,
      },
      {
        key: 'status',
        header: 'Status',
        width: pixel(136),
        renderCell: (run) => {
          const variant =
            run.status === 'success'
              ? 'success'
              : run.status === 'session_expired' || run.status === 'partial'
                ? 'warning'
                : 'error';
          return (
            <HStack gap={1.5} vAlign="center">
              <StatusDot variant={variant} label={run.status} />
              <Text size="sm">{run.status}</Text>
            </HStack>
          );
        },
      },
      {
        key: 'videos_updated',
        header: 'Videos',
        align: 'end',
        width: pixel(84),
        renderCell: (run) => (
          <Text size="sm" hasTabularNumbers>
            {run.videos_updated}
          </Text>
        ),
      },
      {
        key: 'message',
        header: 'Details',
        width: proportional(2, { minWidth: 200 }),
        renderCell: (run) => (
          <Text type="supporting" color="secondary" size="xsm" maxLines={1}>
            {run.message || '—'}
          </Text>
        ),
      },
    ],
    [],
  );

  const recentRuns = (syncStatus?.recent_runs ?? []) as SyncRunRow[];

  return (
    <VStack gap={6}>
      <div className="bys-page-header">
        <VStack gap={0.5}>
          <Heading level={1}>Settings &amp; Sources</Heading>
          <Text type="supporting" color="secondary">
            Manage connected channels, Studio sessions, tiered sync intervals, and outlier thresholds
          </Text>
        </VStack>
      </div>

      {/* Connected Channels */}
      <Card padding={5}>
        <VStack gap={4}>
          <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
            <VStack gap={0.5}>
              <Heading level={3} weight="semibold">
                Connected Channels
              </Heading>
              <Text type="supporting" color="secondary" size="xsm">
                Studio sessions, CSV imports, and YouTube Data API v3 links
              </Text>
            </VStack>

            <Button
              variant="primary"
              size="sm"
              icon={<Plus size={14} />}
              label={showAddSource ? 'Hide Connect Panel' : 'Add Channel / CSV'}
              onClick={() => setShowAddSource((s) => !s)}
            />
          </HStack>

          {sessionNotice && (
            <Banner
              status={sessionNotice.type}
              role={sessionNotice.type === 'error' ? 'alert' : undefined}
              title={sessionNotice.text}
              isDismissable
              onDismiss={() => setSessionNotice(null)}
            />
          )}

          {channels.length === 0 ? (
            <EmptyState isCompact title="No channels connected yet" />
          ) : (
            <div className="bys-list">
              {channels.map((ch) => {
                const hasSession = Boolean(ch.studio_session_path);
                const expDays = ch.session_expires_in_days;
                const expSoon = expDays !== null && expDays !== undefined && expDays <= 14;
                const expPast = expDays !== null && expDays !== undefined && expDays <= 0;
                const isRefreshing = refreshingChannelId === ch.id;
                const editingCookies = cookieEditChannelId === ch.id;

                return (
                  <div
                    key={ch.id}
                    className="bys-list-row"
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 12 }}
                  >
                    <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                      <VStack gap={1} style={{ minWidth: 0, flex: 1 }}>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <PlatformBadge platform={ch.platform} compact />
                          <Text size="sm" weight="semibold">
                            {ch.name}
                          </Text>
                          {ch.source_types.map((st) => (
                            <Badge key={st} variant="neutral" label={st.replace('_', ' ')} />
                          ))}
                          {!ch.enabled && <Badge variant="neutral" label="Disabled" />}
                          {ch.session_status === 'expired' && (
                            <HStack gap={1} vAlign="center">
                              <StatusDot variant="warning" label="Session expired" />
                              <Text size="xsm" weight="medium" className="bys-text-warning">
                                Session Expired
                              </Text>
                            </HStack>
                          )}
                          {ch.session_status === 'active' && (
                            <HStack gap={1} vAlign="center">
                              <StatusDot variant="success" label="Studio active" />
                              <Text size="xsm" color="secondary">
                                Active
                              </Text>
                            </HStack>
                          )}
                          {hasSession && expDays !== null && expDays !== undefined && (
                            <Tooltip
                              content={
                                `Earliest auth cookie expires ${formatExpiryDate(ch.session_expires_at)}` +
                                (ch.session_refreshed_at
                                  ? ` · Rotated ${formatRelativeTime(ch.session_refreshed_at)}`
                                  : '') +
                                '. Click Refresh Session to verify and rotate cookies.'
                              }
                            >
                              <span
                                className={`bys-help-underline tabular-nums ${
                                  expPast
                                    ? 'bys-text-error'
                                    : expSoon
                                      ? 'bys-text-warning'
                                      : 'bys-text-secondary'
                                }`}
                                style={{ fontSize: 12 }}
                              >
                                {formatSessionExpiryLabel(expDays)}
                              </span>
                            </Tooltip>
                          )}
                        </HStack>

                        <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
                          {ch.video_count} videos ({ch.shorts_count} Shorts, {ch.long_form_count} Long-form) · Last synced{' '}
                          {formatRelativeTime(ch.last_synced_at)}
                          {hasSession && ch.session_expires_at
                            ? ` · Cookie exp ${formatExpiryDate(ch.session_expires_at)}`
                            : ''}
                        </Text>

                        {ch.session_message && (
                          <Text
                            type="supporting"
                            size="xsm"
                            className={ch.session_status === 'expired' ? 'bys-text-warning' : 'bys-text-secondary'}
                          >
                            {ch.session_message}
                          </Text>
                        )}
                      </VStack>

                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Switch
                          size="sm"
                          label={`Toggle fetching for ${ch.name}`}
                          isLabelHidden
                          value={ch.enabled}
                          onChange={(checked) => handleToggleChannel(ch.id, checked)}
                        />

                        {hasSession && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={isRefreshing}
                              tooltip="Verify login in headless Chromium and rotate auth cookies"
                              icon={<ShieldCheck size={13} />}
                              label={isRefreshing ? 'Refreshing…' : 'Refresh Session'}
                              onClick={() => handleRefreshSession(ch)}
                            />
                            <Button
                              size="sm"
                              variant={ch.session_status === 'expired' ? 'primary' : 'ghost'}
                              icon={<KeyRound size={13} />}
                              label={editingCookies ? 'Cancel' : 'Cookies'}
                              onClick={() => {
                                setCookieInput('');
                                setCookieEditChannelId(editingCookies ? null : ch.id);
                              }}
                            />
                          </>
                        )}

                        <Button
                          size="sm"
                          variant="secondary"
                          isDisabled={!ch.enabled}
                          icon={<RefreshCw size={13} />}
                          label="Sync"
                          onClick={() => onSyncChannel(ch.id)}
                        />

                        <IconButton
                          size="sm"
                          variant="ghost"
                          label={`Remove channel ${ch.name}`}
                          tooltip={`Remove ${ch.name}`}
                          isDisabled={deletingChannelId === ch.id}
                          icon={<Trash2 size={14} />}
                          onClick={() => setPendingDeleteChannel(ch)}
                        />
                      </HStack>
                    </HStack>

                    {hasSession && editingCookies && (
                      <VStack gap={3} paddingBlockStart={2}>
                        <Divider />
                        <Text type="supporting" color="secondary" size="xsm">
                          Paste fresh Playwright <Code>storage_state.json</Code> or exported browser cookie array for{' '}
                          <strong>{ch.name}</strong>:
                        </Text>
                        <TextArea
                          label="Fresh cookie JSON"
                          isLabelHidden
                          rows={4}
                          value={cookieInput}
                          onChange={setCookieInput}
                          placeholder='[{"name": "SAPISID", "value": "...", "domain": ".youtube.com", ...}]'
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
                        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                          <Button
                            variant="secondary"
                            size="sm"
                            label="Load JSON File"
                            onClick={() => cookieFileRef.current?.click()}
                          />
                          <Button
                            variant="primary"
                            size="sm"
                            isLoading={cookieSaving}
                            isDisabled={!cookieInput.trim()}
                            label={cookieSaving ? 'Saving…' : 'Save Fresh Cookies'}
                            onClick={() => handleSaveChannelCookies(ch)}
                          />
                        </HStack>
                      </VStack>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </VStack>
      </Card>

      {showAddSource && (
        <Card padding={5} variant="muted">
          <ConnectOnboarding onConnected={() => setShowAddSource(false)} />
        </Card>
      )}

      {/* Sync Schedule, API & Thresholds */}
      <Card padding={5}>
        <form onSubmit={handleSaveSettings}>
          <VStack gap={5}>
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <VStack gap={0.5}>
                <Heading level={3} weight="semibold">
                  Sync Schedule, API &amp; Thresholds
                </Heading>
                <Text type="supporting" color="secondary" size="xsm">
                  Tiered sync intervals automatically add jitter to avoid Studio lockouts
                </Text>
              </VStack>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={saving}
                icon={<Save size={14} />}
                label={saving ? 'Saving…' : 'Save Settings'}
              />
            </HStack>

            {saveNotice && (
              <Banner
                status={saveNotice.type}
                role={saveNotice.type === 'error' ? 'alert' : undefined}
                title={saveNotice.text}
                isDismissable
                onDismiss={() => setSaveNotice(null)}
              />
            )}

            <div className="bys-form-grid-2">
              <TextInput
                label="YouTube Data API v3 Key"
                isOptional
                type="password"
                size="sm"
                value={apiKeyInput}
                onChange={setApiKeyInput}
                placeholder={
                  settings?.youtube_api_key_configured
                    ? `Configured (${settings.youtube_api_key_masked}) — enter new key to replace`
                    : 'AIzaSy...'
                }
                description="Enables 1-minute batched videos.list live pulse (1 unit per 50 videos)."
              />

              <TextInput
                label="External Queue Feed Source"
                isOptional
                size="sm"
                value={queueSource}
                onChange={setQueueSource}
                placeholder="queue/feed.json or https://example.com/queue.json"
                description="Local JSON files must live in ./data/queue/. Leave blank to disable."
              />
            </div>

            <div className="bys-form-grid-4">
              <NumberInput
                label="Live Pulse (API, sec)"
                size="sm"
                isIntegerOnly
                value={apiInterval}
                onChange={setApiInterval}
                min={30}
                max={3600}
                description="Videos ≤ 24h old"
              />
              <NumberInput
                label="Live Pulse (Studio, sec)"
                size="sm"
                isIntegerOnly
                value={studioInterval}
                onChange={setStudioInterval}
                min={60}
                max={3600}
                description="Default 150s (+jitter)"
              />
              <NumberInput
                label="Deep Studio (min)"
                size="sm"
                isIntegerOnly
                value={deepInterval}
                onChange={setDeepInterval}
                min={5}
                max={720}
                description="Videos ≤ 48h (VVSA/CTR)"
              />
              <NumberInput
                label="Historical Sync (min)"
                size="sm"
                isIntegerOnly
                value={histInterval}
                onChange={setHistInterval}
                min={30}
                max={2880}
                description="Videos > 48h (default 360m)"
              />
            </div>

            <div className="bys-form-grid-4">
              <NumberInput
                label="Breakout Threshold (× median)"
                size="sm"
                value={breakoutTh}
                onChange={setBreakoutTh}
                min={1.1}
                max={10}
                step={0.1}
              />
              <NumberInput
                label="Flatlined Threshold (× median)"
                size="sm"
                value={flatlinedTh}
                onChange={setFlatlinedTh}
                min={0.05}
                max={0.95}
                step={0.05}
              />
              <NumberInput
                label="Min Views for Rate Metrics"
                size="sm"
                isIntegerOnly
                value={minRateViews}
                onChange={setMinRateViews}
                min={0}
                max={100000}
                step={25}
                description="Exclude below count from averages (0 = all)"
              />
              <Selector
                label="Default Channel on Load"
                size="sm"
                value={effectiveDefaultSelectValue}
                onChange={(val) => {
                  if (!val || val === '__auto__') {
                    setDefaultChannelId('');
                  } else {
                    setDefaultChannelId(val);
                  }
                }}
                options={defaultChannelOptions}
                description="Selected automatically on dashboard load"
              />
            </div>

            <div className="bys-form-grid-4">
              <TextInput
                label="Show Videos Published After"
                size="sm"
                placeholder="YYYY-MM-DD"
                value={minPublishedDate}
                onChange={setMinPublishedDate}
                description="Hide older videos across views & analytics (clear to show all)"
              />
            </div>
          </VStack>
        </form>
      </Card>

      {/* Recent Sync Activity */}
      <Card padding={0}>
        <VStack gap={0}>
          <div style={{ padding: '18px 20px 12px' }}>
            <Heading level={3} weight="semibold">
              Recent Sync Activity
            </Heading>
          </div>
          <Table<SyncRunRow>
            data={recentRuns}
            columns={syncRunColumns}
            idKey="id"
            density="balanced"
            dividers="rows"
            emptyState={<EmptyState isCompact title="No sync runs recorded yet" />}
          />
        </VStack>
      </Card>
      <AlertDialog
        isOpen={Boolean(pendingDeleteChannel)}
        onOpenChange={(open) => {
          if (!open && !deletingChannelId) setPendingDeleteChannel(null);
        }}
        title={pendingDeleteChannel ? `Remove "${pendingDeleteChannel.name}"?` : 'Remove channel?'}
        description="This deletes the channel, its local video metrics, snapshots, experiment tags, creator notes, cached comments, and stored session cookies. This action cannot be undone."
        cancelLabel="Cancel"
        actionLabel="Remove Channel"
        actionVariant="destructive"
        isActionLoading={Boolean(deletingChannelId)}
        onAction={handleConfirmDeleteChannel}
      />
    </VStack>
  );
};
