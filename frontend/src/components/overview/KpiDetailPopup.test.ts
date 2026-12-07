import { describe, expect, it } from 'vitest';
import type { VideoRow } from '../../api/types';
import {
  buildHookScatterData,
  buildOutlierDistributionData,
  buildRetentionScatterData,
  computeBreakoutDna,
} from './KpiDetailPopup';

function makeVideo(overrides: Partial<VideoRow> = {}): VideoRow {
  return {
    video_id: 'v1',
    channel_id: 'ch1',
    channel_name: 'Test Channel',
    platform: 'youtube',
    title: 'Sample Video',
    thumbnail_url: null,
    published_at: '2026-12-01T12:00:00Z',
    age_hours: 48,
    duration_seconds: 60,
    content_type: 'short',
    views: 500,
    realtime_views_48h: 120,
    realtime_views_60m: 5,
    likes: 20,
    comments: 2,
    shares: 1,
    watch_time_hours: 10,
    subs_gained: 3,
    impressions: 1000,
    ctr_pct: 5.5,
    avd_seconds: 45,
    avg_pct_viewed: 85,
    viewed_pct: 70,
    swiped_away_pct: 30,
    loop_pct: 10,
    likes_per_view_pct: 4,
    outlier_score: 1.5,
    status_badge: 'normal',
    views_per_hour: 10,
    sparkline_24h: [],
    tags: {},
    notes: '',
    source: 'youtube_api',
    last_synced_at: '2026-12-02T00:00:00Z',
    ...overrides,
  };
}

describe('KpiDetailPopup pure helpers', () => {
  it('buildHookScatterData excludes <minViews and uses ctr_pct for long_form vs viewed_pct otherwise', () => {
    const videos: VideoRow[] = [
      makeVideo({ video_id: 'low', views: 50, ctr_pct: 12, viewed_pct: 90 }),
      makeVideo({ video_id: 'ok1', views: 500, ctr_pct: 8.2, viewed_pct: 72, status_badge: 'breakout' }),
      makeVideo({ video_id: 'null_ctr', views: 500, ctr_pct: null, viewed_pct: 60 }),
    ];

    const longRes = buildHookScatterData(videos, 'long_form', 100);
    expect(longRes.excludedLowViewCount).toBe(1);
    expect(longRes.points).toHaveLength(1);
    expect(longRes.points[0]).toMatchObject({
      video_id: 'ok1',
      hookPct: 8.2,
      status_badge: 'breakout',
    });

    const shortRes = buildHookScatterData(videos, 'short', 100);
    expect(shortRes.excludedLowViewCount).toBe(1);
    expect(shortRes.points).toHaveLength(2);
    expect(shortRes.points.map((p) => p.hookPct)).toEqual([72, 60]);

    expect(buildHookScatterData([], 'all', 100)).toEqual({
      points: [],
      excludedLowViewCount: 0,
    });
  });

  it('buildRetentionScatterData filters <minViews and missing duration/APV', () => {
    const videos: VideoRow[] = [
      makeVideo({ video_id: 'low', views: 99, duration_seconds: 30, avg_pct_viewed: 95 }),
      makeVideo({ video_id: 'missing_dur', views: 200, duration_seconds: null, avg_pct_viewed: 80 }),
      makeVideo({ video_id: 'missing_apv', views: 200, duration_seconds: 40, avg_pct_viewed: null }),
      makeVideo({
        video_id: 'valid',
        views: 1500,
        duration_seconds: 45,
        avg_pct_viewed: 92.4,
        avd_seconds: 41,
        status_badge: 'breakout',
      }),
    ];

    const res = buildRetentionScatterData(videos, 100);
    expect(res.excludedLowViewCount).toBe(1);
    expect(res.points).toHaveLength(1);
    expect(res.points[0]).toMatchObject({
      video_id: 'valid',
      duration_seconds: 45,
      avg_pct_viewed: 92.4,
      avd_seconds: 41,
    });

    expect(buildRetentionScatterData([], 100)).toEqual({
      points: [],
      excludedLowViewCount: 0,
    });
  });

  it('buildOutlierDistributionData orders chronologically and drops null outlier_score', () => {
    const videos: VideoRow[] = [
      makeVideo({ video_id: 'b', published_at: '2026-12-03T10:00:00Z', outlier_score: 2.4, status_badge: 'breakout' }),
      makeVideo({ video_id: 'none', published_at: '2026-12-02T10:00:00Z', outlier_score: null }),
      makeVideo({ video_id: 'a', published_at: '2026-12-01T10:00:00Z', outlier_score: 0.7, status_badge: 'flatlined' }),
    ];

    const points = buildOutlierDistributionData(videos);
    expect(points.map((p) => p.video_id)).toEqual(['a', 'b']);
    expect(points.map((p) => p.index)).toEqual([0, 1]);
    expect(points[1].outlier_score).toBe(2.4);
    expect(buildOutlierDistributionData([])).toEqual([]);
  });

  it('computeBreakoutDna computes breakout vs rest averages for short and long_form', () => {
    const videos: VideoRow[] = [
      makeVideo({
        video_id: 'b1',
        status_badge: 'breakout',
        ctr_pct: 9,
        viewed_pct: 80,
        avg_pct_viewed: 95,
        duration_seconds: 30,
      }),
      makeVideo({
        video_id: 'b2',
        status_badge: 'breakout',
        ctr_pct: 7,
        viewed_pct: 70,
        avg_pct_viewed: 85,
        duration_seconds: 50,
      }),
      makeVideo({
        video_id: 'r1',
        status_badge: 'normal',
        ctr_pct: 4,
        viewed_pct: 50,
        avg_pct_viewed: 60,
        duration_seconds: 20,
      }),
      makeVideo({
        video_id: 'r2',
        status_badge: 'flatlined',
        ctr_pct: null,
        viewed_pct: null,
        avg_pct_viewed: 40,
        duration_seconds: 40,
      }),
    ];

    const shortDna = computeBreakoutDna(videos, 'short');
    expect(shortDna.breakouts).toEqual({
      count: 2,
      avgHookPct: 75,
      avgRetentionPct: 90,
      avgDurationSeconds: 40,
    });
    expect(shortDna.rest).toEqual({
      count: 2,
      avgHookPct: 50,
      avgRetentionPct: 50,
      avgDurationSeconds: 30,
    });

    const longDna = computeBreakoutDna(videos, 'long_form');
    expect(longDna.breakouts.avgHookPct).toBe(8);
    expect(longDna.rest.avgHookPct).toBe(4);

    expect(computeBreakoutDna([], 'all')).toEqual({
      breakouts: { count: 0, avgHookPct: null, avgRetentionPct: null, avgDurationSeconds: null },
      rest: { count: 0, avgHookPct: null, avgRetentionPct: null, avgDurationSeconds: null },
    });
  });
});
