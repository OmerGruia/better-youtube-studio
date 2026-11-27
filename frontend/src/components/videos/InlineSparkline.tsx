import React from 'react';
import { Line, LineChart, ResponsiveContainer } from 'recharts';
import { Box, Typography } from '@mui/material';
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
  width = 88,
  height = 28,
}) => {
  if (!points || points.length < 2) {
    return (
      <Typography variant="caption" sx={{ color: '#52525B', fontSize: '0.7rem' }}>
        1 pt
      </Typography>
    );
  }

  const stroke =
    status === 'breakout' ? '#22C55E' : status === 'flatlined' ? '#F43F5E' : '#38BDF8';

  return (
    <Box sx={{ width, height }} aria-label="24-hour velocity trend">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 3, right: 2, bottom: 3, left: 2 }}>
          <Line
            type="monotone"
            dataKey="views"
            stroke={stroke}
            strokeWidth={1.75}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </Box>
  );
};
