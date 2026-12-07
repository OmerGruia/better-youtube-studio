import React, { useMemo, useState } from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { computeRollingTokens, inferRollDirection } from './rollingDigits';

export interface RollingNumberProps {
  value: string;
  numericValue?: number | null;
  resetKey?: string | number;
  className?: string;
  style?: React.CSSProperties;
  durationMs?: number;
}

interface RollState {
  value: string;
  numericValue: number | null | undefined;
  prevValue: string;
  prevNumeric: number | null | undefined;
  resetKey: string | number | undefined;
  transitionId: number;
}

export const RollingNumber: React.FC<RollingNumberProps> = React.memo(({
  value,
  numericValue,
  resetKey,
  className,
  style,
  durationMs = 520,
}) => {
  const prefersReducedMotion = usePrefersReducedMotion();
  const [state, setState] = useState<RollState>({
    value,
    numericValue,
    prevValue: value,
    prevNumeric: numericValue,
    resetKey,
    transitionId: 0,
  });

  if (resetKey !== state.resetKey) {
    setState({
      value,
      numericValue,
      prevValue: value,
      prevNumeric: numericValue,
      resetKey,
      transitionId: 0,
    });
  } else if (value !== state.value) {
    setState({
      value,
      numericValue,
      prevValue: state.value,
      prevNumeric: state.numericValue,
      resetKey,
      transitionId: state.transitionId + 1,
    });
  }

  const tokens = useMemo(() => {
    if (prefersReducedMotion || state.transitionId === 0) {
      return null;
    }
    const direction = inferRollDirection(
      state.prevNumeric,
      state.numericValue,
      state.prevValue,
      state.value,
    );
    return computeRollingTokens(state.prevValue, state.value, direction);
  }, [
    prefersReducedMotion,
    state.transitionId,
    state.prevNumeric,
    state.numericValue,
    state.prevValue,
    state.value,
  ]);

  const rootClassName = className ? `bys-rolling-number ${className}` : 'bys-rolling-number';

  if (!tokens) {
    return (
      <span className={rootClassName} style={style}>
        {value}
      </span>
    );
  }

  return (
    <span className={rootClassName} style={style}>
      <span className="bys-sr-only">{value}</span>
      <span aria-hidden="true" className="bys-rolling-visual">
        {tokens.map((token) => {
          if (token.kind === 'static') {
            return (
              <span key={token.key} className="bys-rolling-static">
                {token.char === ' ' ? '\u00A0' : token.char}
              </span>
            );
          }

          const trackStyle = {
            '--bys-roll-from': `${token.fromPercent}%`,
            '--bys-roll-to': `${token.toPercent}%`,
            '--bys-roll-duration': `${durationMs}ms`,
            '--bys-roll-delay': `${token.delayMs}ms`,
          } as React.CSSProperties;

          return (
            <span key={token.key} className="bys-rolling-slot">
              <span
                key={token.animate ? `${token.key}-${state.transitionId}` : token.key}
                className={token.animate ? 'bys-rolling-track is-rolling' : 'bys-rolling-track'}
                style={trackStyle}
              >
                {token.digits.map((digit, idx) => (
                  <span key={`${idx}-${digit}`} className="bys-rolling-digit">
                    {digit}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
});
