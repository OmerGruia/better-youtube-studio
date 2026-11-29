import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Collapse,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip as MuiTooltip,
  Typography,
} from '@mui/material';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FlaskConical, Upload } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { ContentFilter, ExperimentsResponse } from '../../api/types';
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

export const ExperimentsView: React.FC<ExperimentsViewProps> = ({
  data,
  selectedKey,
  onSelectKey,
  contentType,
}) => {
  const qc = useQueryClient();
  const [showImport, setShowImport] = useState(false);
  const [bulkJson, setBulkJson] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const keys = data?.available_keys ?? [];
  const activeKey = selectedKey ?? data?.selected_key ?? undefined;
  const variants = data?.variants ?? [];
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

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {/* Header & Dimension Pills */}
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
        }}
      >
        <Box>
          <Typography variant="h5">A/B Experiments &amp; Custom Tags</Typography>
          <Typography variant="body2" sx={{ color: '#A1A1AA' }}>
            Compare performance side-by-side across any creative or scheduling dimension (
            {data?.tagged_video_count ?? 0} tagged videos
            {minRateViews > 0
              ? ` · rate metrics require ≥${formatCompactNumber(minRateViews)} views`
              : ''}
            ).
          </Typography>
        </Box>
        <Button
          variant="outlined"
          size="small"
          startIcon={<Upload size={14} />}
          onClick={() => setShowImport((prev) => !prev)}
        >
          {showImport ? 'Hide JSON Importer' : 'Bulk Import Tags JSON'}
        </Button>
      </Box>

      {/* Optional Bulk JSON Tag Importer */}
      <Collapse in={showImport}>
        <Card>
          <CardContent sx={{ p: 2.25, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <Typography variant="subtitle2" sx={{ color: '#FAFAFA' }}>
              Ingest Video Tags via <code style={{ color: '#38BDF8' }}>POST /api/metadata</code>
            </Typography>
            <TextField
              multiline
              minRows={5}
              maxRows={10}
              fullWidth
              placeholder={SAMPLE_JSON_PLACEHOLDER}
              value={bulkJson}
              onChange={(e) => setBulkJson(e.target.value)}
              InputProps={{
                sx: { fontFamily: 'JetBrains Mono, monospace', fontSize: '0.78rem' },
              }}
            />
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="caption" sx={{ color: '#71717A' }}>
                You can also push tags programmatically from external pipelines using POST /api/metadata.
              </Typography>
              <Button variant="contained" size="small" disabled={busy} onClick={handleBulkIngest}>
                {busy ? 'Importing…' : 'Import Tags'}
              </Button>
            </Box>
            {msg && <Alert severity={msg.type}>{msg.text}</Alert>}
          </CardContent>
        </Card>
      </Collapse>

      {keys.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 6, textAlign: 'center' }}>
            <FlaskConical size={28} color="#71717A" style={{ marginBottom: 12 }} aria-hidden="true" />
            <Typography variant="h6" sx={{ mb: 0.75 }}>
              No custom tags recorded yet
            </Typography>
            <Typography variant="body2" sx={{ color: '#A1A1AA', maxWidth: 520, mx: 'auto', mb: 2 }}>
              Open any video from the Videos &amp; Shorts table to add key-value tags (e.g.{' '}
              <code>framing=tight</code>, <code>cold_open=visual_hook</code>, <code>music=phonk</code>), or
              bulk-import JSON above.
            </Typography>
            <Button variant="outlined" size="small" onClick={() => setShowImport(true)}>
              Open Bulk JSON Importer
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Tag dimension selector */}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
            <Typography variant="caption" sx={{ color: '#71717A', mr: 0.5, textTransform: 'uppercase' }}>
              Dimension:
            </Typography>
            {keys.map((key) => {
              const isSelected = key === activeKey;
              return (
                <Chip
                  key={key}
                  label={key}
                  onClick={() => onSelectKey(key)}
                  sx={{
                    backgroundColor: isSelected ? '#5E6AD2' : '#111114',
                    color: isSelected ? '#FAFAFA' : '#A1A1AA',
                    border: `1px solid ${isSelected ? '#7C86E3' : 'rgba(255,255,255,0.1)'}`,
                    cursor: 'pointer',
                  }}
                />
              );
            })}
          </Box>

          {/* Side-by-Side Comparison Charts */}
          <Grid container spacing={2}>
            <Grid item xs={12} lg={6}>
              <Card>
                <CardContent sx={{ p: 2.25 }}>
                  <Typography variant="h6" sx={{ mb: 0.5 }}>
                    Avg &amp; Median Views by <code style={{ color: '#38BDF8' }}>{activeKey}</code>
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 2 }}>
                    Side-by-side reach comparison across tag variants
                  </Typography>
                  <Box sx={{ width: '100%', height: 260 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={variants} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                        <XAxis
                          dataKey="tag_value"
                          tick={{ fill: '#A1A1AA', fontSize: 12 }}
                          axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v) => formatCompactNumber(Number(v))}
                          tick={{ fill: '#71717A', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          width={52}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#18181D',
                            border: '1px solid rgba(255,255,255,0.12)',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                          formatter={(val: number, name: string) => [formatCompactNumber(val), name]}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="avg_views" name="Avg Views" fill="#5E6AD2" radius={[4, 4, 0, 0]} />
                        <Bar
                          dataKey="median_views"
                          name="Median Views"
                          fill="#38BDF8"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>

            <Grid item xs={12} lg={6}>
              <Card>
                <CardContent sx={{ p: 2.25 }}>
                  <Typography variant="h6" sx={{ mb: 0.5 }}>
                    Retention &amp; Hook Rate by <code style={{ color: '#A78BFA' }}>{activeKey}</code>
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 2 }}>
                    {contentType === 'long_form'
                      ? 'Retention and CTR across variants'
                      : 'VVSA (Viewed %) and Retention across variants'}
                  </Typography>
                  <Box sx={{ width: '100%', height: 260 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={variants} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                        <XAxis
                          dataKey="tag_value"
                          tick={{ fill: '#A1A1AA', fontSize: 12 }}
                          axisLine={{ stroke: 'rgba(255,255,255,0.08)' }}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fill: '#71717A', fontSize: 11 }}
                          axisLine={false}
                          tickLine={false}
                          width={46}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#18181D',
                            border: '1px solid rgba(255,255,255,0.12)',
                            borderRadius: 6,
                            fontSize: 12,
                          }}
                          formatter={(val: number, name: string) => [`${val.toFixed(1)}%`, name]}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {contentType !== 'long_form' && (
                          <>
                            <ReferenceLine
                              y={65}
                              stroke="#22C55E"
                              strokeDasharray="4 4"
                              strokeOpacity={0.65}
                              label={{ value: '65% VVSA', fill: '#4ADE80', fontSize: 10, position: 'insideTopRight' }}
                            />
                            <ReferenceLine
                              y={90}
                              stroke="#A78BFA"
                              strokeDasharray="4 4"
                              strokeOpacity={0.65}
                              label={{ value: '90% Ret', fill: '#C4B5FD', fontSize: 10, position: 'insideTopLeft' }}
                            />
                          </>
                        )}
                        {contentType !== 'long_form' && (
                          <Bar
                            dataKey="avg_viewed_pct"
                            name="Avg VVSA %"
                            fill="#22C55E"
                            radius={[4, 4, 0, 0]}
                          />
                        )}
                        <Bar
                          dataKey="avg_pct_viewed"
                          name="Avg Retention %"
                          fill="#A78BFA"
                          radius={[4, 4, 0, 0]}
                        />
                        {contentType === 'long_form' && (
                          <Bar
                            dataKey="avg_ctr_pct"
                            name="Avg CTR %"
                            fill="#F59E0B"
                            radius={[4, 4, 0, 0]}
                          />
                        )}
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          {/* Breakdown Table */}
          <Card>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow sx={{ backgroundColor: '#0D0D10' }}>
                    <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Variant ({activeKey})</TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>Videos (n)</TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>Avg Views</TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>Median Views</TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>
                      <MuiTooltip title={METRIC_TOOLTIPS.vvsa} arrow placement="top">
                        <span style={{ cursor: 'help', textDecoration: 'underline dotted rgba(161,161,170,0.45)', textUnderlineOffset: 3 }}>
                          Avg VVSA
                        </span>
                      </MuiTooltip>
                    </TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>
                      <MuiTooltip title={METRIC_TOOLTIPS.avgPctViewed} arrow placement="top">
                        <span style={{ cursor: 'help', textDecoration: 'underline dotted rgba(161,161,170,0.45)', textUnderlineOffset: 3 }}>
                          Avg Retention
                        </span>
                      </MuiTooltip>
                    </TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>
                      <MuiTooltip title={METRIC_TOOLTIPS.ctr} arrow placement="top">
                        <span style={{ cursor: 'help', textDecoration: 'underline dotted rgba(161,161,170,0.45)', textUnderlineOffset: 3 }}>
                          Avg CTR
                        </span>
                      </MuiTooltip>
                    </TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>
                      <MuiTooltip title={METRIC_TOOLTIPS.outlier} arrow placement="top">
                        <span style={{ cursor: 'help', textDecoration: 'underline dotted rgba(161,161,170,0.45)', textUnderlineOffset: 3 }}>
                          Avg Outlier
                        </span>
                      </MuiTooltip>
                    </TableCell>
                    <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>
                      <MuiTooltip title={METRIC_TOOLTIPS.likesPerView} arrow placement="top">
                        <span style={{ cursor: 'help', textDecoration: 'underline dotted rgba(161,161,170,0.45)', textUnderlineOffset: 3 }}>
                          Likes / View
                        </span>
                      </MuiTooltip>
                    </TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {variants.map((v) => {
                    const lowSample = v.video_count < 10;
                    const vvsaHit = (v.avg_viewed_pct ?? 0) >= 65;
                    const retHit = (v.avg_pct_viewed ?? 0) >= 90;
                    return (
                    <TableRow key={v.tag_value} hover>
                      <TableCell sx={{ fontWeight: 600, color: '#FAFAFA' }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <span>{v.tag_value}</span>
                          {lowSample && (
                            <MuiTooltip title="Under 10 videos — collect more samples before locking in this variant." arrow>
                              <Chip
                                size="small"
                                label="Low n"
                                sx={{
                                  height: 18,
                                  fontSize: '0.62rem',
                                  backgroundColor: 'rgba(245, 158, 11, 0.14)',
                                  color: '#FBBF24',
                                  border: '1px solid rgba(245, 158, 11, 0.35)',
                                }}
                              />
                            </MuiTooltip>
                          )}
                        </Box>
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {v.qualified_video_count !== undefined &&
                        v.qualified_video_count < v.video_count &&
                        minRateViews > 0 ? (
                          <MuiTooltip
                            title={`${v.qualified_video_count} of ${v.video_count} videos have ≥${formatCompactNumber(minRateViews)} views (used for VVSA, Retention, CTR & Likes/View).`}
                            arrow
                          >
                            <span>
                              {v.video_count}{' '}
                              <span style={{ color: '#71717A', fontSize: '0.72rem' }}>
                                ({v.qualified_video_count})
                              </span>
                            </span>
                          </MuiTooltip>
                        ) : (
                          v.video_count
                        )}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 600 }}>
                        {formatCompactNumber(v.avg_views)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {formatCompactNumber(v.median_views)}
                      </TableCell>
                      <TableCell
                        align="right"
                        className="tabular-nums"
                        sx={{
                          color: vvsaHit ? '#4ADE80' : (v.avg_viewed_pct ?? 0) >= 50 ? '#FBBF24' : '#A1A1AA',
                          fontWeight: vvsaHit ? 700 : 500,
                        }}
                      >
                        {formatPercent(v.avg_viewed_pct)}
                      </TableCell>
                      <TableCell
                        align="right"
                        className="tabular-nums"
                        sx={{ color: retHit ? '#C4B5FD' : '#FAFAFA', fontWeight: retHit ? 700 : 400 }}
                      >
                        {formatPercent(v.avg_pct_viewed)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ color: '#A78BFA' }}>
                        {formatPercent(v.avg_ctr_pct)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {formatOutlier(v.avg_outlier_score)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {formatPercent(v.avg_likes_per_view_pct)}
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </>
      )}
    </Box>
  );
};
