import React, { useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Tooltip } from '@astryxdesign/core/Tooltip';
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
import { api } from '../../api/client';
import type { ContentFilter, ExperimentVariant, ExperimentsResponse } from '../../api/types';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import {
  CHART_TOKENS,
  RECHARTS_TOOLTIP_ITEM_STYLE,
  RECHARTS_TOOLTIP_LABEL_STYLE,
  RECHARTS_TOOLTIP_STYLE,
} from '../../theme';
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

type VariantRow = ExperimentVariant & Record<string, unknown>;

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

export const ExperimentsView: React.FC<ExperimentsViewProps> = ({
  data,
  loading,
  selectedKey,
  onSelectKey,
  contentType,
}) => {
  const qc = useQueryClient();
  const prefersReducedMotion = usePrefersReducedMotion();
  const [showImport, setShowImport] = useState(false);
  const [bulkJson, setBulkJson] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const keys = data?.available_keys ?? [];
  const activeKey =
    selectedKey && keys.includes(selectedKey) ? selectedKey : (data?.selected_key ?? undefined);
  const variants = (data?.variants ?? []) as VariantRow[];
  const minRateViews = data?.min_views_for_rate_metrics ?? 100;

  const handleBulkIngest = async () => {
    setMsg(null);
    if (!bulkJson.trim()) return;
    setBusy(true);
    try {
      const parsed = JSON.parse(bulkJson);
      const items = Array.isArray(parsed) ? parsed : parsed?.items;
      if (!Array.isArray(items)) {
        throw new Error('JSON must be an array of {video_id, tags} objects or {items: [...]}');
      }
      const res = await api.ingestBulkMetadata(items);
      setMsg({
        type: 'success',
        text: `Updated tags on ${res.updated} video(s).${res.skipped.length ? ` Skipped ${res.skipped.length} unknown video ID(s).` : ''}`,
      });
      setBulkJson('');
      qc.invalidateQueries({ queryKey: ['experiments'] });
      qc.invalidateQueries({ queryKey: ['videos'] });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to parse or ingest JSON',
      });
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<TableColumn<VariantRow>[]>(
    () => [
      {
        key: 'tag_value',
        header: `Variant (${activeKey ?? ''})`,
        width: proportional(1.6, { minWidth: 160 }),
        renderCell: (v) => (
          <HStack gap={2} vAlign="center">
            <Text size="sm" weight="semibold">
              {v.tag_value}
            </Text>
            {v.video_count < 10 && (
              <Tooltip content="Under 10 videos — collect more samples before locking in this variant.">
                <span>
                  <Badge variant="warning" label="Low n" />
                </span>
              </Tooltip>
            )}
          </HStack>
        ),
      },
      {
        key: 'video_count',
        header: 'Videos (n)',
        align: 'end',
        width: pixel(96),
        renderCell: (v) =>
          v.qualified_video_count !== undefined &&
          v.qualified_video_count < v.video_count &&
          minRateViews > 0 ? (
            <Tooltip
              content={`${v.qualified_video_count} of ${v.video_count} videos have ≥${formatCompactNumber(minRateViews)} views (used for rate metrics).`}
            >
              <span className="tabular-nums" style={{ fontSize: 13 }}>
                {v.video_count}{' '}
                <span className="bys-text-secondary" style={{ fontSize: 11.5 }}>
                  ({v.qualified_video_count})
                </span>
              </span>
            </Tooltip>
          ) : (
            <Text size="sm" hasTabularNumbers>
              {v.video_count}
            </Text>
          ),
      },
      {
        key: 'avg_views',
        header: 'Avg Views',
        align: 'end',
        width: pixel(104),
        renderCell: (v) => (
          <Text size="sm" weight="semibold" hasTabularNumbers>
            {formatCompactNumber(v.avg_views)}
          </Text>
        ),
      },
      {
        key: 'median_views',
        header: 'Median Views',
        align: 'end',
        width: pixel(112),
        renderCell: (v) => (
          <Text size="sm" hasTabularNumbers>
            {formatCompactNumber(v.median_views)}
          </Text>
        ),
      },
      {
        key: 'avg_viewed_pct',
        header: (
          <Tooltip content={METRIC_TOOLTIPS.vvsa}>
            <span className="bys-help-underline">Avg VVSA</span>
          </Tooltip>
        ),
        align: 'end',
        width: pixel(96),
        renderCell: (v) => {
          const hit = (v.avg_viewed_pct ?? 0) >= 65;
          return (
            <Text
              size="sm"
              weight={hit ? 'semibold' : 'normal'}
              hasTabularNumbers
              className={hit ? 'bys-text-success' : 'bys-text-secondary'}
            >
              {formatPercent(v.avg_viewed_pct)}
            </Text>
          );
        },
      },
      {
        key: 'avg_pct_viewed',
        header: (
          <Tooltip content={METRIC_TOOLTIPS.avgPctViewed}>
            <span className="bys-help-underline">Avg Retention</span>
          </Tooltip>
        ),
        align: 'end',
        width: pixel(110),
        renderCell: (v) => {
          const hit = (v.avg_pct_viewed ?? 0) >= 90;
          return (
            <Text
              size="sm"
              weight={hit ? 'semibold' : 'normal'}
              hasTabularNumbers
              className={hit ? 'bys-text-success' : undefined}
            >
              {formatPercent(v.avg_pct_viewed)}
            </Text>
          );
        },
      },
      {
        key: 'avg_ctr_pct',
        header: (
          <Tooltip content={METRIC_TOOLTIPS.ctr}>
            <span className="bys-help-underline">Avg CTR</span>
          </Tooltip>
        ),
        align: 'end',
        width: pixel(88),
        renderCell: (v) => (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {formatPercent(v.avg_ctr_pct)}
          </Text>
        ),
      },
      {
        key: 'avg_outlier_score',
        header: (
          <Tooltip content={METRIC_TOOLTIPS.outlier}>
            <span className="bys-help-underline">Avg Outlier</span>
          </Tooltip>
        ),
        align: 'end',
        width: pixel(96),
        renderCell: (v) => (
          <Text size="sm" hasTabularNumbers>
            {formatOutlier(v.avg_outlier_score)}
          </Text>
        ),
      },
      {
        key: 'avg_likes_per_view_pct',
        header: (
          <Tooltip content={METRIC_TOOLTIPS.likesPerView}>
            <span className="bys-help-underline">Likes / View</span>
          </Tooltip>
        ),
        align: 'end',
        width: pixel(96),
        renderCell: (v) => (
          <Text size="sm" color="secondary" hasTabularNumbers>
            {formatPercent(v.avg_likes_per_view_pct)}
          </Text>
        ),
      },
    ],
    [activeKey, minRateViews],
  );

  return (
    <VStack gap={5}>
      <div className="bys-page-header">
        <VStack gap={0.5}>
          <Heading level={1}>Experiments</Heading>
          <Text type="supporting" color="secondary" hasTabularNumbers>
            {data?.tagged_video_count ?? 0} tagged
            {minRateViews > 0 ? ` · ≥${formatCompactNumber(minRateViews)} views` : ''}
          </Text>
        </VStack>

        <Button
          variant="secondary"
          size="sm"
          icon={<Upload size={14} />}
          label={showImport ? 'Hide JSON Importer' : 'Bulk Import Tags'}
          onClick={() => setShowImport((prev) => !prev)}
        />
      </div>

      {showImport && (
        <Card padding={5}>
          <VStack gap={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={3} weight="semibold">
                Ingest Video Tags
              </Heading>
              <Code>POST /api/metadata</Code>
            </HStack>
            <TextArea
              label="Tags JSON payload"
              isLabelHidden
              rows={6}
              placeholder={SAMPLE_JSON_PLACEHOLDER}
              value={bulkJson}
              onChange={setBulkJson}
            />
            <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
              <Text type="supporting" color="secondary" size="xsm">
                You can also push tags programmatically from external pipelines using POST /api/metadata.
              </Text>
              <Button
                variant="primary"
                size="sm"
                label={busy ? 'Importing…' : 'Import Tags'}
                isLoading={busy}
                isDisabled={!bulkJson.trim()}
                onClick={handleBulkIngest}
              />
            </HStack>
            {msg && (
              <Banner
                status={msg.type}
                role={msg.type === 'error' ? 'alert' : undefined}
                title={msg.text}
                isDismissable
                onDismiss={() => setMsg(null)}
              />
            )}
          </VStack>
        </Card>
      )}

      {loading && !data ? (
        <VStack gap={4}>
          <div className="bys-grid-2">
            <Skeleton height={290} />
            <Skeleton height={290} />
          </div>
          <Skeleton height={220} />
        </VStack>
      ) : keys.length === 0 ? (
        <Card padding={6}>
          <EmptyState
            icon={<FlaskConical size={24} />}
            title="No tags yet"
            description="Tag videos in the drawer or import JSON."
            actions={
              <Button
                variant="secondary"
                size="sm"
                label="Import JSON"
                onClick={() => setShowImport(true)}
              />
            }
          />
        </Card>
      ) : (
        <VStack gap={5}>
          {/* Dimension Selector */}
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary" size="xsm" weight="semibold">
              Dimension
            </Text>
            {keys.map((key) => {
              const isSelected = key === activeKey;
              return (
                <Button
                  key={key}
                  size="sm"
                  variant={isSelected ? 'primary' : 'secondary'}
                  label={key}
                  onClick={() => onSelectKey(key)}
                />
              );
            })}
          </HStack>

          {/* Side-by-Side Comparison Charts */}
          <div className="bys-grid-2">
            <Card padding={5}>
              <VStack gap={4}>
                <VStack gap={0.5}>
                  <Heading level={3} weight="semibold">
                    Avg &amp; Median Views by {activeKey}
                  </Heading>
                  <Text type="supporting" color="secondary" size="xsm">
                    Side-by-side reach comparison across tag variants
                  </Text>
                </VStack>
                <div style={{ width: '100%', height: 250 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={variants} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                      <XAxis
                        dataKey="tag_value"
                        tick={{ fill: CHART_TOKENS.axisTick, fontSize: 12 }}
                        axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => formatCompactNumber(Number(v))}
                        tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={50}
                      />
                      <RechartsTooltip
                        contentStyle={RECHARTS_TOOLTIP_STYLE}
                        itemStyle={RECHARTS_TOOLTIP_ITEM_STYLE}
                        labelStyle={RECHARTS_TOOLTIP_LABEL_STYLE}
                        cursor={{ fill: CHART_TOKENS.cursorFill }}
                        formatter={(val: number, name: string) => [formatCompactNumber(val), name]}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: 12 }}
                        formatter={(value) => (
                          <span style={{ color: 'var(--color-text-secondary)' }}>{value}</span>
                        )}
                      />
                      <Bar
                        dataKey="avg_views"
                        name="Avg Views"
                        fill={CHART_TOKENS.primaryFill}
                        radius={[3, 3, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                      <Bar
                        dataKey="median_views"
                        name="Median Views"
                        fill={CHART_TOKENS.secondaryFill}
                        radius={[3, 3, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </VStack>
            </Card>

            <Card padding={5}>
              <VStack gap={4}>
                <VStack gap={0.5}>
                  <Heading level={3} weight="semibold">
                    Retention &amp; Hook Rate by {activeKey}
                  </Heading>
                  <Text type="supporting" color="secondary" size="xsm">
                    {contentType === 'long_form'
                      ? 'Retention and CTR across variants'
                      : 'VVSA (Viewed %) and Retention across variants'}
                  </Text>
                </VStack>
                <div style={{ width: '100%', height: 250 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={variants} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={CHART_TOKENS.gridStroke} vertical={false} />
                      <XAxis
                        dataKey="tag_value"
                        tick={{ fill: CHART_TOKENS.axisTick, fontSize: 12 }}
                        axisLine={{ stroke: CHART_TOKENS.axisStroke }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fill: CHART_TOKENS.axisTick, fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                        width={46}
                      />
                      <RechartsTooltip
                        contentStyle={RECHARTS_TOOLTIP_STYLE}
                        itemStyle={RECHARTS_TOOLTIP_ITEM_STYLE}
                        labelStyle={RECHARTS_TOOLTIP_LABEL_STYLE}
                        cursor={{ fill: CHART_TOKENS.cursorFill }}
                        formatter={(val: number, name: string) => [`${val.toFixed(1)}%`, name]}
                      />
                      <Legend
                        wrapperStyle={{ fontSize: 12 }}
                        formatter={(value) => (
                          <span style={{ color: 'var(--color-text-secondary)' }}>{value}</span>
                        )}
                      />
                      {contentType !== 'long_form' && (
                        <>
                          <ReferenceLine
                            y={65}
                            stroke={CHART_TOKENS.success}
                            strokeDasharray="4 4"
                            strokeOpacity={0.6}
                            label={{ value: '65% VVSA', fill: CHART_TOKENS.successText, fontSize: 10, position: 'insideTopRight' }}
                          />
                          <ReferenceLine
                            y={90}
                            stroke={CHART_TOKENS.secondaryStroke}
                            strokeDasharray="4 4"
                            strokeOpacity={0.6}
                            label={{ value: '90% Ret', fill: CHART_TOKENS.axisTick, fontSize: 10, position: 'insideTopLeft' }}
                          />
                        </>
                      )}
                      {contentType !== 'long_form' && (
                        <Bar
                          dataKey="avg_viewed_pct"
                          name="Avg VVSA %"
                          fill={CHART_TOKENS.success}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={!prefersReducedMotion}
                          animationDuration={320}
                          animationEasing="ease-out"
                        />
                      )}
                      <Bar
                        dataKey="avg_pct_viewed"
                        name="Avg Retention %"
                        fill={CHART_TOKENS.primaryFill}
                        radius={[3, 3, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                        animationDuration={320}
                        animationEasing="ease-out"
                      />
                      {contentType === 'long_form' && (
                        <Bar
                          dataKey="avg_ctr_pct"
                          name="Avg CTR %"
                          fill={CHART_TOKENS.secondaryFill}
                          radius={[3, 3, 0, 0]}
                          isAnimationActive={!prefersReducedMotion}
                          animationDuration={320}
                          animationEasing="ease-out"
                        />
                      )}
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </VStack>
            </Card>
          </div>

          {/* Breakdown Table */}
          <Card padding={0}>
            <Table<VariantRow>
              data={variants}
              columns={columns}
              idKey="tag_value"
              density="balanced"
              dividers="rows"
              hasHover
            />
          </Card>
        </VStack>
      )}
    </VStack>
  );
};
