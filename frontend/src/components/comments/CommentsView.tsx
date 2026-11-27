import React, { useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  InputAdornment,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { Heart, MessageSquare, RefreshCw, Search, ThumbsUp } from 'lucide-react';
import { useComments, useHeartComment, useSyncComments } from '../../hooks/useDashboardData';
import type { ContentFilter, DateRangeFilter } from '../../api/types';
import { formatCompactNumber } from '../../utils/format';

interface CommentsViewProps {
  channelId: string;
  contentType: ContentFilter;
  dateRange: DateRangeFilter;
  onSelectVideo: (videoId: string) => void;
}

export const CommentsView: React.FC<CommentsViewProps> = ({
  channelId,
  contentType,
  dateRange,
  onSelectVideo,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'unhearted' | 'hearted'>('all');
  const [search, setSearch] = useState('');
  const [busyCommentId, setBusyCommentId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const commentsQuery = useComments({
    channel_id: channelId,
    hearted: filterMode === 'all' ? undefined : filterMode === 'hearted',
    content_type: contentType,
    date_range: dateRange,
  });
  const syncMutation = useSyncComments();
  const heartMutation = useHeartComment();

  const comments = commentsQuery.data ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return comments;
    return comments.filter(
      (c) =>
        c.text.toLowerCase().includes(q) ||
        c.author_name.toLowerCase().includes(q) ||
        (c.video_title ?? '').toLowerCase().includes(q),
    );
  }, [comments, search]);

  const handleSync = () => {
    setErrorMsg(null);
    syncMutation.mutate(
      { channel_id: channelId },
      {
        onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to sync comments'),
      },
    );
  };

  const handleToggleHeart = (commentId: string, nextHeart: boolean) => {
    setErrorMsg(null);
    setBusyCommentId(commentId);
    heartMutation.mutate(
      { commentId, heart: nextHeart },
      {
        onError: (err) =>
          setErrorMsg(err instanceof Error ? err.message : 'Failed to update Creator Heart'),
        onSettled: () => setBusyCommentId(null),
      },
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25 }}>
      {/* Header & Controls */}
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
          <Typography variant="h5">Comments</Typography>
          <Typography variant="body2" sx={{ color: '#A1A1AA' }}>
            View comments from YouTube Studio and toggle Creator Hearts directly.
          </Typography>
        </Box>

        <Button
          variant="contained"
          size="small"
          disabled={syncMutation.isPending}
          onClick={handleSync}
          startIcon={
            <RefreshCw
              size={14}
              style={{ animation: syncMutation.isPending ? 'spin 1s linear infinite' : undefined }}
            />
          }
        >
          {syncMutation.isPending ? 'Fetching from Studio…' : 'Sync Comments'}
        </Button>
      </Box>

      {errorMsg && <Alert severity="error">{errorMsg}</Alert>}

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
          placeholder="Search comment text, author, or video title…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ width: { xs: '100%', sm: 340 } }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Search size={15} color="#71717A" aria-hidden="true" />
              </InputAdornment>
            ),
          }}
        />

        <ToggleButtonGroup
          exclusive
          size="small"
          value={filterMode}
          onChange={(_, val) => {
            if (val) setFilterMode(val);
          }}
          aria-label="Filter comments by heart status"
        >
          <ToggleButton value="all">All ({comments.length})</ToggleButton>
          <ToggleButton value="unhearted">Not Hearted</ToggleButton>
          <ToggleButton value="hearted">Hearted</ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {filtered.length === 0 ? (
        <Card>
          <CardContent sx={{ py: 6, textAlign: 'center' }}>
            <MessageSquare size={26} color="#71717A" style={{ marginBottom: 10 }} aria-hidden="true" />
            <Typography variant="h6" sx={{ mb: 0.75 }}>
              {comments.length === 0 ? 'No comments cached yet' : 'No comments match your filter'}
            </Typography>
            <Typography variant="body2" sx={{ color: '#A1A1AA', mb: 2 }}>
              {comments.length === 0
                ? 'Click Sync Comments to pull your latest comments directly from YouTube Studio.'
                : 'Try switching the filter or clearing your search query.'}
            </Typography>
            {comments.length === 0 && (
              <Button variant="outlined" size="small" onClick={handleSync} disabled={syncMutation.isPending}>
                Sync Comments Now
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <Stack spacing={1.25}>
          {filtered.map((c) => {
            const isToggling = busyCommentId === c.comment_id;
            return (
              <Card key={c.comment_id}>
                <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
                  <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
                    <Avatar
                      src={c.author_avatar_url ?? undefined}
                      alt={c.author_name}
                      sx={{ width: 34, height: 34, fontSize: '0.8rem', bgcolor: '#1E1E24' }}
                    >
                      {c.author_name.slice(0, 2).toUpperCase()}
                    </Avatar>

                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: '#FAFAFA' }}>
                          {c.author_name}
                        </Typography>
                        {c.published_text && (
                          <Typography variant="caption" sx={{ color: '#71717A' }}>
                            {c.published_text}
                          </Typography>
                        )}
                        {c.video_id && (
                          <Chip
                            size="small"
                            label={c.video_title || c.video_id}
                            onClick={() => onSelectVideo(c.video_id!)}
                            sx={{
                              height: 20,
                              maxWidth: 280,
                              fontSize: '0.68rem',
                              backgroundColor: 'rgba(255,255,255,0.06)',
                              color: '#A1A1AA',
                              cursor: 'pointer',
                              '&:hover': { color: '#FAFAFA', backgroundColor: 'rgba(255,255,255,0.1)' },
                            }}
                          />
                        )}
                      </Box>

                      <Typography
                        variant="body2"
                        sx={{ color: '#E4E4E7', whiteSpace: 'pre-wrap', mb: 1.25 }}
                      >
                        {c.text}
                      </Typography>

                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                        <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, color: '#A1A1AA' }}>
                          <ThumbsUp size={13} strokeWidth={1.75} aria-hidden="true" />
                          <Typography variant="caption" className="tabular-nums">
                            {formatCompactNumber(c.like_count)}
                          </Typography>
                        </Box>

                        <Tooltip
                          title={c.is_hearted ? 'Remove Creator Heart on YouTube' : 'Give Creator Heart on YouTube'}
                          arrow
                        >
                          <Button
                            size="small"
                            variant={c.is_hearted ? 'contained' : 'outlined'}
                            disabled={isToggling}
                            onClick={() => handleToggleHeart(c.comment_id, !c.is_hearted)}
                            startIcon={
                              <Heart
                                size={13}
                                strokeWidth={2}
                                fill={c.is_hearted ? '#F43F5E' : 'none'}
                                color={c.is_hearted ? '#F43F5E' : '#A1A1AA'}
                              />
                            }
                            sx={{
                              minHeight: 26,
                              py: 0.25,
                              px: 1.1,
                              fontSize: '0.72rem',
                              ...(c.is_hearted
                                ? {
                                    backgroundColor: 'rgba(244, 63, 94, 0.16)',
                                    color: '#FB7185',
                                    border: '1px solid rgba(244, 63, 94, 0.35)',
                                    '&:hover': { backgroundColor: 'rgba(244, 63, 94, 0.24)' },
                                  }
                                : {}),
                            }}
                          >
                            {isToggling ? 'Updating…' : c.is_hearted ? 'Hearted' : 'Heart'}
                          </Button>
                        </Tooltip>
                      </Box>
                    </Box>
                  </Box>
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      )}
    </Box>
  );
};
