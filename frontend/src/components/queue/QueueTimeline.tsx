import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { QueueItem } from '../../api/types';
import { formatCountdown } from '../../utils/format';

interface QueueTimelineProps {
  items: QueueItem[];
}

const DONE = new Set(['published', 'uploaded', 'live', 'failed', 'error']);
const DAY_MS = 86_400_000;
const DAY_PX = 480;
const CARD_W = 108;
const CARD_H = 84;
const CARD_GAP = 10;
const STEM = 26;
const AXIS_PAD = 36;

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

interface PlacedEvent {
  item: QueueItem;
  at: Date;
  x: number;
  side: 'top' | 'bottom';
  cardLeft: number;
}

export const QueueTimeline: React.FC<QueueTimelineProps> = ({ items }) => {
  const [now, setNow] = useState(() => new Date());
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const layout = useMemo(() => {
    const origin = startOfDay(now);
    const upcoming = items
      .filter((i) => i.scheduled_for && !DONE.has(i.status))
      .map((i) => ({ item: i, at: new Date(i.scheduled_for!) }))
      .filter((e) => !Number.isNaN(e.at.getTime()) && e.at >= origin)
      .sort((a, b) => a.at.getTime() - b.at.getTime());

    if (upcoming.length === 0) return null;

    const lastDay = startOfDay(upcoming[upcoming.length - 1].at);
    const dayCount = Math.round((lastDay.getTime() - origin.getTime()) / DAY_MS) + 1;
    const baseWidth = dayCount * DAY_PX;
    const toX = (d: Date) => ((d.getTime() - origin.getTime()) / DAY_MS) * DAY_PX;

    // Strictly 1 row above and 1 row below: alternate sides and nudge horizontally
    // on the same side when two cards would overlap.
    const lastRight: Record<'top' | 'bottom', number> = { top: -Infinity, bottom: -Infinity };
    let maxRight = baseWidth;
    const placed: PlacedEvent[] = upcoming.map(({ item, at }, idx) => {
      const x = toX(at);
      const side: 'top' | 'bottom' = idx % 2 === 0 ? 'top' : 'bottom';
      const idealLeft = Math.max(4, x - CARD_W / 2);
      const cardLeft = Math.max(idealLeft, lastRight[side] + CARD_GAP);
      lastRight[side] = cardLeft + CARD_W;
      if (lastRight[side] + 16 > maxRight) {
        maxRight = lastRight[side] + 16;
      }
      return { item, at, x, side, cardLeft };
    });

    const axisY = AXIS_PAD + CARD_H + STEM;
    const height = axisY + STEM + CARD_H + AXIS_PAD;

    const counts = new Array<number>(dayCount).fill(0);
    for (const e of placed) {
      counts[Math.floor((e.at.getTime() - origin.getTime()) / DAY_MS)] += 1;
    }
    const days = counts.map((count, i) => ({
      date: new Date(origin.getTime() + i * DAY_MS),
      count,
    }));

    const nowX = toX(now);
    const next = upcoming.find((e) => e.at >= now);
    return { placed, days, width: maxRight, height, axisY, nowX, next };
  }, [items, now]);

  // Start scrolled so "now" is near the left edge.
  useEffect(() => {
    if (scrollRef.current && layout) {
      scrollRef.current.scrollLeft = Math.max(0, layout.nowX - 80);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout === null]);

  if (!layout) return null;

  const { placed, days, width, height, axisY, nowX, next } = layout;
  const timeFmt = (d: Date) =>
    d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <Card padding={5}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <Heading level={3} weight="semibold">
            Upload Timeline
          </Heading>
          {next && (
            <Text type="supporting" color="secondary" size="xsm" hasTabularNumbers>
              Next upload {formatCountdown(next.item.scheduled_for)} · {next.item.title}
            </Text>
          )}
        </HStack>

        <div className="bys-tl-scroll" ref={scrollRef}>
          <div className="bys-tl-canvas" style={{ width, height }}>
            {/* Day bands */}
            {days.map((d, i) => {
              const isToday = i === 0;
              return (
                <div
                  key={d.date.toISOString()}
                  className={`bys-tl-band${i % 2 ? ' is-alt' : ''}${d.count === 0 ? ' is-empty' : ''}${isToday ? ' is-today' : ''}`}
                  style={{ left: i * DAY_PX, width: DAY_PX }}
                >
                  <div className="bys-tl-band-label">
                    <span className="bys-tl-band-day">
                      {isToday ? 'Today' : d.date.toLocaleDateString(undefined, { weekday: 'short' })}
                    </span>
                    <span className="bys-tl-band-date">
                      {d.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </span>
                    <span className="bys-tl-band-count">{d.count}</span>
                  </div>
                  {d.count === 0 && (
                    <div className="bys-tl-band-gap" style={{ top: axisY + 10 }}>
                      No uploads
                    </div>
                  )}
                </div>
              );
            })}

            {/* Axis */}
            <div className="bys-tl-axis" style={{ top: axisY }} />
            {days.map((_, i) => (
              <div key={`tick-${i}`} className="bys-tl-tick" style={{ left: i * DAY_PX, top: axisY - 5 }} />
            ))}

            {/* Stems */}
            <svg className="bys-tl-stems" width={width} height={height} aria-hidden="true">
              {placed.map((e) => {
                const cardTop = e.side === 'top' ? axisY - STEM - CARD_H : axisY + STEM;
                const y2 = e.side === 'top' ? cardTop + CARD_H : cardTop;
                const x2 = e.cardLeft + CARD_W / 2;
                return (
                  <line
                    key={e.item.id}
                    x1={e.x}
                    y1={axisY}
                    x2={x2}
                    y2={y2}
                    stroke="var(--color-text-secondary)"
                    strokeWidth={1}
                    strokeDasharray="3 3"
                    opacity={0.6}
                  />
                );
              })}
            </svg>

            {/* Now marker */}
            <div className="bys-tl-now" style={{ left: nowX, top: 0, height }}>
              <span className="bys-tl-now-label" style={{ top: axisY - 26 }}>
                Now {timeFmt(now)}
              </span>
            </div>

            {/* Events */}
            {placed.map((e) => {
              const isPast = e.at < now;
              const cardTop = e.side === 'top' ? axisY - STEM - CARD_H : axisY + STEM;
              const studioHref =
                e.item.video_id && e.item.platform === 'youtube'
                  ? `https://studio.youtube.com/video/${e.item.video_id}/edit`
                  : null;
              const cardInner = (
                <>
                  {e.item.thumbnail_url ? (
                    <img src={e.item.thumbnail_url} alt="" loading="lazy" className="bys-tl-thumb" />
                  ) : (
                    <div className="bys-tl-thumb" />
                  )}
                  <div className="bys-tl-meta">
                    <span className="bys-tl-time">{timeFmt(e.at)}</span>
                    <span className="bys-tl-format">
                      {e.item.content_type === 'short' ? 'Short' : 'Long'}
                    </span>
                  </div>
                </>
              );
              return (
                <React.Fragment key={e.item.id}>
                  <div
                    className={`bys-tl-dot${isPast ? ' is-past' : ''}`}
                    style={{ left: e.x, top: axisY }}
                    title={`${timeFmt(e.at)} · ${e.item.title}`}
                  />
                  {studioHref ? (
                    <a
                      href={studioHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`bys-tl-card${isPast ? ' is-past' : ''}`}
                      style={{
                        left: e.cardLeft,
                        top: cardTop,
                        width: CARD_W,
                        height: CARD_H,
                        textDecoration: 'none',
                        color: 'inherit',
                        cursor: 'pointer',
                      }}
                      title={`${timeFmt(e.at)} · ${e.item.title} — Open in YouTube Studio`}
                    >
                      {cardInner}
                    </a>
                  ) : (
                    <div
                      className={`bys-tl-card${isPast ? ' is-past' : ''}`}
                      style={{ left: e.cardLeft, top: cardTop, width: CARD_W, height: CARD_H }}
                      title={`${timeFmt(e.at)} · ${e.item.title}`}
                    >
                      {cardInner}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </VStack>
    </Card>
  );
};
