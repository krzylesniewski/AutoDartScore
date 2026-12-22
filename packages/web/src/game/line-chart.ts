export interface ChartSize {
  readonly width: number;
  readonly height: number;
  readonly padding: number;
}

export interface ChartTick {
  readonly value: number; // lotki, punkty, średnia, liczba, procent albo indeks miejsca na osi
  readonly position: number; // x SVG na osi poziomej, y SVG na osi pionowej, zaokrąglone jak punkty
}

export type LineChartScale = 'average' | 'count' | 'percent';
export type ValueLabelMode = 'all' | 'extremes' | 'none';

export interface LineChartInput {
  readonly slotCount: number; // miejsca na osi x, w równych odstępach
  readonly series: readonly (readonly (number | null)[])[]; // jedna tablica na serię, długości slotCount
  readonly scale: LineChartScale;
  readonly valueLabels: ValueLabelMode;
  readonly axisLabels: readonly number[]; // indeksy miejsc z etykietą osi x, tekst daje wywołujący
  readonly separators: readonly number[]; // indeksy miejsc, od których zaczyna się grupa
}

export type LineChartStyle = 'accent' | 'text' | 'muted';

// Dane miejsca dla komponentu wykresu. Etykieta osi pokaże się tylko, jeśli układ ją zachowa.
export interface LineChartSlot {
  readonly axisLabel?: string;
  readonly axisLabelShort?: string; // tekst osi poniżej sm
  readonly readoutLabel: string;
  readonly srLabel: string;
  readonly noValueText?: string; // zastępuje wartości, gdy żadna seria nie ma tu wartości
  readonly detail?: string; // tekst za wartościami w odczycie i na liście dla czytników ekranu
}

export interface LineChartSeries {
  readonly id: string;
  readonly label: string;
  readonly values: readonly (number | null)[];
  readonly style: LineChartStyle;
}

export interface LineChartPoint {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly value: number;
}

export interface LineChartSeriesLayout {
  readonly points: readonly LineChartPoint[]; // bez pustych miejsc
  readonly path: string; // pusta poniżej 2 punktów
  readonly area: string; // tylko przy jednej serii z co najmniej 2 punktami
  readonly valueLabels: readonly LineChartPoint[];
}

export interface LineChartLayout {
  readonly width: number;
  readonly height: number;
  readonly slots: readonly number[]; // x każdego miejsca
  readonly grid: readonly ChartTick[];
  readonly series: readonly LineChartSeriesLayout[];
  readonly axisLabels: readonly ChartTick[]; // value to indeks miejsca
  readonly separators: readonly number[]; // x linii między grupami
  readonly showDots: boolean;
  readonly defaultIndex: number | null; // ostatnie miejsce z wartością w którejkolwiek serii
}

const GRID_STEPS = [1, 2, 5, 10, 20, 50] as const;
const PERCENT_STEPS = [5, 10, 20, 25, 50] as const;
const MAX_GRID_LINES = 5;
const MIN_GRID_LINES = 3;
const MAX_DOT_SLOTS = 30;
// Najmniejszy odstęp etykiet osi x to jedno miejsce przy 7 dniach, więc tydzień dzień po dniu ma wszystkie etykiety.
const LABEL_SLOTS = 7;
const EPSILON = 1e-9;

interface GridRange {
  readonly low: number;
  readonly high: number;
  readonly step: number;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function lineCount(low: number, high: number, step: number): number {
  return (high - low) / step + 1;
}

function roundedRange(min: number, max: number, steps: readonly number[], floor: number): GridRange {
  const fallback = steps.at(-1) ?? 1;
  const step =
    steps.find(
      (candidate) =>
        lineCount(Math.max(floor, Math.floor(min / candidate) * candidate), Math.ceil(max / candidate) * candidate, candidate) <=
        MAX_GRID_LINES,
    ) ?? fallback;
  return { low: Math.max(floor, Math.floor(min / step) * step), high: Math.ceil(max / step) * step, step };
}

// Przy za małej liczbie linii siatka poszerza się o krok w obie strony naraz. Równe wartości leżą wtedy na środkowej linii albo między dwiema środkowymi,
// chyba że dolna linia oprze się o 0. Przy suficie (100 dla procentów) siatka rośnie już tylko w dół.
function widened(range: GridRange, ceiling: number): GridRange {
  const { step } = range;
  let { low, high } = range;
  while (lineCount(low, high, step) < MIN_GRID_LINES) {
    low = Math.max(0, low - step);
    high = Math.min(ceiling, high + step);
  }
  return { low, high, step };
}

function gridRange(scale: LineChartScale, min: number, max: number): GridRange {
  if (scale === 'count') {
    return widened(roundedRange(0, max, GRID_STEPS, 0), Infinity);
  }
  if (scale === 'percent') {
    return widened(roundedRange(min, max, PERCENT_STEPS, 0), 100);
  }
  return widened(roundedRange(min, max, GRID_STEPS, -Infinity), Infinity);
}

// Remis bierze późniejsze wystąpienie, a powtórzony punkt zostaje raz.
function extremes(points: readonly LineChartPoint[]): LineChartPoint[] {
  const last = points.at(-1);
  if (last === undefined) {
    return [];
  }
  let highest = last;
  let lowest = last;
  for (const point of points) {
    if (point.value >= highest.value) {
      highest = point;
    }
    if (point.value <= lowest.value) {
      lowest = point;
    }
  }
  return [...new Set([highest, lowest, last])].sort((a, b) => a.index - b.index);
}

function labelPoints(points: readonly LineChartPoint[], mode: ValueLabelMode): readonly LineChartPoint[] {
  if (mode === 'all') {
    return points;
  }
  if (mode === 'extremes') {
    return extremes(points);
  }
  return [];
}

// Etykieta za blisko poprzedniej znika. Ostatnia zostaje zawsze, a gdy jest za blisko, znika ta zachowana przed nią.
function keptAxisLabels(indices: readonly number[], xAt: (index: number) => number, minGap: number): ChartTick[] {
  const kept: { index: number; x: number }[] = [];
  for (const index of indices) {
    const x = xAt(index);
    const previous = kept.at(-1);
    if (previous === undefined || x - previous.x >= minGap - EPSILON) {
      kept.push({ index, x });
    }
  }
  const lastIndex = indices.at(-1);
  if (lastIndex !== undefined && kept.at(-1)?.index !== lastIndex) {
    const x = xAt(lastIndex);
    while ((kept.at(-1)?.x ?? -Infinity) > x - minGap + EPSILON) {
      kept.pop();
    }
    kept.push({ index: lastIndex, x });
  }
  return kept.map(({ index, x }) => ({ value: index, position: round(x) }));
}

function sortedSlots(indices: readonly number[], slotCount: number): number[] {
  return [...new Set(indices)].filter((index) => Number.isInteger(index) && index >= 0 && index < slotCount).sort((a, b) => a - b);
}

// Współrzędne SVG: y rośnie w dół, więc największa wartość ma najmniejsze y. Jedna skala obejmuje wszystkie serie.
export function lineChart(input: LineChartInput, { width, height, padding }: ChartSize): LineChartLayout {
  const { slotCount } = input;
  const innerWidth = width - 2 * padding;
  const innerHeight = height - 2 * padding;
  const xAt = (index: number): number => (slotCount === 1 ? width / 2 : padding + (index * innerWidth) / (slotCount - 1));
  const slots = Array.from({ length: slotCount }, (_, index) => round(xAt(index)));
  const values = input.series.flatMap((series) => series.slice(0, slotCount).filter((value): value is number => value !== null));
  const defaultIndex = slots.findLastIndex((_, index) => input.series.some((series) => (series[index] ?? null) !== null));
  const axisLabels = keptAxisLabels(sortedSlots(input.axisLabels, slotCount), xAt, innerWidth / LABEL_SLOTS);
  const separators = sortedSlots(input.separators, slotCount)
    .filter((index) => index > 0)
    .map((index) => round((xAt(index) + xAt(index - 1)) / 2));
  const showDots = slotCount <= MAX_DOT_SLOTS;

  if (values.length === 0) {
    const series = input.series.map(() => ({ points: [], path: '', area: '', valueLabels: [] }));
    return { width, height, slots, grid: [], series, axisLabels, separators, showDots, defaultIndex: null };
  }

  const { low, high, step } = gridRange(input.scale, Math.min(...values), Math.max(...values));
  const yAt = (value: number): number => round(height - padding - ((value - low) / (high - low)) * innerHeight);
  const grid: ChartTick[] = [];
  for (let value = low; value <= high + EPSILON; value += step) {
    grid.push({ value, position: yAt(value) });
  }
  const bottom = yAt(low);
  const withArea = input.series.length === 1;
  const series = input.series.map((seriesValues): LineChartSeriesLayout => {
    const points = seriesValues
      .slice(0, slotCount)
      .flatMap((value, index) => (value === null ? [] : [{ index, x: slots[index] ?? 0, y: yAt(value), value }]));
    const path = points.length < 2 ? '' : points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x} ${point.y}`).join(' ');
    const first = points[0];
    const last = points.at(-1);
    const area = withArea && path && first && last ? `${path} L${last.x} ${bottom} L${first.x} ${bottom} Z` : '';
    return { points, path, area, valueLabels: labelPoints(points, input.valueLabels) };
  });
  return { width, height, slots, grid, series, axisLabels, separators, showDots, defaultIndex };
}

// Położenie od 0 do 1 w szerokości wykresu, zamienione na najbliższe miejsce. Bez miejsc null.
export function nearestSlot(fraction: number, layout: Pick<LineChartLayout, 'slots' | 'width'>): number | null {
  const x = fraction * layout.width;
  let nearest: number | null = null;
  let distance = Infinity;
  for (const [index, slot] of layout.slots.entries()) {
    if (Math.abs(slot - x) < distance) {
      nearest = index;
      distance = Math.abs(slot - x);
    }
  }
  return nearest;
}

// Krok o jedno miejsce, zatrzymany na krawędziach, bez zawijania.
export function stepSlot(index: number, delta: number, slotCount: number): number {
  return Math.min(Math.max(index + delta, 0), Math.max(slotCount - 1, 0));
}
