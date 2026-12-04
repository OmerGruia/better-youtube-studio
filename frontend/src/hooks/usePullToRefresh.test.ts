import { describe, expect, it } from 'vitest';
import { isBodyScrollLocked } from './useBodyScrollLock';
import {
  DEFAULT_MAX_PULL,
  DEFAULT_PULL_THRESHOLD,
  computePullDistance,
  resolvePullState,
} from './usePullToRefresh';

describe('usePullToRefresh helpers', () => {
  describe('computePullDistance', () => {
    it('returns 0 for zero, negative, or non-finite deltas', () => {
      expect(computePullDistance(0)).toBe(0);
      expect(computePullDistance(-12)).toBe(0);
      expect(computePullDistance(Number.NaN)).toBe(0);
      expect(computePullDistance(Number.POSITIVE_INFINITY)).toBe(0);
    });

    it('returns 0 when maxPull is non-positive or non-finite', () => {
      expect(computePullDistance(80, 0)).toBe(0);
      expect(computePullDistance(80, -20)).toBe(0);
      expect(computePullDistance(80, Number.NaN)).toBe(0);
    });

    it('applies rubber-band damping monotonically up to maxPull', () => {
      const small = computePullDistance(20);
      const medium = computePullDistance(100);
      const large = computePullDistance(300);
      const huge = computePullDistance(5000);

      expect(small).toBeGreaterThan(0);
      expect(medium).toBeGreaterThan(small);
      expect(large).toBeGreaterThanOrEqual(medium);
      expect(large).toBeLessThanOrEqual(DEFAULT_MAX_PULL);
      expect(huge).toBe(DEFAULT_MAX_PULL);
    });

    it('respects a custom maxPull limit', () => {
      expect(computePullDistance(1000, 72)).toBe(72);
      expect(computePullDistance(140, 100)).toBe(63);
    });
  });

  describe('resolvePullState', () => {
    it('returns refreshing whenever isRefreshing is true', () => {
      expect(resolvePullState(0, DEFAULT_PULL_THRESHOLD, true)).toBe('refreshing');
      expect(resolvePullState(30, DEFAULT_PULL_THRESHOLD, true)).toBe('refreshing');
      expect(resolvePullState(96, DEFAULT_PULL_THRESHOLD, true)).toBe('refreshing');
    });

    it('returns idle for zero, negative, or non-finite pull distances when not refreshing', () => {
      expect(resolvePullState(0, DEFAULT_PULL_THRESHOLD, false)).toBe('idle');
      expect(resolvePullState(-5, DEFAULT_PULL_THRESHOLD, false)).toBe('idle');
      expect(resolvePullState(Number.NaN, DEFAULT_PULL_THRESHOLD, false)).toBe('idle');
    });

    it('returns pulling below threshold and ready at or above threshold', () => {
      expect(resolvePullState(1, DEFAULT_PULL_THRESHOLD, false)).toBe('pulling');
      expect(resolvePullState(DEFAULT_PULL_THRESHOLD - 1, DEFAULT_PULL_THRESHOLD, false)).toBe(
        'pulling',
      );
      expect(resolvePullState(DEFAULT_PULL_THRESHOLD, DEFAULT_PULL_THRESHOLD, false)).toBe('ready');
      expect(resolvePullState(DEFAULT_MAX_PULL, DEFAULT_PULL_THRESHOLD, false)).toBe('ready');
    });
  });

  describe('isBodyScrollLocked', () => {
    it('returns false initially when no locks are active', () => {
      expect(isBodyScrollLocked()).toBe(false);
    });
  });
});
