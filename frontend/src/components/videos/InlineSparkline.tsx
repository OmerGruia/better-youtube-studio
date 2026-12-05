import React from 'react';
import type { SparklinePoint } from '../../api/types';

interface InlineSparklineProps {
  points: SparklinePoint[];
  status?: 'breakout' | 'flatlined' | 'normal';
  width?: number;
  height?: number;
}

export const InlineSparkline: React.FC<InlineSparklineProps> = ({
  points,
  status = 'normal',
  width = 84,
  height = 26,
}) => {
  if (!points || points.length < 2) {
    return (
      <span className="tabular-nums text-[12px] text-[var(--lg-text-muted)]">
        —
      </span>
    );
  }

  const stroke =
    status === 'breakout'
      ? '#10b981'
      : status === 'flatlined'
        ? '#f43f5e'
        : 'var(--lg-text-secondary)';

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
      className="block overflow-visible"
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
};
