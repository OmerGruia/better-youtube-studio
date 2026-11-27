import React from 'react';
import { Box, Card, CardContent, Chip, Typography } from '@mui/material';
import { CalendarClock, Clock } from 'lucide-react';
import type { QueueFeedResponse, WidgetHeight, WidgetSize } from '../../api/types';
import { formatCountdown, formatReleaseDateTime } from '../../utils/format';
import { PlatformBadge } from '../common/PlatformBadge';

interface QueuedVideosWidgetProps {
  queueData?: QueueFeedResponse;
  size?: WidgetSize;
  height?: WidgetHeight;
}

export const QueuedVideosWidget: React.FC<QueuedVideosWidgetProps> = ({
  queueData,
  size = 'half',
  height = 'md',
}) => {
  const maxItems = height === 'sm' ? 2 : height === 'lg' ? 12 : 6;
  const upcoming = (queueData?.items ?? [])
    .filter((item) => item.status !== 'published' && item.status !== 'uploaded' && item.status !== 'live')
    .slice(0, maxItems);
  const totalScheduled = queueData?.summary?.scheduled ?? upcoming.length;
  const runwayDays = queueData?.summary?.runway_days ?? 0;
  const twoCol = size === 'full' && upcoming.length > 1;

  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2.25, height: '100%', display: 'flex', flexDirection: 'column' }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
            flexWrap: 'wrap',
            mb: 1.5,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <CalendarClock size={15} color="#38BDF8" strokeWidth={2} aria-hidden="true" />
            <Typography variant="h6">Queued Videos</Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Typography variant="caption" className="tabular-nums" sx={{ color: '#A1A1AA' }}>
              {totalScheduled} scheduled
            </Typography>
            {runwayDays > 0 && (
              <Chip
                size="small"
                label={`${runwayDays}d runway`}
                sx={{
                  height: 20,
                  fontSize: '0.68rem',
                  fontFamily: 'JetBrains Mono, monospace',
                  backgroundColor: 'rgba(56, 189, 248, 0.12)',
                  color: '#38BDF8',
                  border: '1px solid rgba(56, 189, 248, 0.28)',
                }}
              />
            )}
          </Box>
        </Box>

        {upcoming.length === 0 ? (
          <Box
            sx={{
              py: 3,
              px: 2,
              textAlign: 'center',
              borderRadius: 1.5,
              border: '1px dashed rgba(255,255,255,0.08)',
              backgroundColor: '#0D0D10',
              my: 'auto',
            }}
          >
            <Typography variant="body2" sx={{ color: '#A1A1AA', mb: 0.5 }}>
              No upcoming scheduled videos found.
            </Typography>
            <Typography variant="caption" sx={{ color: '#71717A' }}>
              Scheduled uploads from YouTube Studio (or an external Queue Feed) appear here automatically.
            </Typography>
          </Box>
        ) : (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: twoCol
                ? { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }
                : 'minmax(0, 1fr)',
              gridAutoRows: 'max-content',
              alignContent: 'start',
              gap: 1,
              maxHeight: height === 'sm' ? 160 : height === 'lg' ? 440 : 280,
              overflowY: 'auto',
              WebkitOverflowScrolling: 'touch',
              pr: 0.5,
            }}
          >
            {upcoming.map((item) => (
              <Box
                key={item.id}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1.25,
                  minWidth: 0,
                  overflow: 'hidden',
                  p: 1.1,
                  borderRadius: 1.5,
                  backgroundColor: '#0D0D10',
                  border: '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0, flex: 1 }}>
                  {item.thumbnail_url && size !== 'compact' && (
                    <Box
                      component="img"
                      src={item.thumbnail_url}
                      alt=""
                      loading="lazy"
                      sx={{
                        width: 48,
                        height: 28,
                        borderRadius: 1,
                        objectFit: 'cover',
                        flexShrink: 0,
                        backgroundColor: '#18181D',
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    />
                  )}
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" noWrap sx={{ fontWeight: 500, color: '#FAFAFA' }}>
                      {item.title}
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.2 }}>
                      <PlatformBadge platform={item.platform} compact />
                      <Typography
                        component="span"
                        sx={{
                          fontSize: '0.65rem',
                          px: 0.55,
                          py: 0.05,
                          borderRadius: 0.75,
                          backgroundColor:
                            item.content_type === 'short'
                              ? 'rgba(56, 189, 248, 0.12)'
                              : 'rgba(167, 139, 250, 0.12)',
                          color: item.content_type === 'short' ? '#38BDF8' : '#A78BFA',
                          fontWeight: 500,
                        }}
                      >
                        {item.content_type === 'short' ? 'Short' : 'Long'}
                      </Typography>
                      {item.channel_name && (
                        <Typography variant="caption" noWrap sx={{ color: '#71717A', fontSize: '0.7rem' }}>
                          {item.channel_name}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                </Box>

                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  <Typography
                    variant="body2"
                    className="tabular-nums"
                    sx={{
                      fontWeight: 600,
                      color: '#38BDF8',
                      fontSize: '0.78rem',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 0.4,
                    }}
                  >
                    <Clock size={11} strokeWidth={2} aria-hidden="true" />
                    {formatCountdown(item.scheduled_for)}
                  </Typography>
                  <Typography
                    variant="caption"
                    className="tabular-nums"
                    sx={{ color: '#A1A1AA', display: 'block', fontSize: '0.7rem' }}
                  >
                    {formatReleaseDateTime(item.scheduled_for)}
                  </Typography>
                </Box>
              </Box>
            ))}
          </Box>
        )}
      </CardContent>
    </Card>
  );
};
