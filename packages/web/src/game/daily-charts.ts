import type { PlayerDay } from '@autoscore/schema';
import { pl } from '../i18n/pl';
import type { LineChartSeries, LineChartSlot } from './line-chart';
import { formatStatsDay, formatStatsWeekday } from './stats-day';

export interface DailyChartData {
  readonly slots: readonly LineChartSlot[];
  readonly series: readonly LineChartSeries[];
}

// Dzisiaj to ostatni dzień z odpowiedzi, bo zegar urządzenia może wskazywać inny dzień niż serwer.
function daySlots(days: readonly PlayerDay[], texts: (day: PlayerDay) => Pick<LineChartSlot, 'noValueText' | 'detail'>): LineChartSlot[] {
  const today = days.at(-1)?.date ?? '';
  return days.map((day) => {
    const label = formatStatsWeekday(day.date, today);
    return { axisLabel: label, axisLabelShort: formatStatsDay(day.date, today), readoutLabel: label, srLabel: label, ...texts(day) };
  });
}

export function hasGames(days: readonly PlayerDay[]): boolean {
  return days.some((day) => day.games > 0);
}

export function dailyAverageChart(days: readonly PlayerDay[]): DailyChartData {
  return {
    slots: daySlots(days, (day) => ({ noValueText: day.games === 0 ? pl.dayNoGames : pl.dayNoLegs })),
    series: [{ id: 'average', label: pl.dailyAverage, values: days.map((day) => day.average), style: 'accent' }],
  };
}

export function dailyTriplesChart(days: readonly PlayerDay[]): DailyChartData {
  // Dzień z grami bez trafień to 0, a dzień bez gier nie ma punktu.
  const hits = (count: (day: PlayerDay) => number) => days.map((day) => (day.games === 0 ? null : count(day)));
  return {
    slots: daySlots(days, () => ({ noValueText: pl.dayNoGames })),
    series: [
      { id: 't20', label: 'T20', values: hits((day) => day.t20Hits), style: 'accent' },
      { id: 't19', label: 'T19', values: hits((day) => day.t19Hits), style: 'text' },
      { id: 't18', label: 'T18', values: hits((day) => day.t18Hits), style: 'muted' },
    ],
  };
}

export function dailyDoublesChart(days: readonly PlayerDay[]): DailyChartData {
  return {
    slots: daySlots(days, (day) => ({
      noValueText: day.games === 0 ? pl.dayNoGames : pl.dayNoDoubles,
      ...(day.doubleAttempts === 0 ? {} : { detail: `${day.doublesHit}/${day.doubleAttempts}` }),
    })),
    series: [{ id: 'doubles', label: pl.statDoubles, values: days.map((day) => day.doublesPercent), style: 'accent' }],
  };
}
