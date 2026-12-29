import React, { useRef, useState } from 'react';
import {
  Banner,
  Button,
  Card,
  Code,
  Divider,
  Heading,
  HStack,
  IconButton,
  SegmentedControl,
  SegmentedControlItem,
  Text,
  TextArea,
  TextInput,
  useToast,
  VStack,
} from '../../ui';
import { Check, Copy, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { PlatformType } from '../../api/types';

interface ConnectOnboardingProps {
  onConnected: () => void;
}

export const ConnectOnboarding: React.FC<ConnectOnboardingProps> = ({ onConnected }) => {
  const qc = useQueryClient();
  const showToast = useToast();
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
  const [cookieHandle, setCookieHandle] = useState('');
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
      : cookiePlatform === 'instagram'
        ? '.venv/bin/python -m backend.cli instagram-login --account my-instagram'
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
      showToast({
        type: 'info',
        body: `${summary}${warnSuffix}`,
        autoHideDuration: 6000,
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
        handle:
          cookiePlatform === 'instagram' || cookiePlatform === 'tiktok'
            ? cookieHandle.trim() || undefined
            : undefined,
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
    <VStack gap={6} maxWidth={1120} style={{ margin: '0 auto', width: '100%' }}>
      <VStack gap={1}>
        <Heading level={1}>Connect a Channel</Heading>
        <Text type="supporting" color="secondary">
          Choose any data source below to populate your workspace. All SQLite snapshots, Studio
          sessions, and CSV imports stay strictly inside your local <Code>./data/</Code> directory.
        </Text>
      </VStack>

      <div className="bys-grid-3">
        {/* Option 1: CSV / ZIP */}
        <Card padding={5} height="100%">
          <VStack gap={4} height="100%">
            <VStack gap={1}>
              <Heading level={3} weight="semibold">
                Studio CSV / ZIP Import
              </Heading>
              <Text type="supporting" color="secondary" size="sm">
                Fastest zero-auth start. Export from YouTube Studio Analytics (ZIP or{' '}
                <Code>Table data.csv</Code>, <Code>Totals.csv</Code>, <Code>Chart data.csv</Code>).
              </Text>
            </VStack>

            <TextInput
              label="Channel Name"
              size="sm"
              placeholder="Channel name"
              value={csvChannelName}
              onChange={setCsvChannelName}
            />

            <div style={{ marginTop: 'auto' }}>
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
                className="bys-dropzone"
                data-active={csvDragActive}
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
              >
                <Upload size={18} color="var(--color-icon-secondary)" />
                <Text size="sm" weight="medium">
                  {csvBusy ? 'Importing Studio files…' : 'Drop CSV / ZIP or click to browse'}
                </Text>
                <Text type="supporting" color="secondary" size="xsm">
                  Deduplicated upserts · Instant KPIs &amp; VVSA
                </Text>
              </button>
            </div>

            {csvError && <Banner status="error" role="alert" title={csvError} />}
            {csvSuccess && <Banner status="success" title={csvSuccess} />}
          </VStack>
        </Card>

        {/* Option 2: Studio Session */}
        <Card padding={5} height="100%">
          <VStack gap={3} height="100%">
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <Heading level={3} weight="semibold">
                Studio Session
              </Heading>
              <SegmentedControl
                label="Select platform for session"
                size="sm"
                value={cookiePlatform}
                onChange={(val) => setCookiePlatform(val as PlatformType)}
              >
                <SegmentedControlItem value="youtube" label="YT" />
                <SegmentedControlItem value="tiktok" label="TikTok" />
                <SegmentedControlItem value="instagram" label="IG" />
              </SegmentedControl>
            </HStack>

            <Text type="supporting" color="secondary" size="sm">
              Connect YouTube Studio, TikTok Studio, or Instagram sessions via local Chrome login or imported cookie JSON.
            </Text>

            <div className="bys-code-block">
              <span style={{ overflowX: 'auto', whiteSpace: 'nowrap' }}>{cliCommand}</span>
              <IconButton
                size="sm"
                variant="ghost"
                label="Copy login CLI command"
                icon={copiedCli ? <Check size={14} color="var(--color-icon-success)" /> : <Copy size={14} />}
                onClick={handleCopyCli}
              />
            </div>

            <Divider />

            <VStack gap={3}>
              <TextInput
                label="Account / Channel Label"
                size="sm"
                placeholder="Channel name"
                value={cookieAccount}
                onChange={setCookieAccount}
              />
              {(cookiePlatform === 'instagram' || cookiePlatform === 'tiktok') && (
                <TextInput
                  label="Handle"
                  isOptional
                  size="sm"
                  placeholder="@username"
                  value={cookieHandle}
                  onChange={setCookieHandle}
                />
              )}
              {cookiePlatform === 'youtube' && (
                <TextInput
                  label="YouTube Channel ID"
                  isOptional
                  size="sm"
                  placeholder="UC..."
                  value={cookieYtId}
                  onChange={setCookieYtId}
                />
              )}
              <TextArea
                label="storage_state.json or Cookie Array"
                rows={3}
                placeholder={
                  cookiePlatform === 'instagram'
                    ? '[{"name": "sessionid", "value": "...", "domain": ".instagram.com"}]'
                    : cookiePlatform === 'tiktok'
                      ? '[{"name": "sessionid", "value": "...", "domain": ".tiktok.com"}]'
                      : '[{"name": "SAPISID", "value": "...", "domain": ".youtube.com"}]'
                }
                value={cookieRaw}
                onChange={setCookieRaw}
              />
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
              <HStack gap={2}>
                <Button
                  variant="secondary"
                  size="sm"
                  width="50%"
                  label="Load JSON"
                  onClick={() => cookieFileRef.current?.click()}
                />
                <Button
                  variant="primary"
                  size="sm"
                  width="50%"
                  label={cookieBusy ? 'Saving…' : 'Save Session'}
                  isLoading={cookieBusy}
                  onClick={handleImportCookies}
                />
              </HStack>
            </VStack>

            {cookieError && <Banner status="error" role="alert" title={cookieError} />}
          </VStack>
        </Card>

        {/* Option 3: YouTube Data API v3 */}
        <Card padding={5} height="100%">
          <VStack gap={4} height="100%">
            <VStack gap={1}>
              <Heading level={3} weight="semibold">
                YouTube Data API v3
              </Heading>
              <Text type="supporting" color="secondary" size="sm">
                Optional zero-risk polling every minute for live views, likes, and comments using
                batched <Code>videos.list</Code> (1 quota unit per 50 videos).
              </Text>
            </VStack>

            <VStack gap={3}>
              <TextInput
                label="YouTube Channel ID or @handle"
                size="sm"
                placeholder="@handle or UC..."
                value={apiChannelId}
                onChange={setApiChannelId}
              />
              <TextInput
                label="Google Cloud API Key"
                type="password"
                size="sm"
                placeholder="API key"
                description="Stored locally in SQLite."
                value={apiKey}
                onChange={setApiKey}
              />
              <Button
                variant="primary"
                size="sm"
                width="100%"
                label={apiBusy ? 'Connecting…' : 'Connect via API'}
                isLoading={apiBusy}
                onClick={handleConnectApi}
              />
            </VStack>

            {apiError && <Banner status="error" role="alert" title={apiError} />}
          </VStack>
        </Card>
      </div>
    </VStack>
  );
};
