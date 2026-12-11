import { describe, expect, it } from 'vitest';
import { createInitialLiveTickState, stepLiveTickState } from './liveTick';

describe('liveTick', () => {
  it('stays idle when active is false', () => {
    const s0 = createInitialLiveTickState({
      active: false,
      fetchedAt: '2026-12-11T10:00:00Z',
      value: 100,
    });
    expect(s0.sweepKey).toBe(0);
    expect(s0.flashKey).toBe(0);
    expect(s0.delta).toBeNull();

    const s1 = stepLiveTickState(s0, {
      active: false,
      fetchedAt: '2026-12-11T10:00:05Z',
      value: 120,
    });
    expect(s1.sweepKey).toBe(0);
    expect(s1.flashKey).toBe(0);
    expect(s1.delta).toBeNull();

    // Referentially stable when nothing changes while inactive
    const s2 = stepLiveTickState(s1, {
      active: false,
      fetchedAt: '2026-12-11T10:00:10Z',
      value: 120,
    });
    expect(s2).toBe(s1);
  });

  it('triggers sweep on every new fetchedAt, flash only on change, and delta chip only on increase', () => {
    // Initial state before live is enabled
    let state = createInitialLiveTickState({
      active: false,
      fetchedAt: null,
      value: 1000,
      resetKey: 'vid-1',
    });

    // User enables live (still waiting for first fetch)
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: null,
      value: 1000,
      resetKey: 'vid-1',
    });
    expect(state.sweepKey).toBe(0);
    expect(state.delta).toBeNull();

    // First fetch arrives with unchanged value -> sweep increments, no flash, no delta
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:00Z',
      value: 1000,
      resetKey: 'vid-1',
    });
    expect(state.sweepKey).toBe(1);
    expect(state.flashKey).toBe(0);
    expect(state.delta).toBeNull();

    // Second fetch arrives with +42 -> sweep, flash, and delta=+42
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:05Z',
      value: 1042,
      resetKey: 'vid-1',
    });
    expect(state.sweepKey).toBe(2);
    expect(state.flashKey).toBe(1);
    expect(state.delta).toBe(42);
    expect(state.deltaKey).toBe(1);

    // Same fetchedAt re-render -> referentially identical
    const same = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:05Z',
      value: 1042,
      resetKey: 'vid-1',
    });
    expect(same).toBe(state);

    // Third fetch arrives with no change -> sweep increments, flash unchanged, delta cleared
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:10Z',
      value: 1042,
      resetKey: 'vid-1',
    });
    expect(state.sweepKey).toBe(3);
    expect(state.flashKey).toBe(1);
    expect(state.delta).toBeNull();

    // Fourth fetch arrives with decrease -> sweep & flash increment, no green delta chip
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:15Z',
      value: 1040,
      resetKey: 'vid-1',
    });
    expect(state.sweepKey).toBe(4);
    expect(state.flashKey).toBe(2);
    expect(state.delta).toBeNull();
  });

  it('does not sweep on initial mount when live is already active, but sweeps on next fetch', () => {
    let state = createInitialLiveTickState({
      active: true,
      fetchedAt: '2026-12-11T10:00:00Z',
      value: 500,
      resetKey: 'vid-2',
    });
    expect(state.sweepKey).toBe(0);
    expect(state.flashKey).toBe(0);

    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:05Z',
      value: 505,
      resetKey: 'vid-2',
    });
    expect(state.sweepKey).toBe(1);
    expect(state.flashKey).toBe(1);
    expect(state.delta).toBe(5);
    expect(state.deltaKey).toBe(1);
  });

  it('resets counters when resetKey changes or when live is turned off', () => {
    let state = createInitialLiveTickState({
      active: true,
      fetchedAt: '2026-12-11T10:00:00Z',
      value: 100,
      resetKey: 'ch-1',
    });
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:05Z',
      value: 110,
      resetKey: 'ch-1',
    });
    expect(state.sweepKey).toBe(1);
    expect(state.delta).toBe(10);

    // Channel/row changes
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:05Z',
      value: 200,
      resetKey: 'ch-2',
    });
    expect(state.sweepKey).toBe(0);
    expect(state.flashKey).toBe(0);
    expect(state.delta).toBeNull();

    // Fetch on new key
    state = stepLiveTickState(state, {
      active: true,
      fetchedAt: '2026-12-11T10:00:10Z',
      value: 203,
      resetKey: 'ch-2',
    });
    expect(state.sweepKey).toBe(1);
    expect(state.delta).toBe(3);

    // Turn off live
    state = stepLiveTickState(state, {
      active: false,
      fetchedAt: '2026-12-11T10:00:10Z',
      value: 203,
      resetKey: 'ch-2',
    });
    expect(state.sweepKey).toBe(0);
    expect(state.flashKey).toBe(0);
    expect(state.delta).toBeNull();
  });
});
