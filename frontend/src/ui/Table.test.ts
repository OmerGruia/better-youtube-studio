import { describe, expect, it } from 'vitest';
import { clampTablePage, pixel, proportional, sortTableRows } from './Table';

describe('Table pure helpers', () => {
  it('sortTableRows negates comparator result when direction is descending', () => {
    const rows = [
      { id: 'b', views: 200 },
      { id: 'a', views: 100 },
      { id: 'c', views: 300 },
    ];
    const comparators = {
      views: (x: { views: number }, y: { views: number }) => x.views - y.views,
    };

    const asc = sortTableRows(rows, [{ sortKey: 'views', direction: 'ascending' }], comparators);
    expect(asc.map((r) => r.id)).toEqual(['a', 'b', 'c']);

    const desc = sortTableRows(rows, [{ sortKey: 'views', direction: 'descending' }], comparators);
    expect(desc.map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  it('clampTablePage clamps out-of-range page numbers safely', () => {
    expect(clampTablePage(0, 50, 25)).toBe(1);
    expect(clampTablePage(2, 50, 25)).toBe(2);
    expect(clampTablePage(9, 50, 25)).toBe(2);
    expect(clampTablePage(3, 0, 25)).toBe(1);
  });

  it('pixel and proportional return exact width specs', () => {
    expect(pixel(120)).toEqual({ kind: 'pixel', width: 120 });
    expect(proportional(2.4, { minWidth: 260 })).toEqual({
      kind: 'proportional',
      weight: 2.4,
      minWidth: 260,
    });
  });
});
