import type { PlayerDay } from '@autoscore/schema';
import { dailyTriplesChart } from '../game/daily-charts';
import { NO_VALUE } from '../game/format-stat';
import { pl } from '../i18n/pl';
import { LineChart } from './LineChart';

export interface DailyTriplesChartProps {
  days: readonly PlayerDay[];
}

export function DailyTriplesChart({ days }: DailyTriplesChartProps) {
  const { slots, series } = dailyTriplesChart(days);
  return (
    <LineChart
      label={pl.dailyTriplesChart}
      slots={slots}
      series={series}
      scale="count"
      valueLabels="none"
      separators={[]}
      formatValue={String}
      formatAxis={String}
      emptySlotText={NO_VALUE}
      emptyText={pl.dailyNoGames}
    />
  );
}
