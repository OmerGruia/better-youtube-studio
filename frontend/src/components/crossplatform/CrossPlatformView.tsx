import React from 'react';
import {
  Box,
  Card,
  CardContent,
  Chip,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { Layers, Trophy } from 'lucide-react';
import type { CrossPlatformResponse, PlatformType } from '../../api/types';
import { formatCompactNumber, formatPercent } from '../../utils/format';
import { PlatformBadge, platformMeta } from '../common/PlatformBadge';

interface CrossPlatformViewProps {
  data?: CrossPlatformResponse;
  loading: boolean;
  onSelectVideo: (videoId: string) => void;
}

const PLATFORMS: PlatformType[] = ['youtube', 'tiktok', 'instagram'];

export const CrossPlatformView: React.FC<CrossPlatformViewProps> = ({
  data,
  loading,
  onSelectVideo,
}) => {
  if (loading && !data) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Skeleton variant="rounded" height={108} sx={{ bgcolor: '#141418' }} />
        <Skeleton variant="rounded" height={340} sx={{ bgcolor: '#141418' }} />
      </Box>
    );
  }

  const totals = data?.platform_totals ?? [];
  const clips = data?.clips ?? [];
  const matched = data?.matched_multi_platform_count ?? 0;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      {/* Header */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Layers size={18} color="#5E6AD2" strokeWidth={2} />
            <Typography variant="h5" sx={{ fontWeight: 700, letterSpacing: '-0.02em' }}>
              Cross-Platform Comparison
            </Typography>
          </Box>
          <Typography variant="body2" sx={{ color: '#A1A1AA', mt: 0.35 }}>
            Compare the same Short side-by-side across YouTube Shorts, TikTok, and Instagram Reels.
          </Typography>
        </Box>
        <Chip
          size="small"
          label={`${matched} multi-platform matched clip${matched === 1 ? '' : 's'}`}
          sx={{
            fontFamily: 'JetBrains Mono, monospace',
            backgroundColor: 'rgba(94, 106, 210, 0.14)',
            color: '#A5B4FC',
            border: '1px solid rgba(94, 106, 210, 0.3)',
          }}
        />
      </Box>

      {/* Platform Rollup Strip */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' },
          gap: 1.5,
        }}
      >
        {PLATFORMS.map((plat) => {
          const item = totals.find((t) => t.platform === plat);
          const meta = platformMeta(plat);
          return (
            <Card key={plat}>
              <CardContent sx={{ p: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                  <PlatformBadge platform={plat} />
                  <Typography variant="caption" className="tabular-nums" sx={{ color: '#71717A' }}>
                    {item ? `${item.channel_count} account${item.channel_count === 1 ? '' : 's'}` : 'Not connected'}
                  </Typography>
                </Box>
                <Typography
                  className="tabular-nums"
                  sx={{ fontSize: '1.6rem', fontWeight: 700, color: '#FAFAFA', lineHeight: 1.15 }}
                >
                  {formatCompactNumber(item?.total_views ?? 0)}
                </Typography>
                <Typography variant="caption" sx={{ color: '#71717A', display: 'block', mt: 0.35 }}>
                  {item
                    ? `${formatCompactNumber(item.subscribers)} followers · ${item.video_count} clips${
                        item.avg_pct_viewed != null ? ` · ${formatPercent(item.avg_pct_viewed)} ret` : ''
                      }`
                    : `Connect ${meta.label} in Settings or CLI to compare`}
                </Typography>
              </CardContent>
            </Card>
          );
        })}
      </Box>

      {/* Side-by-side clip comparison table */}
      <Card>
        <CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
          {clips.length === 0 ? (
            <Box sx={{ py: 6, px: 2, textAlign: 'center' }}>
              <Typography variant="body2" sx={{ color: '#A1A1AA', mb: 0.5 }}>
                No short-form clips found in this date range.
              </Typography>
              <Typography variant="caption" sx={{ color: '#71717A' }}>
                Upload clips across YouTube Shorts, TikTok, or Instagram Reels to compare performance side-by-side.
              </Typography>
            </Box>
          ) : (
            <TableContainer sx={{ overflowX: 'auto' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ color: '#A1A1AA', fontWeight: 600 }}>Clip</TableCell>
                    <TableCell align="right" sx={{ color: '#F87171', fontWeight: 600 }}>YouTube</TableCell>
                    <TableCell align="right" sx={{ color: '#2DD4BF', fontWeight: 600 }}>TikTok</TableCell>
                    <TableCell align="right" sx={{ color: '#F472B6', fontWeight: 600 }}>Instagram</TableCell>
                    <TableCell align="right" sx={{ color: '#FAFAFA', fontWeight: 600 }}>Total Views</TableCell>
                    <TableCell align="center" sx={{ color: '#A1A1AA', fontWeight: 600 }}>Winner</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {clips.map((clip) => (
                    <TableRow key={clip.clip_key} hover>
                      <TableCell sx={{ maxWidth: 320 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                          {clip.thumbnail_url && (
                            <Box
                              component="img"
                              src={clip.thumbnail_url}
                              alt=""
                              sx={{
                                width: 44,
                                height: 28,
                                borderRadius: 0.75,
                                objectFit: 'cover',
                                flexShrink: 0,
                                border: '1px solid rgba(255,255,255,0.08)',
                              }}
                            />
                          )}
                          <Typography variant="body2" noWrap sx={{ fontWeight: 500, color: '#FAFAFA' }}>
                            {clip.title}
                          </Typography>
                        </Box>
                      </TableCell>
                      {PLATFORMS.map((plat) => {
                        const entry = clip.platforms[plat];
                        return (
                          <TableCell key={plat} align="right" className="tabular-nums">
                            {entry ? (
                              <Box
                                role="button"
                                tabIndex={0}
                                onClick={() => onSelectVideo(entry.video_id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') onSelectVideo(entry.video_id);
                                }}
                                sx={{
                                  display: 'inline-flex',
                                  flexDirection: 'column',
                                  alignItems: 'flex-end',
                                  cursor: 'pointer',
                                  '&:hover': { textDecoration: 'underline' },
                                }}
                              >
                                <Typography variant="body2" sx={{ fontWeight: 600, color: '#FAFAFA' }}>
                                  {formatCompactNumber(entry.views)}
                                </Typography>
                                <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.68rem' }}>
                                  {entry.avg_pct_viewed != null
                                    ? `${Math.round(entry.avg_pct_viewed)}% ret`
                                    : entry.shares > 0
                                      ? `${entry.shares} shares`
                                      : `${entry.likes} likes`}
                                </Typography>
                              </Box>
                            ) : (
                              <Typography variant="caption" sx={{ color: '#52525B' }}>
                                —
                              </Typography>
                            )}
                          </TableCell>
                        );
                      })}
                      <TableCell align="right" className="tabular-nums">
                        <Typography variant="body2" sx={{ fontWeight: 700, color: '#FAFAFA' }}>
                          {formatCompactNumber(clip.total_views)}
                        </Typography>
                      </TableCell>
                      <TableCell align="center">
                        {clip.winning_platform ? (
                          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                            {clip.platform_count > 1 && <Trophy size={12} color="#FACC15" />}
                            <PlatformBadge platform={clip.winning_platform} compact />
                          </Box>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>
    </Box>
  );
};
