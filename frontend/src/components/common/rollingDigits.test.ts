import { describe, expect, it } from 'vitest';
import {
  buildDigitTrack,
  computeRollingTokens,
  inferRollDirection,
} from './rollingDigits';

describe('inferRollDirection', () => {
  it('prefers explicit finite numeric values when they differ', () => {
    expect(inferRollDirection(100, 120, '100', '120')).toBe('up');
    expect(inferRollDirection(120, 100, '120', '100')).toBe('down');
    expect(inferRollDirection(-10, -2, '-10', '-2')).toBe('up');
    expect(inferRollDirection(5, -3, '+5', '-3')).toBe('down');
  });

  it('falls back to parsing formatted strings with commas and K/M/B suffixes', () => {
    expect(inferRollDirection(null, null, '999', '1,000')).toBe('up');
    expect(inferRollDirection(undefined, undefined, '12.4K', '12.3K')).toBe('down');
    expect(inferRollDirection(null, 500, '900K', '1.2M')).toBe('up');
    expect(inferRollDirection(100, 100, '1.5B', '900M')).toBe('down');
  });

  it('defaults to up when values are equal or unparseable', () => {
    expect(inferRollDirection(42, 42, '42', '42')).toBe('up');
    expect(inferRollDirection(null, null, '—', '—')).toBe('up');
  });
});

describe('buildDigitTrack', () => {
  it('returns a static single-digit track when prevDigit === nextDigit', () => {
    expect(buildDigitTrack(5, 5, 'up')).toEqual({
      digits: [5],
      fromPercent: 0,
      toPercent: 0,
    });
    expect(buildDigitTrack(0, 0, 'down')).toEqual({
      digits: [0],
      fromPercent: 0,
      toPercent: 0,
    });
  });

  it('builds upward tracks including 9->0 wrap-around', () => {
    const simple = buildDigitTrack(2, 5, 'up');
    expect(simple.digits).toEqual([2, 3, 4, 5]);
    expect(simple.fromPercent).toBe(0);
    expect(simple.toPercent).toBe(-75);

    const wrap = buildDigitTrack(8, 2, 'up');
    expect(wrap.digits).toEqual([8, 9, 0, 1, 2]);
    expect(wrap.fromPercent).toBe(0);
    expect(wrap.toPercent).toBe(-80);
  });

  it('builds downward tracks in top-to-bottom DOM order including 0->9 wrap-around', () => {
    const simple = buildDigitTrack(5, 2, 'down');
    expect(simple.digits).toEqual([2, 3, 4, 5]);
    expect(simple.fromPercent).toBe(-75);
    expect(simple.toPercent).toBe(0);

    const wrap = buildDigitTrack(2, 8, 'down');
    expect(wrap.digits).toEqual([8, 9, 0, 1, 2]);
    expect(wrap.fromPercent).toBe(-80);
    expect(wrap.toPercent).toBe(0);
  });
});

describe('computeRollingTokens', () => {
  it('animates only changed digits for same-length numbers with right-to-left stagger', () => {
    const tokens = computeRollingTokens('123', '128', 'up');
    expect(tokens).toHaveLength(3);

    expect(tokens[0]).toMatchObject({
      kind: 'digit',
      char: '1',
      animate: false,
      digits: [1],
      delayMs: 50,
    });
    expect(tokens[1]).toMatchObject({
      kind: 'digit',
      char: '2',
      animate: false,
      digits: [2],
      delayMs: 25,
    });
    expect(tokens[2]).toMatchObject({
      kind: 'digit',
      char: '8',
      animate: true,
      digits: [3, 4, 5, 6, 7, 8],
      delayMs: 0,
    });
  });

  it('handles digit growth 999 -> 1,000 by aligning from the right and rolling new leading digit from 0', () => {
    const tokens = computeRollingTokens('999', '1,000', 'up');
    expect(tokens.map((t) => t.char)).toEqual(['1', ',', '0', '0', '0']);

    expect(tokens[0]).toMatchObject({
      kind: 'digit',
      char: '1',
      animate: true,
      digits: [0, 1],
      delayMs: 75,
    });
    expect(tokens[1]).toMatchObject({
      kind: 'static',
      char: ',',
    });
    expect(tokens[2]).toMatchObject({
      kind: 'digit',
      char: '0',
      animate: true,
      digits: [9, 0],
      delayMs: 50,
    });
    expect(tokens[3]).toMatchObject({
      kind: 'digit',
      char: '0',
      animate: true,
      digits: [9, 0],
      delayMs: 25,
    });
    expect(tokens[4]).toMatchObject({
      kind: 'digit',
      char: '0',
      animate: true,
      digits: [9, 0],
      delayMs: 0,
    });
  });

  it('handles compact suffixes like 12.3K -> 12.4K', () => {
    const tokens = computeRollingTokens('12.3K', '12.4K', 'up');
    expect(tokens.map((t) => t.char)).toEqual(['1', '2', '.', '4', 'K']);

    expect(tokens[0]).toMatchObject({ kind: 'digit', animate: false, digits: [1] });
    expect(tokens[1]).toMatchObject({ kind: 'digit', animate: false, digits: [2] });
    expect(tokens[2]).toMatchObject({ kind: 'static', char: '.' });
    expect(tokens[3]).toMatchObject({
      kind: 'digit',
      char: '4',
      animate: true,
      digits: [3, 4],
      delayMs: 0,
    });
    expect(tokens[4]).toMatchObject({ kind: 'static', char: 'K' });
  });

  it('aligns integer and fractional digits separately on decimal precision changes (10K -> 10.1K, 1.09K -> 1.1K)', () => {
    const t1 = computeRollingTokens('10K', '10.1K', 'up');
    expect(t1[0]).toMatchObject({ kind: 'digit', char: '1', animate: false, digits: [1] });
    expect(t1[1]).toMatchObject({ kind: 'digit', char: '0', animate: false, digits: [0] });
    expect(t1[3]).toMatchObject({ kind: 'digit', char: '1', animate: true, digits: [0, 1] });

    const t2 = computeRollingTokens('1.09K', '1.1K', 'up');
    expect(t2[0]).toMatchObject({ kind: 'digit', char: '1', animate: false, digits: [1] });
    expect(t2[2]).toMatchObject({ kind: 'digit', char: '1', animate: true, digits: [0, 1] });
  });

  it('does not match digits across unit suffix changes (999 -> 1K)', () => {
    const tokens = computeRollingTokens('999', '1K', 'up');
    expect(tokens[0]).toMatchObject({ kind: 'digit', char: '1', animate: true, digits: [0, 1] });
    expect(tokens[1]).toMatchObject({ kind: 'static', char: 'K' });
  });

  it('handles negative/signed values and caps stagger delay at 120ms', () => {
    const tokens = computeRollingTokens('+1,234,567', '-1,234,560', 'down');
    expect(tokens[0]).toMatchObject({ kind: 'static', char: '-' });
    const firstDigit = tokens[1];
    expect(firstDigit.kind).toBe('digit');
    if (firstDigit.kind === 'digit') {
      expect(firstDigit.delayMs).toBe(120);
      expect(firstDigit.animate).toBe(false);
    }
    const lastDigit = tokens[tokens.length - 1];
    expect(lastDigit).toMatchObject({
      kind: 'digit',
      char: '0',
      animate: true,
      digits: [0, 1, 2, 3, 4, 5, 6, 7],
      delayMs: 0,
    });
  });
});
