import type { PlayerDay } from '@autoscore/schema';
import { dailyAverageChart, hasGames } from '../game/daily-charts';
import { NO_VALUE, formatAverage } from '../game/format-stat';
import { pl } from '../i18n/pl';
import { LineChart } from './LineChart';

export interface DailyAverageChartProps {
  days: readonly PlayerDay[];
}

export function DailyAverageChart({ days }: DailyAverageChartProps) {
  const { slots, series } = dailyAverageChart(days);
  const last = days.findLast((day) => day.average !== null)?.average ?? null;
  return (
    <LineChart
      label={pl.dailyAverageChart(formatAverage(last))}
      slots={slots}
      series={series}
      scale="average"
      valueLabels="all"
      separators={[]}
      formatValue={formatAverage}
      formatAxis={formatAverage}
      emptySlotText={NO_VALUE}
      emptyText={hasGames(days) ? pl.formEmpty : pl.dailyNoGames}
    />
  );
}
