import { describe, expect, it } from 'vitest';
import {
  formatCompactNumber,
  formatDuration,
  formatExactNumber,
  formatOutlier,
  formatPercent,
  formatSignedCompact,
  formatSignedExact,
  toCompactThumbnailUrl,
} from './format';

describe('format utilities', () => {
  it('formats compact numbers across scales and handles null/NaN', () => {
    expect(formatCompactNumber(null)).toBe('—');
    expect(formatCompactNumber(undefined)).toBe('—');
    expect(formatCompactNumber(Number.NaN)).toBe('—');
    expect(formatCompactNumber(0)).toBe('0');
    expect(formatCompactNumber(999)).toBe('999');
    expect(formatCompactNumber(1_250)).toBe('1.25K');
    expect(formatCompactNumber(12_400)).toBe('12.4K');
    expect(formatCompactNumber(2_500_000)).toBe('2.5M');
    expect(formatCompactNumber(-4_500)).toBe('-4.5K');
  });

  it('formats signed numbers without +- double signs', () => {
    expect(formatSignedCompact(0)).toBe('0');
    expect(formatSignedCompact(42)).toBe('+42');
    expect(formatSignedCompact(-15)).toBe('-15');
    expect(formatSignedCompact(-12_500)).toBe('-12.5K');
    expect(formatSignedExact(1200)).toBe('+1,200');
    expect(formatSignedExact(-45)).toBe('-45');
    expect(formatSignedExact(null)).toBe('—');
  });

  it('formats exact numbers, percentages, outliers, and durations', () => {
    expect(formatExactNumber(1234.6)).toBe('1,235');
    expect(formatPercent(68.45)).toBe('68.5%');
    expect(formatPercent(null)).toBe('—');
    expect(formatOutlier(2.34)).toBe('2.3x');
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3661)).toBe('1:01:01');
    expect(formatDuration(-10)).toBe('0:00');
  });

  it('rewrites YouTube hqdefault thumbnails to 16:9 mqdefault and generates YouTube fallback', () => {
    expect(
      toCompactThumbnailUrl('https://i.ytimg.com/vi/abc123/hqdefault.jpg', 'abc123', 'youtube'),
    ).toBe('https://i.ytimg.com/vi/abc123/mqdefault.jpg');
    expect(
      toCompactThumbnailUrl('https://i.ytimg.com/vi/abc123/hqdefault.jpg?sqp=1', 'abc123', 'youtube'),
    ).toBe('https://i.ytimg.com/vi/abc123/mqdefault.jpg?sqp=1');
    expect(toCompactThumbnailUrl(null, 'xyz789', 'youtube')).toBe(
      'https://i.ytimg.com/vi/xyz789/mqdefault.jpg',
    );
    expect(toCompactThumbnailUrl(null, 'tt_1', 'tiktok')).toBe('');
    expect(toCompactThumbnailUrl('https://cdn.tiktok.com/thumb.jpg', 'tt_1', 'tiktok')).toBe(
      'https://cdn.tiktok.com/thumb.jpg',
    );
  });
});
