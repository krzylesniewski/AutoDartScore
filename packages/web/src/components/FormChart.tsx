import type { PlayerFormPoint } from '@autoscore/schema';
import { formChartData } from '../game/form-chart';
import { formatAverage } from '../game/format-stat';
import { useNow } from '../game/use-now';
import { pl } from '../i18n/pl';
import { LineChart } from './LineChart';

export interface FormChartProps {
  points: readonly PlayerFormPoint[];
  now?: number;
}

export function FormChart({ points, now }: FormChartProps) {
  const deviceNow = useNow(false);
  const data = formChartData(points, now ?? deviceNow);
  return (
    <LineChart
      label={pl.formChart(points.length, formatAverage(points.at(-1)?.average ?? null))}
      slots={data.slots}
      series={data.series}
      scale="average"
      valueLabels="extremes"
      separators={data.separators}
      formatValue={formatAverage}
      formatAxis={formatAverage}
      emptySlotText={formatAverage(null)}
      emptyText={pl.formEmpty}
    />
  );
}
