import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './client';

describe('api client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('omits "all" filters from overview and video list query strings', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [],
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.listVideos({
      channel_id: 'all',
      platform: 'all',
      content_type: 'short',
      date_range: '28d',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/videos?content_type=short&date_range=28d',
      undefined,
    );

    await api.getOverview({
      channel_id: 'all',
      platform: 'all',
      content_type: 'all',
      date_range: '28d',
      include_videos: true,
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/analytics/overview?content_type=all&date_range=28d&include_videos=true',
      undefined,
    );
  });

  it('passes specific channel_id and platform filters and encodes path segments', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ deleted: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await api.listComments({
      channel_id: 'yt-main',
      platform: 'youtube',
      hearted: false,
      content_type: 'all',
      date_range: '7d',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/comments?channel_id=yt-main&platform=youtube&hearted=false&content_type=all&date_range=7d',
      undefined,
    );

    await api.deleteChannel('ch/with spaces');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/channels/ch%2Fwith%20spaces', {
      method: 'DELETE',
    });
  });

  it('surfaces FastAPI JSON detail messages on HTTP errors', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ detail: 'Disallowed queue feed source.' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(api.updateSettings({ queue_feed_source: '/etc/passwd' })).rejects.toThrow(
      'Disallowed queue feed source.',
    );
  });
});
