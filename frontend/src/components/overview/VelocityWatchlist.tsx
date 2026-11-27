import React from 'react';
import { Box, Card, CardContent, Chip, Tooltip, Typography } from '@mui/material';
import { Flame, Radio, TrendingDown, Zap } from 'lucide-react';
import type { VideoRow, WidgetHeight, WidgetSize } from '../../api/types';
import {
  formatCompactNumber,
  formatOutlier,
  formatPercent,
  formatRelativeTime,
  formatShortTime,
} from '../../utils/format';
import { InlineSparkline } from '../videos/InlineSparkline';
import { METRIC_TOOLTIPS } from '../../utils/metrics';

interface VelocityWatchlistProps {
  videos: VideoRow[];
  onSelectVideo: (videoId: string) => void;
  size?: WidgetSize;
  height?: WidgetHeight;
}

export const VelocityWatchlist: React.FC<VelocityWatchlistProps> = ({
  videos,
  onSelectVideo,
  size = 'half',
  height = 'md',
}) => {
  const maxItems = height === 'sm' ? 2 : height === 'lg' ? 12 : 6;
  const visibleVideos = videos.slice(0, maxItems);
  const twoCol = size === 'full' && visibleVideos.length > 1;
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent
        sx={{
          p: 2.25,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          '&:last-child': { pb: 2.25 },
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            mb: 1.75,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Radio size={15} color="#22C55E" strokeWidth={2} aria-hidden="true" />
            <Typography variant="h6">Live Velocity Watchlist (&lt;24h)</Typography>
          </Box>
          <Typography variant="caption" className="tabular-nums" sx={{ color: '#71717A' }}>
            {videos.length} active
          </Typography>
        </Box>

        {videos.length === 0 ? (
          <Box
            sx={{
              py: 4,
              px: 2,
              textAlign: 'center',
              borderRadius: 1.5,
              border: '1px dashed rgba(255,255,255,0.08)',
              backgroundColor: '#0D0D10',
            }}
          >
            <Typography variant="body2" sx={{ color: '#A1A1AA', mb: 0.5 }}>
              No videos published within the last 24 hours.
            </Typography>
            <Typography variant="caption" sx={{ color: '#71717A' }}>
              Newly published Shorts &amp; Long-form uploads appear here with live views/hr velocity.
            </Typography>
          </Box>
        ) : (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: twoCol
                ? { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' }
                : '1fr',
              gap: 1,
            }}
          >
            {visibleVideos.map((v) => {
              const showCtr =
                v.ctr_pct !== null && (v.content_type === 'long_form' || v.ctr_pct > 0);
              return (
              <Box
                key={v.video_id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectVideo(v.video_id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') onSelectVideo(v.video_id);
                }}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: twoCol ? 1.25 : 2,
                  minWidth: 0,
                  overflow: 'hidden',
                  p: 1.25,
                  borderRadius: 1.5,
                  backgroundColor: '#0D0D10',
                  border: '1px solid rgba(255,255,255,0.06)',
                  cursor: 'pointer',
                  transition: 'border-color 120ms ease, background-color 120ms ease',
                  '&:hover': {
                    borderColor: 'rgba(255,255,255,0.16)',
                    backgroundColor: '#141418',
                  },
                }}
              >
                <Box sx={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
                  <Typography variant="body2" noWrap sx={{ fontWeight: 500, color: '#FAFAFA' }}>
                    {v.title}
                  </Typography>
                  <Box
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.75,
                      mt: 0.35,
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Typography
                      variant="caption"
                      className="tabular-nums"
                      sx={{ color: '#A1A1AA', flexShrink: 0 }}
                      title={v.published_at ? new Date(v.published_at).toLocaleString() : undefined}
                    >
                      {formatRelativeTime(v.published_at)}
                      {!twoCol && formatShortTime(v.published_at)
                        ? ` (${formatShortTime(v.published_at)})`
                        : ''}
                    </Typography>
                    {v.viewed_pct !== null && (
                      <Tooltip title={METRIC_TOOLTIPS.vvsa} arrow placement="top">
                        <Typography
                          variant="caption"
                          className="tabular-nums"
                          sx={{ color: '#38BDF8', cursor: 'help', flexShrink: 0 }}
                        >
                          · VVSA {formatPercent(v.viewed_pct)}
                        </Typography>
                      </Tooltip>
                    )}
                    {showCtr && (
                      <Tooltip title={METRIC_TOOLTIPS.ctr} arrow placement="top">
                        <Typography
                          variant="caption"
                          className="tabular-nums"
                          sx={{
                            color: '#A78BFA',
                            cursor: 'help',
                            flexShrink: 0,
                            display: { xs: v.viewed_pct !== null ? 'none' : 'inline', sm: 'inline' },
                          }}
                        >
                          · CTR {formatPercent(v.ctr_pct)}
                        </Typography>
                      </Tooltip>
                    )}
                  </Box>
                </Box>

                <Box sx={{ display: 'flex', alignItems: 'center', gap: twoCol ? 1.25 : 2, flexShrink: 0 }}>
                  <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
                    <InlineSparkline
                      points={v.sparkline_24h}
                      status={v.status_badge}
                      width={twoCol ? 58 : 76}
                    />
                  </Box>

                  <Box sx={{ textAlign: 'right', minWidth: twoCol ? 54 : 72 }}>
                    <Typography
                      variant="body2"
                      className="tabular-nums"
                      sx={{ fontWeight: 600, color: '#FAFAFA' }}
                    >
                      {formatCompactNumber(v.views)}
                    </Typography>
                    <Typography
                      variant="caption"
                      className="tabular-nums"
                      sx={{
                        color: '#22C55E',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.25,
                      }}
                    >
                      <Zap size={10} strokeWidth={2} aria-hidden="true" />
                      {v.views_per_hour !== null ? `${formatCompactNumber(v.views_per_hour)}/h` : '—'}
                    </Typography>
                  </Box>

                  {v.status_badge === 'breakout' ? (
                    <Chip
                      size="small"
                      icon={<Flame size={12} color="#4ADE80" />}
                      label={formatOutlier(v.outlier_score)}
                      sx={{
                        backgroundColor: 'rgba(34, 197, 94, 0.14)',
                        color: '#4ADE80',
                        border: '1px solid rgba(34, 197, 94, 0.3)',
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                  ) : v.status_badge === 'flatlined' ? (
                    <Chip
                      size="small"
                      icon={<TrendingDown size={12} color="#FB7185" />}
                      label={formatOutlier(v.outlier_score)}
                      sx={{
                        backgroundColor: 'rgba(244, 63, 94, 0.14)',
                        color: '#FB7185',
                        border: '1px solid rgba(244, 63, 94, 0.3)',
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                  ) : (
                    <Chip
                      size="small"
                      label={formatOutlier(v.outlier_score)}
                      sx={{
                        backgroundColor: 'rgba(255,255,255,0.05)',
                        color: '#A1A1AA',
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                  )}
                </Box>
              </Box>
              );
            })}
          </Box>
        )}
      </CardContent>
    </Card>
  );
};
