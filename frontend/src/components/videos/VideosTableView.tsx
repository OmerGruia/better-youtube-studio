import React, { useMemo, useState } from 'react';
import {
  Box,
  Chip,
  InputAdornment,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import { Flame, Search, TrendingDown } from 'lucide-react';
import type { ContentFilter, VideoRow } from '../../api/types';
import {
  formatCompactNumber,
  formatDuration,
  formatOutlier,
  formatPercent,
  formatShortDate,
  formatShortTime,
} from '../../utils/format';
import { InlineSparkline } from './InlineSparkline';
import { METRIC_TOOLTIPS } from '../../utils/metrics';

interface VideosTableViewProps {
  videos: VideoRow[];
  loading: boolean;
  contentType: ContentFilter;
  minViewsForRates?: number;
  onSelectVideo: (videoId: string) => void;
}

export const VideosTableView: React.FC<VideosTableViewProps> = ({
  videos,
  loading,
  contentType,
  minViewsForRates = 100,
  onSelectVideo,
}) => {
  const [searchText, setSearchText] = useState('');
  const [badgeFilter, setBadgeFilter] = useState<'all' | 'breakout' | 'flatlined'>('all');

  const filteredVideos = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return videos.filter((v) => {
      if (badgeFilter !== 'all' && v.status_badge !== badgeFilter) return false;
      if (!q) return true;
      const tagStr = Object.entries(v.tags)
        .map(([k, val]) => `${k}:${val}`)
        .join(' ')
        .toLowerCase();
      return (
        v.title.toLowerCase().includes(q) ||
        v.video_id.toLowerCase().includes(q) ||
        v.channel_name.toLowerCase().includes(q) ||
        tagStr.includes(q)
      );
    });
  }, [videos, searchText, badgeFilter]);

  const columns = useMemo<GridColDef<VideoRow>[]>(() => {
    const baseStart: GridColDef<VideoRow>[] = [
      {
        field: 'title',
        headerName: 'Video',
        flex: 1.8,
        minWidth: 270,
        renderCell: ({ row }) => (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, py: 0.75, minWidth: 0 }}>
            <Box
              component="img"
              src={row.thumbnail_url || `https://i.ytimg.com/vi/${row.video_id}/hqdefault.jpg`}
              alt=""
              loading="lazy"
              sx={{
                width: 56,
                height: 32,
                borderRadius: 1,
                objectFit: 'cover',
                backgroundColor: '#18181D',
                flexShrink: 0,
                border: '1px solid rgba(255,255,255,0.08)',
              }}
            />
            <Box sx={{ minWidth: 0 }}>
              <Typography
                variant="body2"
                noWrap
                sx={{ fontWeight: 500, color: '#FAFAFA', lineHeight: 1.3 }}
              >
                {row.title}
              </Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.2 }}>
                <Typography variant="caption" sx={{ color: '#71717A', fontSize: '0.7rem' }}>
                  {row.channel_name}
                </Typography>
                <Typography
                  component="span"
                  sx={{
                    fontSize: '0.65rem',
                    px: 0.6,
                    py: 0.05,
                    borderRadius: 0.75,
                    backgroundColor:
                      row.content_type === 'short'
                        ? 'rgba(56, 189, 248, 0.12)'
                        : 'rgba(167, 139, 250, 0.12)',
                    color: row.content_type === 'short' ? '#38BDF8' : '#A78BFA',
                    fontWeight: 500,
                  }}
                >
                  {row.content_type === 'short' ? 'Short' : 'Long'}
                </Typography>
              </Box>
            </Box>
          </Box>
        ),
      },
      {
        field: 'published_at',
        headerName: 'Published',
        width: 176,
        renderCell: ({ value }) => {
          const iso = value as string | null;
          const time = formatShortTime(iso);
          return (
            <Box
              title={iso ? new Date(iso).toLocaleString() : undefined}
              sx={{
                display: 'inline-flex',
                alignItems: 'baseline',
                gap: 0.75,
                whiteSpace: 'nowrap',
              }}
            >
              <Typography variant="caption" className="tabular-nums" sx={{ color: '#A1A1AA' }}>
                {formatShortDate(iso)}
              </Typography>
              {time && (
                <Typography variant="caption" className="tabular-nums" sx={{ color: '#71717A' }}>
                  {time}
                </Typography>
              )}
            </Box>
          );
        },
      },
      {
        field: 'views',
        headerName: 'Views',
        type: 'number',
        width: 102,
        renderCell: ({ value }) => (
          <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 600 }}>
            {formatCompactNumber(value as number)}
          </Typography>
        ),
      },
      {
        field: 'sparkline_24h',
        headerName: '24h Velocity',
        description: METRIC_TOOLTIPS.velocity24h,
        sortable: false,
        filterable: false,
        width: 110,
        renderCell: ({ row }) => (
          <InlineSparkline points={row.sparkline_24h} status={row.status_badge} />
        ),
      },
      {
        field: 'outlier_score',
        headerName: 'Outlier',
        description: METRIC_TOOLTIPS.outlier,
        type: 'number',
        width: 136,
        renderCell: ({ row }) => {
          if (row.status_badge === 'breakout') {
            return (
              <Chip
                size="small"
                icon={<Flame size={12} color="#4ADE80" />}
                label={`${formatOutlier(row.outlier_score)} Breakout`}
                sx={{
                  backgroundColor: 'rgba(34, 197, 94, 0.14)',
                  color: '#4ADE80',
                  border: '1px solid rgba(34, 197, 94, 0.3)',
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: '0.7rem',
                }}
              />
            );
          }
          if (row.status_badge === 'flatlined') {
            return (
              <Chip
                size="small"
                icon={<TrendingDown size={12} color="#FB7185" />}
                label={`${formatOutlier(row.outlier_score)} Flat`}
                sx={{
                  backgroundColor: 'rgba(244, 63, 94, 0.14)',
                  color: '#FB7185',
                  border: '1px solid rgba(244, 63, 94, 0.3)',
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: '0.7rem',
                }}
              />
            );
          }
          return (
            <Typography variant="body2" className="tabular-nums" sx={{ color: '#A1A1AA' }}>
              {formatOutlier(row.outlier_score)}
            </Typography>
          );
        },
      },
    ];

    const isLowSample = (views: number) => minViewsForRates > 0 && views < minViewsForRates;
    const lowSampleTitle = (views: number) =>
      isLowSample(views)
        ? `Low sample (${views} views < ${minViewsForRates}) — excluded from channel averages`
        : undefined;

    const shortsCols: GridColDef<VideoRow>[] = [
      {
        field: 'viewed_pct',
        headerName: 'VVSA',
        description: METRIC_TOOLTIPS.vvsa,
        type: 'number',
        width: 92,
        renderCell: ({ row, value }) => {
          const low = isLowSample(row.views);
          return (
            <Typography
              variant="body2"
              className="tabular-nums"
              title={lowSampleTitle(row.views)}
              sx={{
                color: low
                  ? '#52525B'
                  : value !== null && value !== undefined && Number(value) >= 75
                    ? '#4ADE80'
                    : '#E4E4E7',
              }}
            >
              {formatPercent(value as number | null)}
            </Typography>
          );
        },
      },
      {
        field: 'avg_pct_viewed',
        headerName: 'Retention',
        description: METRIC_TOOLTIPS.avgPctViewed,
        type: 'number',
        width: 108,
        renderCell: ({ row, value }) => (
          <Typography
            variant="body2"
            className="tabular-nums"
            title={lowSampleTitle(row.views)}
            sx={{ color: isLowSample(row.views) ? '#52525B' : undefined }}
          >
            {formatPercent(value as number | null)}
          </Typography>
        ),
      },
      {
        field: 'loop_pct',
        headerName: 'Loop %',
        description: METRIC_TOOLTIPS.loopPct,
        type: 'number',
        width: 88,
        renderCell: ({ row, value }) => (
          <Typography
            variant="body2"
            className="tabular-nums"
            title={lowSampleTitle(row.views)}
            sx={{ color: isLowSample(row.views) ? '#52525B' : '#38BDF8' }}
          >
            {formatPercent(value as number | null)}
          </Typography>
        ),
      },
      {
        field: 'likes_per_view_pct',
        headerName: 'Likes/View',
        description: METRIC_TOOLTIPS.likesPerView,
        type: 'number',
        width: 102,
        renderCell: ({ row, value }) => (
          <Typography
            variant="body2"
            className="tabular-nums"
            title={lowSampleTitle(row.views)}
            sx={{ color: isLowSample(row.views) ? '#52525B' : '#A1A1AA' }}
          >
            {formatPercent(value as number | null)}
          </Typography>
        ),
      },
    ];

    const longFormCols: GridColDef<VideoRow>[] = [
      {
        field: 'impressions',
        headerName: 'Impressions',
        description: METRIC_TOOLTIPS.impressions,
        type: 'number',
        width: 112,
        renderCell: ({ value }) => (
          <Typography variant="body2" className="tabular-nums">
            {formatCompactNumber(value as number | null)}
          </Typography>
        ),
      },
      {
        field: 'ctr_pct',
        headerName: 'CTR',
        description: METRIC_TOOLTIPS.ctr,
        type: 'number',
        width: 84,
        renderCell: ({ row, value }) => (
          <Typography
            variant="body2"
            className="tabular-nums"
            title={lowSampleTitle(row.views)}
            sx={{ color: isLowSample(row.views) ? '#52525B' : '#A78BFA' }}
          >
            {formatPercent(value as number | null)}
          </Typography>
        ),
      },
      {
        field: 'avd_seconds',
        headerName: 'AVD',
        description: METRIC_TOOLTIPS.avd,
        type: 'number',
        width: 84,
        renderCell: ({ row, value }) => (
          <Typography
            variant="body2"
            className="tabular-nums"
            title={lowSampleTitle(row.views)}
            sx={{ color: isLowSample(row.views) ? '#52525B' : undefined }}
          >
            {formatDuration(value as number | null)}
          </Typography>
        ),
      },
      {
        field: 'avg_pct_viewed',
        headerName: 'Retention',
        description: METRIC_TOOLTIPS.avgPctViewed,
        type: 'number',
        width: 98,
        renderCell: ({ row, value }) => (
          <Typography
            variant="body2"
            className="tabular-nums"
            title={lowSampleTitle(row.views)}
            sx={{ color: isLowSample(row.views) ? '#52525B' : undefined }}
          >
            {formatPercent(value as number | null)}
          </Typography>
        ),
      },
    ];

    const tailCols: GridColDef<VideoRow>[] = [
      {
        field: 'comments',
        headerName: 'Comments',
        description: METRIC_TOOLTIPS.comments,
        type: 'number',
        width: 96,
        renderCell: ({ value }) => (
          <Typography variant="body2" className="tabular-nums" sx={{ color: '#A1A1AA' }}>
            {formatCompactNumber(value as number)}
          </Typography>
        ),
      },
      {
        field: 'subs_gained',
        headerName: 'Subs',
        description: METRIC_TOOLTIPS.subs,
        type: 'number',
        width: 80,
        renderCell: ({ value }) => (
          <Typography variant="body2" className="tabular-nums" sx={{ color: '#A1A1AA' }}>
            {value ? `+${formatCompactNumber(value as number)}` : '0'}
          </Typography>
        ),
      },
      {
        field: 'tags',
        headerName: 'Tags',
        sortable: false,
        width: 170,
        renderCell: ({ row }) => {
          const entries = Object.entries(row.tags);
          if (entries.length === 0) {
            return (
              <Typography variant="caption" sx={{ color: '#52525B' }}>
                —
              </Typography>
            );
          }
          return (
            <Box sx={{ display: 'flex', gap: 0.5, overflow: 'hidden' }}>
              {entries.slice(0, 2).map(([k, v]) => (
                <Chip
                  key={k}
                  size="small"
                  label={`${k}:${v}`}
                  sx={{
                    height: 20,
                    fontSize: '0.68rem',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    color: '#D4D4D8',
                  }}
                />
              ))}
              {entries.length > 2 && (
                <Typography variant="caption" sx={{ color: '#71717A', alignSelf: 'center' }}>
                  +{entries.length - 2}
                </Typography>
              )}
            </Box>
          );
        },
      },
    ];

    if (contentType === 'short') {
      return [...baseStart, ...shortsCols, ...tailCols];
    }
    if (contentType === 'long_form') {
      return [...baseStart, ...longFormCols, ...tailCols];
    }
    return [
      ...baseStart,
      shortsCols[0], // VVSA
      longFormCols[1], // CTR
      shortsCols[1], // Retention
      longFormCols[2], // AVD
      ...tailCols,
    ];
  }, [contentType, minViewsForRates]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Filter Toolbar */}
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
        }}
      >
        <TextField
          placeholder="Search title, video ID, channel, or tag (e.g. framing:tight)…"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          sx={{ width: { xs: '100%', sm: 360 } }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Search size={15} color="#71717A" aria-hidden="true" />
              </InputAdornment>
            ),
          }}
        />

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={badgeFilter}
            onChange={(_, val) => {
              if (val) setBadgeFilter(val);
            }}
            aria-label="Filter by performance status"
          >
            <ToggleButton value="all">All ({videos.length})</ToggleButton>
            <ToggleButton value="breakout">
              Breakout ({videos.filter((v) => v.status_badge === 'breakout').length})
            </ToggleButton>
            <ToggleButton value="flatlined">
              Flatlined ({videos.filter((v) => v.status_badge === 'flatlined').length})
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>
      </Box>

      {/* Dense MUI X Data Grid */}
      <Box sx={{ width: '100%', height: { xs: 'calc(100dvh - 250px)', sm: 640 }, minHeight: 420 }}>
        <DataGrid
          rows={filteredVideos}
          columns={columns}
          getRowId={(row) => row.video_id}
          loading={loading}
          rowHeight={56}
          columnHeaderHeight={40}
          disableRowSelectionOnClick
          onRowClick={(params) => onSelectVideo(params.row.video_id)}
          initialState={{
            sorting: { sortModel: [{ field: 'views', sort: 'desc' }] },
            pagination: { paginationModel: { pageSize: 25 } },
          }}
          pageSizeOptions={[25, 50, 100]}
          localeText={{
            noRowsLabel: 'No videos match your current filters.',
          }}
        />
      </Box>
    </Box>
  );
};
