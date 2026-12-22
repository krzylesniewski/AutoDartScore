import type { PlayerFormPoint } from '@autoscore/schema';
import { pl } from '../i18n/pl';
import type { LineChartSeries, LineChartSlot } from './line-chart';
import { formatStatsDay, statsDayKey } from './stats-day';

export interface FormChartData {
  readonly slots: readonly LineChartSlot[];
  readonly series: readonly LineChartSeries[];
  readonly separators: readonly number[];
}

// Jedno miejsce na grę, od najstarszej. Data stoi pod pierwszą grą dnia, a linia oddziela dni.
export function formChartData(points: readonly PlayerFormPoint[], now: number): FormChartData {
  const today = statsDayKey(now);
  const days = points.map((point) => statsDayKey(point.createdAt));
  const firstOfDay = days.map((day, index) => index === 0 || days[index - 1] !== day);
  const slots = days.map((day, index): LineChartSlot => {
    const label = formatStatsDay(day, today);
    const srLabel = pl.formPoint(index + 1, label);
    return firstOfDay[index] ? { axisLabel: label, readoutLabel: label, srLabel } : { readoutLabel: label, srLabel };
  });
  return {
    slots,
    series: [{ id: 'average', label: pl.form, values: points.map((point) => point.average), style: 'accent' }],
    separators: firstOfDay.flatMap((first, index) => (first && index > 0 ? [index] : [])),
  };
}
