export type RollDirection = 'up' | 'down';

export interface StaticRollingToken {
  kind: 'static';
  char: string;
  key: string;
}

export interface DigitRollingToken {
  kind: 'digit';
  char: string;
  key: string;
  digits: number[];
  fromPercent: number;
  toPercent: number;
  animate: boolean;
  delayMs: number;
}

export type RollingToken = StaticRollingToken | DigitRollingToken;

const SUFFIX_MULTIPLIERS: Record<string, number> = {
  K: 1e3,
  M: 1e6,
  B: 1e9,
};

function parseDisplayNumber(text: string): number | null {
  const cleaned = text.replace(/,/g, '').trim();
  const match = cleaned.match(/([+-]?\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!match) return null;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return null;
  const suffix = match[2]?.toUpperCase();
  const mult = suffix ? (SUFFIX_MULTIPLIERS[suffix] ?? 1) : 1;
  return base * mult;
}

export function inferRollDirection(
  prevNumeric: number | null | undefined,
  nextNumeric: number | null | undefined,
  prevText: string,
  nextText: string,
): RollDirection {
  if (
    typeof prevNumeric === 'number' &&
    Number.isFinite(prevNumeric) &&
    typeof nextNumeric === 'number' &&
    Number.isFinite(nextNumeric) &&
    prevNumeric !== nextNumeric
  ) {
    return nextNumeric > prevNumeric ? 'up' : 'down';
  }

  const parsedPrev = parseDisplayNumber(prevText);
  const parsedNext = parseDisplayNumber(nextText);
  if (parsedPrev !== null && parsedNext !== null && parsedPrev !== parsedNext) {
    return parsedNext > parsedPrev ? 'up' : 'down';
  }

  return 'up';
}

export function buildDigitTrack(
  prevDigit: number,
  nextDigit: number,
  direction: RollDirection,
): { digits: number[]; fromPercent: number; toPercent: number } {
  if (prevDigit === nextDigit) {
    return { digits: [nextDigit], fromPercent: 0, toPercent: 0 };
  }

  const digits: number[] = [prevDigit];
  let cur = prevDigit;
  const step = direction === 'up' ? 1 : 9;

  while (cur !== nextDigit) {
    cur = (cur + step) % 10;
    digits.push(cur);
  }

  const len = digits.length;
  const edgePercent = -((len - 1) / len) * 100;

  if (direction === 'up') {
    return { digits, fromPercent: 0, toPercent: edgePercent };
  }

  digits.reverse();
  return { digits, fromPercent: edgePercent, toPercent: 0 };
}

function isAsciiDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function extractNumericParts(text: string): {
  intDigitsRightToLeft: number[];
  fracDigitsLeftToRight: number[];
  suffix: string;
} {
  const dotIdx = text.indexOf('.');
  const intPart = dotIdx === -1 ? text : text.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? '' : text.slice(dotIdx + 1);

  const intDigitsRightToLeft: number[] = [];
  for (let i = intPart.length - 1; i >= 0; i -= 1) {
    if (isAsciiDigit(intPart[i])) {
      intDigitsRightToLeft.push(Number(intPart[i]));
    }
  }

  const fracDigitsLeftToRight: number[] = [];
  for (let i = 0; i < fracPart.length; i += 1) {
    if (isAsciiDigit(fracPart[i])) {
      fracDigitsLeftToRight.push(Number(fracPart[i]));
    }
  }

  const suffixMatch = text.trim().match(/([KMB%]+(?:\/[a-z]+)?)$/i);
  const suffix = suffixMatch ? suffixMatch[1].toUpperCase() : '';

  return { intDigitsRightToLeft, fracDigitsLeftToRight, suffix };
}

export function computeRollingTokens(
  prevText: string,
  nextText: string,
  direction: RollDirection,
): RollingToken[] {
  const prevParts = extractNumericParts(prevText);
  const nextParts = extractNumericParts(nextText);
  const unitChanged = prevParts.suffix !== nextParts.suffix;

  const dotIdx = nextText.indexOf('.');
  const totalNextIntDigits = nextParts.intDigitsRightToLeft.length;
  const totalNextDigits = totalNextIntDigits + nextParts.fracDigitsLeftToRight.length;

  const tokens: RollingToken[] = [];
  let seenNextIntDigits = 0;
  let seenNextFracDigits = 0;
  let seenTotalDigits = 0;

  for (let i = 0; i < nextText.length; i += 1) {
    const ch = nextText[i];
    if (!isAsciiDigit(ch)) {
      tokens.push({
        kind: 'static',
        char: ch,
        key: `static-${nextText.length - 1 - i}-${ch}`,
      });
      continue;
    }

    const isFrac = dotIdx !== -1 && i > dotIdx;
    const nextDigit = Number(ch);
    const overallRightIdx = totalNextDigits - 1 - seenTotalDigits;
    seenTotalDigits += 1;

    let prevDigit: number;
    let slotKey: string;

    if (isFrac) {
      const fracIdx = seenNextFracDigits;
      seenNextFracDigits += 1;
      slotKey = `digit-f${fracIdx}`;
      if (unitChanged) {
        prevDigit = direction === 'up' ? 0 : nextDigit;
      } else {
        const hasPrevFrac = fracIdx < prevParts.fracDigitsLeftToRight.length;
        prevDigit = hasPrevFrac ? prevParts.fracDigitsLeftToRight[fracIdx] : 0;
      }
    } else {
      const intRightIdx = totalNextIntDigits - 1 - seenNextIntDigits;
      seenNextIntDigits += 1;
      slotKey = `digit-i${intRightIdx}`;
      if (unitChanged) {
        prevDigit = direction === 'up' ? 0 : nextDigit;
      } else {
        const hasPrevInt = intRightIdx < prevParts.intDigitsRightToLeft.length;
        prevDigit = hasPrevInt
          ? prevParts.intDigitsRightToLeft[intRightIdx]
          : direction === 'up'
            ? 0
            : nextDigit;
      }
    }

    const track = buildDigitTrack(prevDigit, nextDigit, direction);
    const animate = prevDigit !== nextDigit;
    const delayMs = Math.min(overallRightIdx * 25, 120);

    tokens.push({
      kind: 'digit',
      char: ch,
      key: slotKey,
      digits: track.digits,
      fromPercent: track.fromPercent,
      toPercent: track.toPercent,
      animate,
      delayMs,
    });
  }

  return tokens;
}
