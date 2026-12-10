import { describe, expect, it } from 'vitest';
import {
  clampDpr,
  computeBarGeometry,
  computeNiceTicks,
  computeNumericDomain,
  computeTooltipPosition,
  hitTestAreaIndex,
  hitTestBarSlot,
  hitTestScatterPoint,
} from './CanvasCharts';

describe('CanvasCharts pure helpers', () => {
  it('clampDpr clamps DPR safely between 1 and 3', () => {
    expect(clampDpr(undefined)).toBe(1);
    expect(clampDpr(0)).toBe(1);
    expect(clampDpr(-2)).toBe(1);
    expect(clampDpr(1.5)).toBe(1.5);
    expect(clampDpr(2)).toBe(2);
    expect(clampDpr(4.5)).toBe(3);
  });

  it('computeNumericDomain handles negative values, extendDomain, and span === 0 safety', () => {
    expect(computeNumericDomain([-12, 4, 25], { includeZero: true })).toEqual([-12, 25]);
    expect(computeNumericDomain([-12, -3], { includeZero: true })).toEqual([-12, 0]);
    expect(computeNumericDomain([0, 0], { includeZero: true })).toEqual([0, 1]);
    expect(computeNumericDomain([42])).toEqual([41, 43]);
    expect(
      computeNumericDomain([1.1, 1.4], { extendValues: [1.8] }),
    ).toEqual([1.1, 1.8]);
    expect(
      computeNumericDomain([10, 20], { explicitDomain: [5, 5] }),
    ).toEqual([4, 6]);
  });

  it('computeNiceTicks respects allowDecimals=false for integer index axes', () => {
    const intTicks = computeNiceTicks(0, 3, 5, false);
    expect(intTicks.every((t) => Number.isInteger(t))).toBe(true);
    expect(intTicks[0]).toBe(0);
    expect(intTicks[intTicks.length - 1]).toBe(3);
  });

  it('computeBarGeometry draws positive bars upward and negative bars downward from y=0, skipping nulls', () => {
    const rows = [
      { id: 'a', val: 50, extra: null as number | null },
      { id: 'b', val: -25, extra: 10 },
      { id: 'c', val: null as number | null, extra: 20 },
    ];
    const plot = { x: 40, y: 10, w: 300, h: 150 };
    const { slots, bars, yZero } = computeBarGeometry(
      rows,
      [{ dataKey: 'val' }, { dataKey: 'extra' }],
      plot,
      -50,
      50,
    );

    expect(slots).toHaveLength(3);
    // y=0 is midpoint between -50 and 50: 10 + 75 = 85
    expect(yZero).toBeCloseTo(85, 5);

    const aVal = bars.find((b) => b.rowIndex === 0 && b.seriesIndex === 0)!;
    expect(aVal.isNegative).toBe(false);
    expect(aVal.y).toBeCloseTo(10, 5);
    expect(aVal.y + aVal.h).toBeCloseTo(yZero, 5);

    const bVal = bars.find((b) => b.rowIndex === 1 && b.seriesIndex === 0)!;
    expect(bVal.isNegative).toBe(true);
    expect(bVal.y).toBeCloseTo(yZero, 5);
    expect(bVal.h).toBeCloseTo(37.5, 5);

    // Null entries are skipped cleanly
    expect(bars.find((b) => b.rowIndex === 0 && b.seriesIndex === 1)).toBeUndefined();
    expect(bars.find((b) => b.rowIndex === 2 && b.seriesIndex === 0)).toBeUndefined();
  });

  it('hitTest helpers locate bar slots, scatter points within radius, and area indices', () => {
    const slots = [
      { rowIndex: 0, slotX: 40, slotW: 50, centerX: 65 },
      { rowIndex: 1, slotX: 90, slotW: 50, centerX: 115 },
    ];
    expect(hitTestBarSlot(105, 50, slots, 10, 200)).toBe(1);
    expect(hitTestBarSlot(10, 50, slots, 10, 200)).toBeNull();

    const scatterPts = [
      { index: 0, cx: 100, cy: 100 },
      { index: 1, cx: 140, cy: 110 },
    ];
    expect(hitTestScatterPoint(108, 106, scatterPts, 18)).toBe(0);
    expect(hitTestScatterPoint(200, 200, scatterPts, 18)).toBeNull();

    const areaPts = [
      { index: 0, cx: 40, cy: 80 },
      { index: 1, cx: 140, cy: 50 },
    ];
    expect(hitTestAreaIndex(118, areaPts, 40, 200)).toBe(1);
    expect(hitTestAreaIndex(5, areaPts, 40, 200)).toBeNull();

    // Touch scrubbing clamps cleanly to edge columns and tolerates vertical finger drift
    expect(hitTestBarSlot(5, 240, slots, 10, 200, true)).toBe(0);
    expect(hitTestBarSlot(220, -20, slots, 10, 200, true)).toBe(1);
    expect(hitTestAreaIndex(5, areaPts, 40, 200, true)).toBe(0);
    expect(hitTestAreaIndex(260, areaPts, 40, 200, true)).toBe(1);
  });

  it('computeTooltipPosition floats touch tooltips above the chart centered over the column', () => {
    const pos = computeTooltipPosition(
      {
        localX: 100,
        localY: 90,
        containerRect: { left: 16, right: 359, top: 220, bottom: 380, width: 343, height: 160 },
        isTouch: true,
      },
      { width: 140, height: 56 },
      { width: 375, height: 812 },
    );
    expect(pos.left).toBe(46); // 16 + 100 - 70
    expect(pos.top).toBe(156); // 220 - 56 - 8 (above chart, never under finger)

    // Near top of viewport: falls back below chart if above-finger doesn't fit
    const nearTop = computeTooltipPosition(
      {
        localX: 10,
        localY: 20,
        containerRect: { left: 16, right: 359, top: 20, bottom: 180, width: 343, height: 160 },
        isTouch: true,
      },
      { width: 140, height: 56 },
      { width: 375, height: 812 },
    );
    expect(nearTop.left).toBe(8); // clamped to viewport margin
    expect(nearTop.top).toBe(188); // 180 + 8 (below chart)
  });
});
