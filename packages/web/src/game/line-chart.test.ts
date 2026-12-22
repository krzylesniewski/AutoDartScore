import { describe, expect, it } from 'vitest';
import { lineChart, nearestSlot, stepSlot, type LineChartInput, type LineChartScale } from './line-chart';

const size = { width: 120, height: 60, padding: 10 };

function chart(series: readonly (readonly (number | null)[])[], options: Partial<LineChartInput> = {}) {
  return lineChart(
    { slotCount: series[0]?.length ?? 0, series, scale: 'average', valueLabels: 'none', axisLabels: [], separators: [], ...options },
    size,
  );
}

function gridValues(values: readonly (number | null)[], scale: LineChartScale = 'average'): number[] {
  return chart([values], { scale }).grid.map((tick) => tick.value);
}

describe('lineChart: one series', () => {
  it('spreads the values over the width and maps the highest to the top', () => {
    const layout = chart([[40, 80, 60]]);
    expect(layout.slots).toEqual([10, 60, 110]);
    expect(layout.series[0]?.points).toEqual([
      { index: 0, x: 10, y: 50, value: 40 },
      { index: 1, x: 60, y: 10, value: 80 },
      { index: 2, x: 110, y: 30, value: 60 },
    ]);
    expect(layout.series[0]?.path).toBe('M10 50 L60 10 L110 30');
    expect(layout.series[0]?.area).toBe('M10 50 L60 10 L110 30 L110 50 L10 50 Z');
    expect(layout.defaultIndex).toBe(2);
  });

  it('puts a single point in the middle, without a line or an area', () => {
    const layout = chart([[45.5]]);
    expect(layout.slots).toEqual([60]);
    expect(layout.series[0]).toEqual({ points: [{ index: 0, x: 60, y: 30, value: 45.5 }], path: '', area: '', valueLabels: [] });
    expect(layout.grid).toEqual([
      { value: 44, position: 50 },
      { value: 45, position: 36.67 },
      { value: 46, position: 23.33 },
      { value: 47, position: 10 },
    ]);
  });

  it('draws equal values as a flat line in the middle', () => {
    const layout = chart([[50, 50]]);
    expect(layout.series[0]?.points.map((point) => point.y)).toEqual([30, 30]);
    expect(layout.grid.map((tick) => tick.value)).toEqual([49, 50, 51]);
  });

  it('rounds the coordinates to 2 decimals', () => {
    const layout = chart([[0, 1, 2, 3]]);
    expect(layout.series[0]?.points.map((point) => point.x)).toEqual([10, 43.33, 76.67, 110]);
    expect(layout.series[0]?.points.map((point) => point.y)).toEqual([50, 36.67, 23.33, 10]);
  });

  it('has no grid, points or default slot without values', () => {
    const layout = chart([[null, null]]);
    expect(layout.grid).toEqual([]);
    expect(layout.series).toEqual([{ points: [], path: '', area: '', valueLabels: [] }]);
    expect(layout.defaultIndex).toBeNull();
    expect(chart([]).defaultIndex).toBeNull();
  });
});

describe('lineChart: several series and empty slots', () => {
  it('puts three series on one scale, without an area', () => {
    const layout = chart([
      [10, 20],
      [30, 40],
      [50, null],
    ]);
    expect(layout.grid.map((tick) => tick.value)).toEqual([10, 20, 30, 40, 50]);
    expect(layout.series.map((series) => series.points.map((point) => point.y))).toEqual([[50, 40], [30, 20], [10]]);
    expect(layout.series.map((series) => series.path)).toEqual(['M10 50 L110 40', 'M10 30 L110 20', '']);
    expect(layout.series.map((series) => series.area)).toEqual(['', '', '']);
  });

  it('joins the line across an empty slot in the middle', () => {
    const layout = chart([[40, null, 80]]);
    expect(layout.series[0]?.points.map((point) => point.index)).toEqual([0, 2]);
    expect(layout.series[0]?.path).toBe('M10 50 L110 10');
    expect(layout.series[0]?.area).toBe('M10 50 L110 10 L110 50 L10 50 Z');
  });

  it('draws no point at empty slots on both edges', () => {
    const layout = chart([[null, 40, 80, null]]);
    expect(layout.slots).toEqual([10, 43.33, 76.67, 110]);
    expect(layout.series[0]?.points.map((point) => point.index)).toEqual([1, 2]);
    expect(layout.series[0]?.path).toBe('M43.33 50 L76.67 10');
    expect(layout.series[0]?.area).toBe('M43.33 50 L76.67 10 L76.67 50 L43.33 50 Z');
  });

  it('defaults to the last slot where any series has a value', () => {
    expect(
      chart([
        [1, null, null],
        [null, 2, null],
      ]).defaultIndex,
    ).toBe(1);
  });
});

describe('lineChart: average scale', () => {
  it.each([
    [
      [40, 80, 60],
      [40, 50, 60, 70, 80],
    ],
    [
      [60.25, 60.5],
      [59, 60, 61, 62],
    ],
    [
      [20, 95],
      [20, 40, 60, 80, 100],
    ],
    [
      [50, 50],
      [49, 50, 51],
    ],
    [[45.5], [44, 45, 46, 47]],
    [
      [0, 0],
      [0, 1, 2],
    ],
  ])('draws round grid lines for %j', (values, lines) => {
    expect(gridValues(values)).toEqual(lines);
  });

  it('puts the lowest grid line at the bottom and the highest at the top', () => {
    expect(chart([[20, 95]]).grid.map((tick) => tick.position)).toEqual([50, 40, 30, 20, 10]);
  });

  it('never goes below 0', () => {
    expect(chart([[0, 0]]).series[0]?.points.map((point) => point.y)).toEqual([50, 50]);
    expect(gridValues([0.5])).toEqual([0, 1, 2]);
  });
});

describe('lineChart: count scale', () => {
  it.each([
    [
      [0, 3, 7],
      [0, 2, 4, 6, 8],
    ],
    [[12], [0, 5, 10, 15]],
    [[3], [0, 1, 2, 3]],
    [
      [0, 0, 0],
      [0, 1, 2],
    ],
  ])('starts at 0 with integer steps for %j', (values, lines) => {
    expect(gridValues(values, 'count')).toEqual(lines);
  });
});

describe('lineChart: percent scale', () => {
  it.each([
    [[100], [90, 95, 100]],
    [
      [0, 100],
      [0, 25, 50, 75, 100],
    ],
    [
      [33.3, 60],
      [30, 40, 50, 60],
    ],
    [[0], [0, 5, 10]],
    [[50], [45, 50, 55]],
  ])('stays between 0 and 100 for %j', (values, lines) => {
    expect(gridValues(values, 'percent')).toEqual(lines);
  });
});

describe('lineChart: dots and value labels', () => {
  it('hides the dots above 30 slots', () => {
    expect(chart([Array.from({ length: 30 }, (_, index) => index)]).showDots).toBe(true);
    expect(chart([Array.from({ length: 40 }, (_, index) => index)]).showDots).toBe(false);
  });

  it('labels every point, no point or the extremes', () => {
    const values = [50, 70, 40, 60];
    expect(chart([values], { valueLabels: 'all' }).series[0]?.valueLabels.map((point) => point.index)).toEqual([0, 1, 2, 3]);
    expect(chart([values], { valueLabels: 'none' }).series[0]?.valueLabels).toEqual([]);
    expect(chart([values], { valueLabels: 'extremes' }).series[0]?.valueLabels.map((point) => point.index)).toEqual([1, 2, 3]);
  });

  it('takes the latest of tied extremes and labels each point once', () => {
    const labels = (values: (number | null)[]) =>
      chart([values], { valueLabels: 'extremes' }).series[0]?.valueLabels.map((point) => point.index);
    expect(labels([50, 70, 40, 70, 40, 60])).toEqual([3, 4, 5]);
    expect(labels([60, 50, 60])).toEqual([1, 2]);
    expect(labels([55, 55])).toEqual([1]);
    expect(labels([40, 80, null])).toEqual([0, 1]);
  });

  it('labels the extremes of each series separately', () => {
    const layout = chart(
      [
        [10, 30, 20],
        [5, 1, 3],
      ],
      { valueLabels: 'extremes' },
    );
    expect(layout.series.map((series) => series.valueLabels.map((point) => point.index))).toEqual([
      [0, 1, 2],
      [0, 1, 2],
    ]);
  });
});

describe('lineChart: x axis', () => {
  it('puts labels at the first and the last slot on the padding edges', () => {
    expect(chart([[1, 2, 3, 4, 5]], { axisLabels: [0, 4] }).axisLabels).toEqual([
      { value: 0, position: 10 },
      { value: 4, position: 110 },
    ]);
    expect(chart([[1]], { axisLabels: [0] }).axisLabels).toEqual([{ value: 0, position: 60 }]);
  });

  it('keeps every label of 7 daily slots', () => {
    const indices = [0, 1, 2, 3, 4, 5, 6];
    expect(chart([indices], { axisLabels: indices }).axisLabels.map((tick) => tick.value)).toEqual(indices);
  });

  it('drops labels closer than a seventh of the width and keeps the last one', () => {
    const indices = Array.from({ length: 40 }, (_, index) => index);
    expect(chart([indices], { axisLabels: indices }).axisLabels.map((tick) => tick.value)).toEqual([0, 6, 12, 18, 24, 30, 39]);
    expect(chart([indices], { axisLabels: [0, 20, 22] }).axisLabels.map((tick) => tick.value)).toEqual([0, 22]);
  });

  it('puts separators halfway to the previous slot, never before slot 0', () => {
    expect(chart([[1, 2, 3, 4, 5]], { separators: [0, 2, 4] }).separators).toEqual([47.5, 97.5]);
  });
});

describe('nearestSlot and stepSlot', () => {
  const layout = chart([[1, 2, 3, 4, 5]]);

  it('maps a horizontal position to the nearest slot, also past the edges', () => {
    expect(nearestSlot(0, layout)).toBe(0);
    expect(nearestSlot(-0.2, layout)).toBe(0);
    expect(nearestSlot(0.4, layout)).toBe(2);
    expect(nearestSlot(1, layout)).toBe(4);
    expect(nearestSlot(1.3, layout)).toBe(4);
    expect(nearestSlot(0.5, chart([]))).toBeNull();
  });

  it('moves one slot and stops at the edges', () => {
    expect(stepSlot(2, 1, 5)).toBe(3);
    expect(stepSlot(2, -1, 5)).toBe(1);
    expect(stepSlot(0, -1, 5)).toBe(0);
    expect(stepSlot(4, 1, 5)).toBe(4);
  });
});
