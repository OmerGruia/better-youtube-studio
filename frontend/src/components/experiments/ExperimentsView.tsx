import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FlaskConical, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { GlassButton } from '@/components/liquid-glass/glass-button';
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogTitle,
} from '@/components/liquid-glass/glass-dialog';
import { GlassSelect } from '@/components/liquid-glass/glass-select';
import { GlassTabs } from '@/components/liquid-glass/glass-tabs';
import {
  EmptyState,
  SectionHeader,
  SkeletonPanel,
  StatusBadge,
  SurfacePanel,
  useAppToast,
} from '@/components/ui';
import { api } from '../../api/client';
import type { ContentFilter, ExperimentVariant, ExperimentsResponse } from '../../api/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import {
  formatCompactNumber,
  formatOutlier,
  formatPercent,
} from '../../utils/format';
import { METRIC_TOOLTIPS } from '../../utils/metrics';

interface ExperimentsViewProps {
  data?: ExperimentsResponse;
  loading: boolean;
  selectedKey?: string;
  onSelectKey: (key: string) => void;
  contentType: ContentFilter;
}

const SAMPLE_JSON_PLACEHOLDER = `[
  {
    "video_id": "YOUR_VIDEO_ID",
    "tags": {
      "framing": "tight_closeup",
      "cold_open": "visual_hook",
      "music": "dark_synth",
      "publish_hour": "18:00"
    }
  }
]`;

const FROSTED_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--lg-surface-elevated)',
  backdropFilter: 'blur(16px)',
  WebkitBackdropFilter: 'blur(16px)',
  border: '1px solid var(--lg-border)',
  borderRadius: '12px',
  color: 'var(--lg-text-primary)',
  fontSize: '12px',
  boxShadow: '0 10px 28px rgba(0, 0, 0, 0.16)',
};

const FROSTED_TOOLTIP_ITEM_STYLE: React.CSSProperties = {
  color: 'var(--lg-text-primary)',
  fontSize: '12px',
};

const FROSTED_TOOLTIP_LABEL_STYLE: React.CSSProperties = {
  color: 'var(--lg-text-secondary)',
  fontWeight: 600,
  marginBottom: '2px',
};

export const ExperimentsView: React.FC<ExperimentsViewProps> = ({
  data,
  loading,
  selectedKey,
  onSelectKey,
  contentType,
}) => {
  const qc = useQueryClient();
  const { notify } = useAppToast();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [showImport, setShowImport] = useState(false);
  const [bulkJson, setBulkJson] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const keys = data?.available_keys ?? [];
  const activeKey =
    selectedKey && keys.includes(selectedKey) ? selectedKey : (data?.selected_key ?? undefined);
  const variants: ExperimentVariant[] = data?.variants ?? [];
  const minRateViews = data?.min_views_for_rate_metrics ?? 100;

  const handleBulkIngest = async () => {
    setErrorMsg(null);
    if (!bulkJson.trim()) return;
    setBusy(true);
    try {
      const parsed = JSON.parse(bulkJson);
      const items = Array.isArray(parsed) ? parsed : parsed?.items;
      if (!Array.isArray(items)) {
        throw new Error('JSON must be an array of {video_id, tags} objects or {items: [...]}');
      }
      const res = await api.ingestBulkMetadata(items);
      notify({
        tone: 'success',
        title: `Updated tags on ${res.updated} video(s)`,
        description: res.skipped.length
          ? `Skipped ${res.skipped.length} unknown video ID(s).`
          : undefined,
      });
      setBulkJson('');
      setShowImport(false);
      qc.invalidateQueries({ queryKey: ['experiments'] });
      qc.invalidateQueries({ queryKey: ['videos'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse or ingest JSON');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="hidden md:block text-[22px] font-semibold tracking-[-0.025em] text-[var(--lg-text-primary)]">
            Experiments
          </h1>
          <p className="text-[12.5px] text-[var(--lg-text-secondary)] tabular-nums">
            {data?.tagged_video_count ?? 0} tagged
            {minRateViews > 0 ? ` · ≥${formatCompactNumber(minRateViews)} views` : ''}
          </p>
        </div>

        <GlassButton
          size="sm"
          icon={<Upload size={14} />}
          onClick={() => {
            setErrorMsg(null);
            setShowImport(true);
          }}
        >
          Bulk Import Tags
        </GlassButton>
      </div>

      {loading && !data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SkeletonPanel lines={5} />
            <SkeletonPanel lines={5} />
          </div>
          <SkeletonPanel lines={5} />
        </div>
      ) : keys.length === 0 ? (
        <SurfacePanel padding="lg">
          <EmptyState
            icon={<FlaskConical size={22} />}
            title="No tags yet"
            description="Tag videos in the drawer or import JSON."
            action={
              <GlassButton
                size="sm"
                onClick={() => {
                  setErrorMsg(null);
                  setShowImport(true);
                }}
              >
                Import JSON
              </GlassButton>
            }
          />
        </SurfacePanel>
      ) : (
        <div className="space-y-5">
          {/* Dimension Selector */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)]">
              Dimension
            </span>
            {keys.length <= 5 ? (
              <GlassTabs
                aria-label="Experiment dimension"
                size="sm"
                value={activeKey ?? null}
                onValueChange={(val) => onSelectKey(val)}
                options={keys.map((key) => ({ value: key, label: key }))}
              />
            ) : (
              <GlassSelect
                label={<span className="sr-only">Experiment dimension</span>}
                value={activeKey ?? null}
                onValueChange={(val) => {
                  if (val) onSelectKey(val);
                }}
                options={keys.map((key) => ({ value: key, label: key }))}
                className="w-56! gap-0! [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:truncate [&_[data-glass-host]]:gap-1.5"
              />
            )}
          </div>

          {/* Side-by-Side Comparison Charts */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SurfacePanel padding="md">
              <div className="space-y-4">
                <SectionHeader
                  title={`Avg & Median Views by ${activeKey ?? ''}`}
                  subtitle="Side-by-side reach comparison across tag variants"
                />
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={variants} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="var(--lg-border)" vertical={false} />
                      <XAxis
                        dataKey="tag_value"
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 12 }}
                        axisLine={{ stroke: 'var(--lg-border)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => formatCompactNumber(Number(v))}
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={50}
                      />
                      <RechartsTooltip
                        contentStyle={FROSTED_TOOLTIP_STYLE}
                        itemStyle={FROSTED_TOOLTIP_ITEM_STYLE}
                        labelStyle={FROSTED_TOOLTIP_LABEL_STYLE}
                        cursor={{ fill: 'rgba(142, 142, 147, 0.10)' }}
                        formatter={(val: number, name: string) => [formatCompactNumber(val), name]}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: 12 }}
                        formatter={(value) => (
                          <span style={{ color: 'var(--lg-text-secondary)' }}>{value}</span>
                        )}
                      />
                      <Bar
                        dataKey="avg_views"
                        name="Avg Views"
                        fill="var(--lg-accent)"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                      <Bar
                        dataKey="median_views"
                        name="Median Views"
                        fill="rgba(142, 142, 147, 0.48)"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </SurfacePanel>

            <SurfacePanel padding="md">
              <div className="space-y-4">
                <SectionHeader
                  title={`Retention & Hook Rate by ${activeKey ?? ''}`}
                  subtitle={
                    contentType === 'long_form'
                      ? 'Retention and CTR across variants'
                      : 'VVSA (Viewed %) and Retention across variants'
                  }
                />
                <div className="h-[250px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={variants} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="var(--lg-border)" vertical={false} />
                      <XAxis
                        dataKey="tag_value"
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 12 }}
                        axisLine={{ stroke: 'var(--lg-border)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fill: 'var(--lg-text-secondary)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                      />
                      <RechartsTooltip
                        contentStyle={FROSTED_TOOLTIP_STYLE}
                        itemStyle={FROSTED_TOOLTIP_ITEM_STYLE}
                        labelStyle={FROSTED_TOOLTIP_LABEL_STYLE}
                        cursor={{ fill: 'rgba(142, 142, 147, 0.10)' }}
                        formatter={(val: number, name: string) => [`${val.toFixed(1)}%`, name]}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: 12 }}
                        formatter={(value) => (
                          <span style={{ color: 'var(--lg-text-secondary)' }}>{value}</span>
                        )}
                      />
                      {contentType !== 'long_form' && (
                        <>
                          <ReferenceLine
                            y={65}
                            stroke="#10B981"
                            strokeDasharray="4 4"
                            strokeOpacity={0.6}
                            label={{
                              value: '65% VVSA',
                              fill: '#10B981',
                              fontSize: 10,
                              position: 'insideTopRight',
                            }}
                          />
                          <ReferenceLine
                            y={90}
                            stroke="var(--lg-text-secondary)"
                            strokeDasharray="4 4"
                            strokeOpacity={0.6}
                            label={{
                              value: '90% Ret',
                              fill: 'var(--lg-text-secondary)',
                              fontSize: 10,
                              position: 'insideTopLeft',
                            }}
                          />
                        </>
                      )}
                      {contentType !== 'long_form' && (
                        <Bar
                          dataKey="avg_viewed_pct"
                          name="Avg VVSA %"
                          fill="#10B981"
                          radius={[4, 4, 0, 0]}
                          isAnimationActive={!prefersReducedMotion}
                          animationDuration={320}
                          animationEasing="ease-out"
                        />
                      )}
                      <Bar
                        dataKey="avg_pct_viewed"
                        name="Avg Retention %"
                        fill="var(--lg-accent)"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                      {contentType === 'long_form' && (
                        <Bar
                          dataKey="avg_ctr_pct"
                          name="Avg CTR %"
                          fill="rgba(142, 142, 147, 0.48)"
                          radius={[4, 4, 0, 0]}
                          isAnimationActive={!prefersReducedMotion}
                          animationDuration={320}
                          animationEasing="ease-out"
                        />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </SurfacePanel>
          </div>

          {/* Breakdown Table */}
          <SurfacePanel padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--lg-border)] bg-black/[0.02] dark:bg-white/[0.02]">
                    <th className="px-4 py-3 text-left text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                      Variant ({activeKey ?? ''})
                    </th>
                    <th className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                      Videos (n)
                    </th>
                    <th className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                      Avg Views
                    </th>
                    <th className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap">
                      Median Views
                    </th>
                    <th
                      title={METRIC_TOOLTIPS.vvsa}
                      className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap"
                    >
                      <span className="border-b border-dotted border-[var(--lg-text-muted)] cursor-help">
                        Avg VVSA
                      </span>
                    </th>
                    <th
                      title={METRIC_TOOLTIPS.avgPctViewed}
                      className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap"
                    >
                      <span className="border-b border-dotted border-[var(--lg-text-muted)] cursor-help">
                        Avg Retention
                      </span>
                    </th>
                    <th
                      title={METRIC_TOOLTIPS.ctr}
                      className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap"
                    >
                      <span className="border-b border-dotted border-[var(--lg-text-muted)] cursor-help">
                        Avg CTR
                      </span>
                    </th>
                    <th
                      title={METRIC_TOOLTIPS.outlier}
                      className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap"
                    >
                      <span className="border-b border-dotted border-[var(--lg-text-muted)] cursor-help">
                        Avg Outlier
                      </span>
                    </th>
                    <th
                      title={METRIC_TOOLTIPS.likesPerView}
                      className="px-4 py-3 text-right text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[var(--lg-text-secondary)] whitespace-nowrap"
                    >
                      <span className="border-b border-dotted border-[var(--lg-text-muted)] cursor-help">
                        Likes / View
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--lg-border)]">
                  {variants.map((v) => {
                    const vvsaHit = (v.avg_viewed_pct ?? 0) >= 65;
                    const retHit = (v.avg_pct_viewed ?? 0) >= 90;
                    const showQualified =
                      v.qualified_video_count !== undefined &&
                      v.qualified_video_count < v.video_count &&
                      minRateViews > 0;

                    return (
                      <tr
                        key={v.tag_value}
                        className="transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                      >
                        <td className="px-4 py-3 align-middle">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-semibold text-[var(--lg-text-primary)]">
                              {v.tag_value}
                            </span>
                            {v.video_count < 10 ? (
                              <StatusBadge
                                tone="warning"
                                title="Under 10 videos — collect more samples before locking in this variant."
                              >
                                Low n
                              </StatusBadge>
                            ) : null}
                          </div>
                        </td>
                        <td
                          className="px-4 py-3 text-right align-middle text-[13px] text-[var(--lg-text-primary)] tabular-nums"
                          title={
                            showQualified
                              ? `${v.qualified_video_count} of ${v.video_count} videos have ≥${formatCompactNumber(minRateViews)} views (used for rate metrics).`
                              : undefined
                          }
                        >
                          {v.video_count}
                          {showQualified ? (
                            <span className="ml-1 text-[11.5px] text-[var(--lg-text-secondary)]">
                              ({v.qualified_video_count})
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right align-middle text-[13px] font-semibold text-[var(--lg-text-primary)] tabular-nums">
                          {formatCompactNumber(v.avg_views)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle text-[13px] text-[var(--lg-text-primary)] tabular-nums">
                          {formatCompactNumber(v.median_views)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right align-middle text-[13px] tabular-nums ${
                            vvsaHit
                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                              : 'text-[var(--lg-text-secondary)]'
                          }`}
                        >
                          {formatPercent(v.avg_viewed_pct)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right align-middle text-[13px] tabular-nums ${
                            retHit
                              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                              : 'text-[var(--lg-text-primary)]'
                          }`}
                        >
                          {formatPercent(v.avg_pct_viewed)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle text-[13px] text-[var(--lg-text-secondary)] tabular-nums">
                          {formatPercent(v.avg_ctr_pct)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle text-[13px] text-[var(--lg-text-primary)] tabular-nums">
                          {formatOutlier(v.avg_outlier_score)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle text-[13px] text-[var(--lg-text-secondary)] tabular-nums">
                          {formatPercent(v.avg_likes_per_view_pct)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </SurfacePanel>
        </div>
      )}

      {/* Bulk Import Tags Modal */}
      <GlassDialog
        open={showImport}
        onOpenChange={(open) => {
          if (!busy) setShowImport(open);
        }}
      >
        <GlassDialogContent className="w-[min(92vw,36rem)]">
          <GlassDialogTitle>Ingest Video Tags</GlassDialogTitle>
          <GlassDialogDescription>
            Paste a JSON array of{' '}
            <code className="rounded bg-black/[0.06] px-1.5 py-0.5 font-mono text-[11.5px] dark:bg-white/[0.1]">
              {'{ video_id, tags }'}
            </code>{' '}
            objects, or push programmatically via{' '}
            <code className="rounded bg-black/[0.06] px-1.5 py-0.5 font-mono text-[11.5px] dark:bg-white/[0.1]">
              POST /api/metadata
            </code>
            .
          </GlassDialogDescription>

          <div className="mt-4 space-y-3">
            <textarea
              aria-label="Tags JSON payload"
              rows={7}
              placeholder={SAMPLE_JSON_PLACEHOLDER}
              value={bulkJson}
              onChange={(e) => setBulkJson(e.target.value)}
              className="w-full rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-3 font-mono text-[12px] text-[var(--lg-text-primary)] placeholder:text-[var(--lg-text-muted)] backdrop-blur-md focus:border-[var(--lg-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--lg-accent)]/25"
            />
            {errorMsg ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-[12.5px] text-rose-700 dark:text-rose-300"
              >
                {errorMsg}
              </div>
            ) : null}
          </div>

          <GlassDialogFooter className="mt-5 flex items-center justify-end gap-2">
            <GlassDialogClose disabled={busy}>Cancel</GlassDialogClose>
            <GlassButton
              material="tinted"
              size="md"
              disabled={busy || !bulkJson.trim()}
              onClick={handleBulkIngest}
              className="bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-950"
            >
              {busy ? 'Importing…' : 'Import Tags'}
            </GlassButton>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </div>
  );
};
