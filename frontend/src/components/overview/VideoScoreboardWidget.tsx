import React, { useMemo, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { ScoreboardStreak, VideoPerformanceScore, VideoRow } from '../../api/types';
import {
  formatCompactNumber,
  formatRelativeTime,
  formatShortDate,
  toCompactThumbnailUrl,
} from '../../utils/format';

type ScoreboardTab = 'top' | 'needs_work' | 'recent';

interface VideoScoreboardWidgetProps {
  videos: VideoRow[];
  streak?: ScoreboardStreak | null;
  loading?: boolean;
  onSelectVideo: (videoId: string) => void;
  onPrefetchVideo?: (videoId: string) => void;
}

type ScoreTier = 'breakout' | 'strong' | 'solid' | 'weak' | 'not_seeded' | 'too_early';

function getScoreTier(ps: VideoPerformanceScore | null | undefined): ScoreTier {
  if (!ps || ps.status === 'too_early') return 'too_early';
  if (ps.status === 'not_seeded') return 'not_seeded';
  if (ps.score == null) return 'too_early';
  const s = ps.score;
  if (s >= 7.5) return 'breakout';
  if (s >= 5.5) return 'strong';
  if (s >= 3.8) return 'solid';
  return 'weak';
}

function getTierColorClass(tier: ScoreTier): string {
  switch (tier) {
    case 'breakout':
      return 'bys-text-success';
    case 'strong':
      return 'bys-text-info';
    case 'solid':
      return 'bys-text-warning';
    case 'weak':
      return 'bys-text-error';
    default:
      return 'bys-text-secondary';
  }
}

function computeLocalStreak(videos: VideoRow[], threshold = 5.5): ScoreboardStreak {
  const sorted = [...videos].sort((a, b) => {
    const ta = a.published_at ? new Date(a.published_at).getTime() : 0;
    const tb = b.published_at ? new Date(b.published_at).getTime() : 0;
    return tb - ta;
  });

  let current_streak = 0;
  let best_streak = 0;
  let running = 0;
  let currentBroken = false;

  for (const v of sorted) {
    const ps = v.performance_score;
    if (!ps || ps.status === 'too_early' || (ps.status === 'scored' && ps.score === null)) continue;
    const isHit = ps.status === 'scored' && ps.score !== null && ps.score >= threshold;
    if (isHit) {
      running += 1;
      if (!currentBroken) current_streak += 1;
      if (running > best_streak) best_streak = running;
    } else {
      currentBroken = true;
      running = 0;
    }
  }

  return { current_streak, best_streak, threshold };
}

export const VideoScoreboardWidget: React.FC<VideoScoreboardWidgetProps> = React.memo(({
  videos,
  streak,
  loading,
  onSelectVideo,
  onPrefetchVideo,
}) => {
  const [activeTab, setActiveTab] = useState<ScoreboardTab>('top');
  const [expandMode, setExpandMode] = useState<'5' | '10' | 'all'>('5');

  const summary = useMemo(() => {
    const scored: number[] = [];
    let breakout = 0;
    let strong = 0;
    let solid = 0;
    let weak = 0;
    let notSeeded = 0;

    for (const v of videos) {
      const ps = v.performance_score;
      const tier = getScoreTier(ps);
      if (tier === 'breakout') {
        breakout += 1;
        if (ps?.score != null) scored.push(ps.score);
      } else if (tier === 'strong') {
        strong += 1;
        if (ps?.score != null) scored.push(ps.score);
      } else if (tier === 'solid') {
        solid += 1;
        if (ps?.score != null) scored.push(ps.score);
      } else if (tier === 'weak') {
        weak += 1;
        if (ps?.score != null) scored.push(ps.score);
      } else if (tier === 'not_seeded') {
        notSeeded += 1;
      }
    }

    const avgScore =
      scored.length > 0 ? scored.reduce((acc, s) => acc + s, 0) / scored.length : null;
    const bestScore = scored.length > 0 ? Math.max(...scored) : null;
    const distTotal = breakout + strong + solid + weak + notSeeded;

    return {
      avgScore,
      bestScore,
      scoredCount: scored.length,
      breakout,
      strong,
      solid,
      weak,
      notSeeded,
      distTotal,
    };
  }, [videos]);

  const effectiveStreak = useMemo(
    () => streak ?? computeLocalStreak(videos),
    [streak, videos],
  );

  const tabRows = useMemo(() => {
    if (activeTab === 'top') {
      return videos
        .filter((v) => v.performance_score?.status === 'scored' && v.performance_score.score != null)
        .sort((a, b) => {
          const diff = (b.performance_score?.score ?? 0) - (a.performance_score?.score ?? 0);
          return diff !== 0 ? diff : b.views - a.views;
        });
    }
    if (activeTab === 'needs_work') {
      return videos
        .filter((v) => {
          const st = v.performance_score?.status;
          return (st === 'scored' && v.performance_score?.score != null) || st === 'not_seeded';
        })
        .sort((a, b) => {
          const sa =
            a.performance_score?.status === 'not_seeded' ? 0 : (a.performance_score?.score ?? 0);
          const sb =
            b.performance_score?.status === 'not_seeded' ? 0 : (b.performance_score?.score ?? 0);
          const diff = sa - sb;
          return diff !== 0 ? diff : a.views - b.views;
        });
    }
    return [...videos].sort((a, b) => {
      const ta = a.published_at ? new Date(a.published_at).getTime() : 0;
      const tb = b.published_at ? new Date(b.published_at).getTime() : 0;
      return tb - ta;
    });
  }, [videos, activeTab]);

  const effectiveLimit =
    expandMode === 'all' ? tabRows.length : expandMode === '10' ? 10 : 5;
  const visibleRows = tabRows.slice(0, effectiveLimit);
  const avgTier: ScoreTier =
    summary.avgScore === null
      ? 'too_early'
      : summary.avgScore >= 7.5
        ? 'breakout'
        : summary.avgScore >= 5.5
          ? 'strong'
          : summary.avgScore >= 3.8
            ? 'solid'
            : 'weak';

  const handleTabChange = (val: string) => {
    setActiveTab(val as ScoreboardTab);
    setExpandMode('5');
  };

  if (loading && videos.length === 0) {
    return (
      <Card padding={5}>
        <VStack gap={4}>
          <Skeleton height={24} width={220} />
          <Skeleton height={64} />
          <Skeleton height={220} />
        </VStack>
      </Card>
    );
  }

  return (
    <Card padding={5}>
      <VStack gap={4}>
        {/* Header */}
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <VStack gap={0.5}>
            <Heading level={3} weight="semibold">
              Video Scoreboard
            </Heading>
            <Text type="supporting" color="secondary" size="xsm">
              Composite 0–10 performance across Reach, Hook &amp; Hold
            </Text>
          </VStack>

          <SegmentedControl
            label="Scoreboard view"
            size="sm"
            value={activeTab}
            onChange={handleTabChange}
          >
            <SegmentedControlItem value="top" label="Top" />
            <SegmentedControlItem value="needs_work" label="Needs Work" />
            <SegmentedControlItem value="recent" label="Recent" />
          </SegmentedControl>
        </HStack>

        {/* 3-part Summary Strip */}
        <div className="bys-scoreboard-summary">
          {/* 1. Channel Avg Score */}
          <div className="bys-scoreboard-stat">
            <span className="bys-scoreboard-stat-label">Channel Avg Score</span>
            <div className="bys-scoreboard-stat-val-row">
              <span className={`bys-scoreboard-avg mono ${getTierColorClass(avgTier)}`}>
                {summary.avgScore !== null ? summary.avgScore.toFixed(1) : '—'}
              </span>
              {summary.avgScore !== null && (
                <span className="bys-scoreboard-scale mono">/ 10</span>
              )}
            </div>
            <span className="bys-scoreboard-stat-sub mono">
              {summary.scoredCount > 0 && summary.bestScore !== null
                ? `Best ${summary.bestScore.toFixed(1)} · ${summary.scoredCount} scored`
                : 'No scored videos'}
            </span>
          </div>

          {/* 2. Tier Distribution */}
          <div className="bys-scoreboard-stat bys-scoreboard-dist">
            <span className="bys-scoreboard-stat-label">Tier Distribution</span>
            <div
              className="bys-scoreboard-dist-bar"
              role="img"
              aria-label={`Breakout ${summary.breakout}, Strong ${summary.strong}, Solid ${summary.solid}, Weak ${summary.weak}, Not Seeded ${summary.notSeeded}`}
            >
              {summary.distTotal > 0 ? (
                <>
                  {summary.breakout > 0 && (
                    <span
                      className="bys-scoreboard-seg is-breakout"
                      style={{ flex: summary.breakout }}
                      title={`Breakout (≥7.5): ${summary.breakout}`}
                    />
                  )}
                  {summary.strong > 0 && (
                    <span
                      className="bys-scoreboard-seg is-strong"
                      style={{ flex: summary.strong }}
                      title={`Strong (5.5–7.4): ${summary.strong}`}
                    />
                  )}
                  {summary.solid > 0 && (
                    <span
                      className="bys-scoreboard-seg is-solid"
                      style={{ flex: summary.solid }}
                      title={`Solid (3.8–5.4): ${summary.solid}`}
                    />
                  )}
                  {summary.weak > 0 && (
                    <span
                      className="bys-scoreboard-seg is-weak"
                      style={{ flex: summary.weak }}
                      title={`Weak (<3.8): ${summary.weak}`}
                    />
                  )}
                  {summary.notSeeded > 0 && (
                    <span
                      className="bys-scoreboard-seg is-not-seeded"
                      style={{ flex: summary.notSeeded }}
                      title={`Not Seeded: ${summary.notSeeded}`}
                    />
                  )}
                </>
              ) : (
                <span className="bys-scoreboard-seg is-empty" style={{ flex: 1 }} />
              )}
            </div>
            <div className="bys-scoreboard-legend mono">
              <span className="bys-scoreboard-legend-item">
                <i className="bys-scoreboard-dot is-breakout" />
                Breakout {summary.breakout}
              </span>
              <span className="bys-scoreboard-legend-item">
                <i className="bys-scoreboard-dot is-strong" />
                Strong {summary.strong}
              </span>
              <span className="bys-scoreboard-legend-item">
                <i className="bys-scoreboard-dot is-solid" />
                Solid {summary.solid}
              </span>
              <span className="bys-scoreboard-legend-item">
                <i className="bys-scoreboard-dot is-weak" />
                Weak {summary.weak}
              </span>
              {summary.notSeeded > 0 && (
                <span className="bys-scoreboard-legend-item is-muted">
                  <i className="bys-scoreboard-dot is-not-seeded" />
                  Not Seeded {summary.notSeeded}
                </span>
              )}
            </div>
          </div>

          {/* 3. Strong+ Streak */}
          <div className="bys-scoreboard-stat">
            <span className="bys-scoreboard-stat-label">Strong+ Streak</span>
            <div className="bys-scoreboard-stat-val-row">
              <span
                className={`bys-scoreboard-streak mono ${
                  effectiveStreak.current_streak > 0 ? 'bys-text-success' : ''
                }`}
              >
                {effectiveStreak.current_streak}
              </span>
              <span className="bys-scoreboard-streak-unit">Strong+</span>
            </div>
            <span className="bys-scoreboard-stat-sub mono">
              Best {effectiveStreak.best_streak} · ≥{effectiveStreak.threshold.toFixed(1)}
            </span>
          </div>
        </div>

        {/* Leaderboard Rows */}
        {tabRows.length === 0 ? (
          <EmptyState
            isCompact
            title={
              activeTab === 'top'
                ? 'No scored videos in this filter'
                : activeTab === 'needs_work'
                  ? 'No videos needing work in this filter'
                  : 'No videos in this filter'
            }
          />
        ) : (
          <div className="bys-scoreboard-list">
            {visibleRows.map((v, idx) => {
              const ps = v.performance_score;
              const tier = getScoreTier(ps);
              const isScored = ps?.status === 'scored' && ps.score !== null;
              const thumbSrc = toCompactThumbnailUrl(v.thumbnail_url, v.video_id, v.platform);
              const isTopThree = activeTab === 'top' && idx < 3;

              return (
                <button
                  key={v.video_id}
                  type="button"
                  className="bys-scoreboard-row"
                  onClick={() => onSelectVideo(v.video_id)}
                  onMouseEnter={() => onPrefetchVideo?.(v.video_id)}
                  onFocus={() => onPrefetchVideo?.(v.video_id)}
                >
                  <span
                    className={`bys-scoreboard-rank mono${
                      isTopThree ? ' is-highlight' : ''
                    }`}
                  >
                    {activeTab === 'recent' ? formatShortDate(v.published_at) : `#${idx + 1}`}
                  </span>

                  {thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt=""
                      width={52}
                      height={30}
                      loading="lazy"
                      decoding="async"
                      className="bys-scoreboard-thumb"
                    />
                  ) : (
                    <div className="bys-scoreboard-thumb" aria-hidden="true" />
                  )}

                  <div className="bys-scoreboard-title-col">
                    <span className="bys-scoreboard-title bys-truncate">{v.title}</span>
                    <span className="bys-scoreboard-meta mono">
                      {formatCompactNumber(v.views)} views · {formatRelativeTime(v.published_at)} ·{' '}
                      {v.content_type === 'short' ? 'Short' : 'Long'}
                    </span>
                  </div>

                  {/* Mini Reach / Hook / Hold pillars */}
                  <div className="bys-scoreboard-pillars" aria-hidden="true">
                    {(ps?.pillars ?? []).map((pillar) => {
                      const pct =
                        pillar.score !== null
                          ? Math.max(0, Math.min(100, Math.round(pillar.score * 10)))
                          : 0;
                      const fillTone =
                        pillar.score === null
                          ? 'muted'
                          : pillar.score >= 7.5
                            ? 'success'
                            : pillar.score >= 3.8
                              ? 'neutral'
                              : 'error';
                      return (
                        <div
                          key={pillar.key}
                          className="bys-scoreboard-mini-pillar"
                          title={`${pillar.label}: ${pillar.value_display} (Target ${pillar.target_display}) · Score ${pillar.score !== null ? pillar.score.toFixed(1) : '—'}`}
                        >
                          <span className="bys-scoreboard-mini-label">{pillar.label}</span>
                          <div className="bys-score-bar-track">
                            <div
                              className={`bys-score-bar-fill bys-score-bar-fill--${fillTone}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <span className={`bys-scoreboard-verdict is-${tier}`}>
                    {ps?.verdict ?? 'Too Early'}
                  </span>

                  <span className={`bys-scoreboard-score mono ${getTierColorClass(tier)}`}>
                    {isScored ? ps!.score!.toFixed(1) : '—'}
                  </span>
                </button>
              );
            })}

            {tabRows.length > 5 && (
              <div className="bys-scoreboard-footer">
                {effectiveLimit < tabRows.length ? (
                  <HStack gap={2} vAlign="center">
                    {expandMode === '5' && tabRows.length > 10 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        label="Show 10"
                        onClick={() => setExpandMode('10')}
                      />
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      label={`Show all (${tabRows.length})`}
                      onClick={() => setExpandMode('all')}
                    />
                  </HStack>
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    label="Show less"
                    onClick={() => setExpandMode('5')}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </VStack>
    </Card>
  );
});

VideoScoreboardWidget.displayName = 'VideoScoreboardWidget';
