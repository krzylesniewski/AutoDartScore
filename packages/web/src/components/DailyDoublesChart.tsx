import type { PlayerDay } from '@autoscore/schema';
import { dailyDoublesChart, hasGames } from '../game/daily-charts';
import { NO_VALUE, formatWholePercent } from '../game/format-stat';
import { pl } from '../i18n/pl';
import { LineChart } from './LineChart';

export interface DailyDoublesChartProps {
  days: readonly PlayerDay[];
}

export function DailyDoublesChart({ days }: DailyDoublesChartProps) {
  const { slots, series } = dailyDoublesChart(days);
  const last = days.findLast((day) => day.doublesPercent !== null)?.doublesPercent ?? null;
  return (
    <LineChart
      label={pl.dailyDoublesChart(last === null ? NO_VALUE : formatWholePercent(last))}
      slots={slots}
      series={series}
      scale="percent"
      valueLabels="all"
      separators={[]}
      formatValue={formatWholePercent}
      formatAxis={formatWholePercent}
      emptySlotText={NO_VALUE}
      emptyText={hasGames(days) ? pl.dailyNoDoubles : pl.dailyNoGames}
    />
  );
}
