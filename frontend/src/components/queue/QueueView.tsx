import React from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { CalendarClock, Settings } from 'lucide-react';
import type { QueueFeedResponse } from '../../api/types';
import {
  formatCompactNumber,
  formatCountdown,
  formatOutlier,
  formatReleaseDateTime,
} from '../../utils/format';

interface QueueViewProps {
  data?: QueueFeedResponse;
  loading: boolean;
  onOpenSettings: () => void;
  onSelectVideo: (videoId: string) => void;
}

function statusChipStyle(status: string) {
  switch (status) {
    case 'published':
    case 'uploaded':
    case 'live':
      return {
        bg: 'rgba(34, 197, 94, 0.14)',
        color: '#4ADE80',
        border: 'rgba(34, 197, 94, 0.3)',
      };
    case 'scheduled':
    case 'upcoming':
      return {
        bg: 'rgba(56, 189, 248, 0.14)',
        color: '#38BDF8',
        border: 'rgba(56, 189, 248, 0.3)',
      };
    case 'failed':
    case 'error':
      return {
        bg: 'rgba(244, 63, 94, 0.14)',
        color: '#FB7185',
        border: 'rgba(244, 63, 94, 0.3)',
      };
    default:
      return {
        bg: 'rgba(255, 255, 255, 0.06)',
        color: '#D4D4D8',
        border: 'rgba(255, 255, 255, 0.12)',
      };
  }
}

export const QueueView: React.FC<QueueViewProps> = ({
  data,
  onOpenSettings,
  onSelectVideo,
}) => {
  if (!data || data.status === 'unconfigured') {
    return (
      <Card sx={{ maxWidth: 720, mx: 'auto', mt: 2 }}>
        <CardContent sx={{ p: 4, textAlign: 'center' }}>
          <CalendarClock size={28} color="#38BDF8" style={{ marginBottom: 12 }} aria-hidden="true" />
          <Typography variant="h5" sx={{ mb: 1 }}>
            External Queue Feed (Optional, Read-Only)
          </Typography>
          <Typography variant="body2" sx={{ color: '#A1A1AA', mb: 2.5 }}>
            Point Better YouTube Studio to a local JSON file (e.g.{' '}
            <code>queue/feed.json</code> inside <code>./data/</code>) or an HTTP JSON endpoint to
            monitor upcoming scheduled uploads &amp; queue runway alongside live performance.
          </Typography>
          <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mb: 2.5 }}>
            Need to bridge an existing Shorts pipeline? See the decoupled example adapter at{' '}
            <code style={{ color: '#D4D4D8' }}>adapters/shorts_queue_adapter.py</code>.
          </Typography>
          <Button
            variant="contained"
            startIcon={<Settings size={14} />}
            onClick={onOpenSettings}
          >
            Configure Queue Feed in Settings
          </Button>
        </CardContent>
      </Card>
    );
  }

  const summary = data.summary ?? {};

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Box>
          <Typography variant="h5">External Queue Feed</Typography>
          <Typography variant="caption" sx={{ color: '#71717A' }}>
            Read-only source: <code style={{ color: '#D4D4D8' }}>{data.source}</code>
          </Typography>
        </Box>
        <Button variant="outlined" size="small" onClick={onOpenSettings}>
          Change Source
        </Button>
      </Box>

      {data.status === 'error' && (
        <Alert severity="error">{data.error || 'Failed to read queue feed.'}</Alert>
      )}

      {/* Queue Health Strip */}
      <Grid container spacing={1.75}>
        {[
          { label: 'Total Items', value: String(summary.total ?? 0) },
          { label: 'Scheduled', value: String(summary.scheduled ?? 0) },
          { label: 'Ready / Queued', value: String(summary.ready ?? 0) },
          { label: 'Published', value: String(summary.published ?? 0) },
          { label: 'Failed', value: String(summary.failed ?? 0) },
          { label: 'Runway', value: `${summary.runway_days ?? 0}d` },
        ].map((kpi) => (
          <Grid item xs={6} sm={4} md={2} key={kpi.label}>
            <Card>
              <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 } }}>
                <Typography
                  variant="caption"
                  sx={{ color: '#A1A1AA', textTransform: 'uppercase', fontSize: '0.68rem' }}
                >
                  {kpi.label}
                </Typography>
                <Typography className="tabular-nums" sx={{ fontSize: '1.35rem', fontWeight: 600, mt: 0.5 }}>
                  {kpi.value}
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
      </Grid>

      <Card>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow sx={{ backgroundColor: '#0D0D10' }}>
                <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Title</TableCell>
                <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Channel</TableCell>
                <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Status</TableCell>
                <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Scheduled</TableCell>
                <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Tags</TableCell>
                <TableCell align="right" sx={{ color: '#A1A1AA', fontWeight: 600 }}>Live Performance</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} align="center" sx={{ py: 4, color: '#71717A' }}>
                    Queue feed is empty.
                  </TableCell>
                </TableRow>
              ) : (
                data.items.map((item) => {
                  const st = statusChipStyle(item.status);
                  return (
                    <TableRow
                      key={item.id}
                      hover
                      sx={{ cursor: item.video_id && item.live_views !== null ? 'pointer' : 'default' }}
                      onClick={() => {
                        if (item.video_id && item.live_views !== null) {
                          onSelectVideo(item.video_id);
                        }
                      }}
                    >
                      <TableCell sx={{ fontWeight: 500, color: '#FAFAFA' }}>
                        {item.title}
                        {item.notes && (
                          <Typography variant="caption" sx={{ display: 'block', color: '#71717A' }}>
                            {item.notes}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ color: '#A1A1AA' }}>{item.channel_name || '—'}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          label={item.status}
                          sx={{
                            backgroundColor: st.bg,
                            color: st.color,
                            border: `1px solid ${st.border}`,
                            textTransform: 'capitalize',
                          }}
                        />
                      </TableCell>
                      <TableCell className="tabular-nums" sx={{ color: '#A1A1AA' }}>
                        {item.scheduled_for ? (
                          <Box>
                            <Typography variant="body2" className="tabular-nums" sx={{ color: '#38BDF8', fontWeight: 600, fontSize: '0.78rem' }}>
                              {formatCountdown(item.scheduled_for)}
                            </Typography>
                            <Typography variant="caption" className="tabular-nums" sx={{ color: '#A1A1AA', fontSize: '0.7rem' }}>
                              {formatReleaseDateTime(item.scheduled_for)}
                            </Typography>
                          </Box>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                          {Object.entries(item.tags).slice(0, 3).map(([k, v]) => (
                            <Chip
                              key={k}
                              size="small"
                              label={`${k}:${v}`}
                              sx={{ height: 20, fontSize: '0.68rem', backgroundColor: 'rgba(255,255,255,0.06)' }}
                            />
                          ))}
                        </Box>
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {item.live_views !== null ? (
                          <span>
                            {formatCompactNumber(item.live_views)} views{' '}
                            {item.live_outlier_score !== null && (
                              <span style={{ color: '#4ADE80' }}>
                                ({formatOutlier(item.live_outlier_score)})
                              </span>
                            )}
                          </span>
                        ) : (
                          <span style={{ color: '#52525B' }}>—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>
    </Box>
  );
};
