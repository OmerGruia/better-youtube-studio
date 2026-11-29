import React from 'react';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import { Text } from '@astryxdesign/core/Text';
import type { SparklinePoint } from '../../api/types';
import { CHART_TOKENS } from '../../theme';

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

  return (
    <div style={{ width, height }} aria-label="24-hour velocity trend">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 3, right: 2, bottom: 3, left: 2 }}>
          <Line
            type="monotone"
            dataKey="views"
            stroke={stroke}
            strokeWidth={1.6}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
};
