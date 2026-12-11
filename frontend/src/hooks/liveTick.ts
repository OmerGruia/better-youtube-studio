export interface LiveTickInput {
  active: boolean;
  fetchedAt: string | null;
  value: number | null | undefined;
  resetKey?: string | number;
}

export interface LiveTickState {
  active: boolean;
  fetchedAt: string | null;
  value: number | null;
  resetKey: string | number | undefined;
  sweepKey: number;
  flashKey: number;
  delta: number | null;
  deltaKey: number;
}

function normalizeValue(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function createInitialLiveTickState(input: LiveTickInput): LiveTickState {
  return {
    active: input.active,
    fetchedAt: input.active ? input.fetchedAt : null,
    value: normalizeValue(input.value),
    resetKey: input.resetKey,
    sweepKey: 0,
    flashKey: 0,
    delta: null,
    deltaKey: 0,
  };
}

export function stepLiveTickState(prev: LiveTickState, input: LiveTickInput): LiveTickState {
  const nextVal = normalizeValue(input.value);

  if (!input.active) {
    if (
      !prev.active &&
      prev.fetchedAt === null &&
      prev.value === nextVal &&
      prev.resetKey === input.resetKey &&
      prev.sweepKey === 0 &&
      prev.flashKey === 0 &&
      prev.delta === null &&
      prev.deltaKey === 0
    ) {
      return prev;
    }
    return {
      active: false,
      fetchedAt: null,
      value: nextVal,
      resetKey: input.resetKey,
      sweepKey: 0,
      flashKey: 0,
      delta: null,
      deltaKey: 0,
    };
  }

  if (input.resetKey !== prev.resetKey) {
    return {
      active: true,
      fetchedAt: input.fetchedAt,
      value: nextVal,
      resetKey: input.resetKey,
      sweepKey: 0,
      flashKey: 0,
      delta: null,
      deltaKey: 0,
    };
  }

  if (input.fetchedAt !== null && input.fetchedAt !== prev.fetchedAt) {
    const hasPair = prev.value !== null && nextVal !== null;
    const diff = prev.value !== null && nextVal !== null ? nextVal - prev.value : 0;
    const valueChanged = hasPair && diff !== 0;

    return {
      active: true,
      fetchedAt: input.fetchedAt,
      value: nextVal,
      resetKey: input.resetKey,
      sweepKey: prev.sweepKey + 1,
      flashKey: valueChanged ? prev.flashKey + 1 : prev.flashKey,
      delta: diff > 0 ? diff : null,
      deltaKey: diff > 0 ? prev.deltaKey + 1 : prev.deltaKey,
    };
  }

  if (
    prev.active === true &&
    prev.fetchedAt === input.fetchedAt &&
    prev.value === nextVal
  ) {
    return prev;
  }

  return {
    ...prev,
    active: true,
    fetchedAt: input.fetchedAt,
    value: nextVal,
  };
}
