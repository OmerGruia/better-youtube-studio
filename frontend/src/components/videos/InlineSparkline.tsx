import React from 'react';
import { Text } from '@astryxdesign/core/Text';
import type { SparklinePoint } from '../../api/types';
import { CHART_TOKENS } from '../../theme';

interface InlineSparklineProps {
  points: SparklinePoint[];
  status?: 'breakout' | 'flatlined' | 'normal';
  width?: number;
  height?: number;
}

export const InlineSparkline: React.FC<InlineSparklineProps> = React.memo(({
  points,
  status = 'normal',
  width = 84,
  height = 26,
}) => {
  if (!points || points.length < 2) {
    return (
      <Text type="supporting" color="disabled" size="xsm" hasTabularNumbers>
        —
      </Text>
    );
  }

  const stroke =
    status === 'breakout'
      ? CHART_TOKENS.success
      : status === 'flatlined'
        ? CHART_TOKENS.error
        : CHART_TOKENS.secondaryStroke;

  const padX = 2;
  const padY = 3;
  const innerW = Math.max(1, width - padX * 2);
  const innerH = Math.max(1, height - padY * 2);

  const values = points.map((p) => p.views);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal;

  const coords = values
    .map((v, idx) => {
      const x = padX + (idx / (values.length - 1)) * innerW;
      const ratio = span > 0 ? (v - minVal) / span : 0.5;
      const y = padY + (1 - ratio) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="24-hour velocity trend"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
});
