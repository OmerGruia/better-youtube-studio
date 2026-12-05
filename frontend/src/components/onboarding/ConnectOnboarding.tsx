import React, { useRef, useState } from 'react';
import { Check, Copy, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import { Input, SurfacePanel, useAppToast } from '@/components/ui';
import { api } from '../../api/client';
import type { PlatformType } from '../../api/types';

interface ConnectOnboardingProps {
  onConnected: () => void;
}

export const ConnectOnboarding: React.FC<ConnectOnboardingProps> = ({ onConnected }) => {
  const qc = useQueryClient();
  const { notify } = useAppToast();
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const cookieFileRef = useRef<HTMLInputElement | null>(null);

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
      ? '.venv/bin/python -m backend.cli tiktok-login --account my-tiktok'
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
      const summary = `Imported ${res.videos_upserted} video(s) and ${res.daily_rows_upserted} daily row(s) from ${res.files_processed.join(', ')}.`;
      const warnSuffix = res.warnings.length > 0 ? ` Warnings: ${res.warnings.join(' · ')}` : '';
      setCsvSuccess(`${summary}${warnSuffix}`);
      notify({
        tone: 'info',
        title: 'CSV import complete',
        description: `${summary}${warnSuffix}`,
      });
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
      notify({
        tone: 'success',
        title: `Connected ${cookieAccount.trim()}`,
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
      notify({
        tone: 'success',
        title: 'YouTube API channel connected',
      });
      await refreshAll();
    } catch (err) {
      setApiError(err instanceof Error ? err.message : 'Failed to connect API channel');
    } finally {
      setApiBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="space-y-1">
        <h1 className="hidden md:block text-[22px] font-semibold tracking-[-0.025em] text-[var(--lg-text-primary)]">
          Connect a Channel
        </h1>
        <p className="text-[13.5px] leading-relaxed text-[var(--lg-text-secondary)]">
          Choose any data source below to populate your workspace. All SQLite snapshots, Studio
          sessions, and CSV imports stay strictly inside your local{' '}
          <code className="rounded bg-black/[0.06] px-1.5 py-0.5 font-mono text-[12px] dark:bg-white/[0.1]">
            ./data/
          </code>{' '}
          directory.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Option 1: CSV / ZIP */}
        <SurfacePanel padding="md" className="flex h-full flex-col gap-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--lg-text-primary)]">
              Studio CSV / ZIP Import
            </h2>
            <p className="text-[12.5px] leading-relaxed text-[var(--lg-text-secondary)]">
              Fastest zero-auth start. Export from YouTube Studio Analytics (ZIP or{' '}
              <code className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[11px] dark:bg-white/[0.1]">
                Table data.csv
              </code>
              ,{' '}
              <code className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[11px] dark:bg-white/[0.1]">
                Totals.csv
              </code>
              ,{' '}
              <code className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[11px] dark:bg-white/[0.1]">
                Chart data.csv
              </code>
              ).
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="csv-channel-name"
              className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
            >
              Channel Name
            </label>
            <Input
              id="csv-channel-name"
              placeholder="Channel name"
              value={csvChannelName}
              onChange={(e) => setCsvChannelName(e.target.value)}
            />
          </div>

          <div className="mt-auto">
            <input
              ref={csvInputRef}
              type="file"
              multiple
              accept=".csv,.zip"
              hidden
              onChange={(e) => {
                handleCsvFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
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
              className={`flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed px-4 py-7 text-center transition-colors ${
                csvDragActive
                  ? 'border-[var(--lg-accent)] bg-black/[0.05] dark:bg-white/[0.08]'
                  : 'border-[var(--lg-border)] bg-black/[0.02] hover:bg-black/[0.04] dark:bg-white/[0.03] dark:hover:bg-white/[0.06]'
              }`}
            >
              <Upload size={18} className="text-[var(--lg-text-secondary)]" />
              <span className="text-[13px] font-medium text-[var(--lg-text-primary)]">
                {csvBusy ? 'Importing Studio files…' : 'Drop CSV / ZIP or click to browse'}
              </span>
              <span className="text-[11.5px] text-[var(--lg-text-secondary)]">
                Deduplicated upserts · Instant KPIs &amp; VVSA
              </span>
            </button>
          </div>

          {csvError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-700 dark:text-rose-300"
            >
              {csvError}
            </div>
          ) : null}
          {csvSuccess ? (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-[12.5px] text-emerald-700 dark:text-emerald-300">
              {csvSuccess}
            </div>
          ) : null}
        </SurfacePanel>

        {/* Option 2: Studio Session */}
        <SurfacePanel padding="md" className="flex h-full flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--lg-text-primary)]">
              Studio Session
            </h2>
            <GlassTabs
              aria-label="Select platform for session"
              size="sm"
              value={cookiePlatform}
              onValueChange={(val) => setCookiePlatform(val as PlatformType)}
              options={[
                { value: 'youtube', label: 'YT' },
                { value: 'tiktok', label: 'TikTok' },
              ]}
            />
          </div>

          <p className="text-[12.5px] leading-relaxed text-[var(--lg-text-secondary)]">
            Connect YouTube Studio or TikTok Studio sessions via local Chrome login or imported cookie JSON.
          </p>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--lg-border)] bg-black/[0.04] px-3 py-2 dark:bg-white/[0.05]">
            <code className="overflow-x-auto whitespace-nowrap font-mono text-[11.5px] text-[var(--lg-text-primary)]">
              {cliCommand}
            </code>
            <button
              type="button"
              aria-label="Copy login CLI command"
              onClick={handleCopyCli}
              className="shrink-0 cursor-pointer rounded-lg p-1.5 text-[var(--lg-text-secondary)] transition-colors hover:bg-black/[0.06] hover:text-[var(--lg-text-primary)] dark:hover:bg-white/[0.1]"
            >
              {copiedCli ? (
                <Check size={14} className="text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy size={14} />
              )}
            </button>
          </div>

          <div className="border-t border-[var(--lg-border)]" />

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="cookie-account-label"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Account / Channel Label
              </label>
              <Input
                id="cookie-account-label"
                placeholder="Channel name"
                value={cookieAccount}
                onChange={(e) => setCookieAccount(e.target.value)}
              />
            </div>

            {cookiePlatform === 'youtube' ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="cookie-yt-id"
                  className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
                >
                  YouTube Channel ID <span className="text-[var(--lg-text-muted)]">(optional)</span>
                </label>
                <Input
                  id="cookie-yt-id"
                  placeholder="UC..."
                  value={cookieYtId}
                  onChange={(e) => setCookieYtId(e.target.value)}
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label
                htmlFor="cookie-raw-json"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                storage_state.json or Cookie Array
              </label>
              <textarea
                id="cookie-raw-json"
                rows={3}
                placeholder='[{"name": "SAPISID", "value": "...", "domain": ".youtube.com"}]'
                value={cookieRaw}
                onChange={(e) => setCookieRaw(e.target.value)}
                className="w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 py-2 font-mono text-[12px] text-[var(--lg-text-primary)] placeholder:text-[var(--lg-text-muted)] backdrop-blur-md transition-[border-color,box-shadow] focus:border-[var(--lg-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--lg-accent)]/25"
              />
            </div>

            <input
              ref={cookieFileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                handleCookieFileRead(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <div className="flex items-center gap-2 pt-1">
              <GlassButton
                size="sm"
                className="flex-1"
                onClick={() => cookieFileRef.current?.click()}
              >
                Load JSON
              </GlassButton>
              <GlassButton
                material="tinted"
                size="sm"
                disabled={cookieBusy}
                onClick={handleImportCookies}
                className="flex-1 bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
              >
                {cookieBusy ? 'Saving…' : 'Save Session'}
              </GlassButton>
            </div>
          </div>

          {cookieError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-700 dark:text-rose-300"
            >
              {cookieError}
            </div>
          ) : null}
        </SurfacePanel>

        {/* Option 3: YouTube Data API v3 */}
        <SurfacePanel padding="md" className="flex h-full flex-col gap-4">
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--lg-text-primary)]">
              YouTube Data API v3
            </h2>
            <p className="text-[12.5px] leading-relaxed text-[var(--lg-text-secondary)]">
              Optional zero-risk polling every minute for live views, likes, and comments using
              batched{' '}
              <code className="rounded bg-black/[0.06] px-1 py-0.5 font-mono text-[11px] dark:bg-white/[0.1]">
                videos.list
              </code>{' '}
              (1 quota unit per 50 videos).
            </p>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="api-channel-id"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                YouTube Channel ID or @handle
              </label>
              <Input
                id="api-channel-id"
                placeholder="@handle or UC..."
                value={apiChannelId}
                onChange={(e) => setApiChannelId(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="api-key-input"
                className="block text-[12px] font-medium text-[var(--lg-text-secondary)]"
              >
                Google Cloud API Key
              </label>
              <Input
                id="api-key-input"
                type="password"
                placeholder="API key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <p className="text-[11.5px] text-[var(--lg-text-muted)]">
                Stored locally in SQLite.
              </p>
            </div>

            <div className="pt-1">
              <GlassButton
                material="tinted"
                size="sm"
                disabled={apiBusy}
                onClick={handleConnectApi}
                className="w-full bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
              >
                {apiBusy ? 'Connecting…' : 'Connect via API'}
              </GlassButton>
            </div>
          </div>

          {apiError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-700 dark:text-rose-300"
            >
              {apiError}
            </div>
          ) : null}
        </SurfacePanel>
      </div>
    </div>
  );
};
