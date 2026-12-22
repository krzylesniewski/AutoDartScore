import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { LineChartSeries } from '../game/line-chart';
import { LineChart, type LineChartProps } from './LineChart';

function slots(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    axisLabel: `D${index + 1}`,
    readoutLabel: `D${index + 1}`,
    srLabel: `Miejsce ${index + 1}`,
  }));
}

const one: LineChartSeries[] = [{ id: 'a', label: 'Średnia', values: [40, 60, 50, null], style: 'accent' }];
const three: LineChartSeries[] = [
  { id: 't20', label: 'T20', values: [1, 2, 3], style: 'accent' },
  { id: 't19', label: 'T19', values: [2, null, 1], style: 'text' },
  { id: 't18', label: 'T18', values: [0, 1, 2], style: 'muted' },
];

function renderChart(props: Partial<LineChartProps> = {}) {
  const series = props.series ?? one;
  return render(
    <LineChart
      label="Wykres testowy"
      slots={slots(series[0]?.values.length ?? 0)}
      series={series}
      scale="average"
      valueLabels="none"
      separators={[]}
      formatValue={(value) => value.toFixed(1)}
      formatAxis={(value) => String(value)}
      emptySlotText="—"
      emptyText="Brak danych."
      {...props}
    />,
  );
}

function readout(container: HTMLElement): string | null | undefined {
  return container.querySelector('[aria-live="polite"]')?.textContent;
}

function plot(container: HTMLElement): HTMLElement {
  const element = container.querySelector<HTMLElement>('[data-plot]');
  if (element === null) {
    throw new Error('no plot');
  }
  return element;
}

describe('LineChart', () => {
  it('names the SVG and draws no SVG text', () => {
    renderChart();
    const chart = screen.getByRole('img', { name: 'Wykres testowy' });
    expect(chart.tagName.toLowerCase()).toBe('svg');
    expect(chart.querySelector('text')).toBeNull();
  });

  it('lists one item per slot for screen readers, with the empty text for a slot without a value', () => {
    renderChart();
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['Miejsce 1: 40.0', 'Miejsce 2: 60.0', 'Miejsce 3: 50.0', 'Miejsce 4: —']);
  });

  it('names each series in the list when there are several', () => {
    const { container } = renderChart({ series: three });
    const items = within(container.querySelector('ol') as HTMLElement).getAllByRole('listitem');
    expect(items[1]?.textContent).toBe('Miejsce 2: T20 2.0, T19 —, T18 1.0');
  });

  it('starts the readout at the last slot with data, without a guide', () => {
    const { container } = renderChart();
    expect(readout(container)).toBe('D3 · 50.0');
    expect(container.querySelector('[data-guide]')).toBeNull();
  });

  it('moves the readout with the arrow keys, stops at the edges and shows the guide', () => {
    const { container } = renderChart();
    const group = screen.getByRole('group', { name: 'Odczyt wykresu, strzałki w lewo i w prawo' });
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(readout(container)).toBe('D2 · 60.0');
    expect(container.querySelector('[data-guide]')).not.toBeNull();
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    fireEvent.keyDown(group, { key: 'ArrowLeft' });
    expect(readout(container)).toBe('D1 · 40.0');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(readout(container)).toBe('D2 · 60.0');
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(readout(container)).toBe('D4 · —');
    expect(container.querySelector('[data-guide]')?.getAttribute('x1')).toBe('586');
  });

  it('prevents the default arrow key action only', () => {
    renderChart();
    const group = screen.getByRole('group');
    expect(fireEvent.keyDown(group, { key: 'ArrowLeft' })).toBe(false);
    expect(fireEvent.keyDown(group, { key: 'Tab' })).toBe(true);
  });

  it('picks the nearest slot under the mouse and ignores a plot without width', () => {
    const { container } = renderChart();
    const target = plot(container);
    target.getBoundingClientRect = () => ({
      left: 100,
      width: 400,
      top: 0,
      height: 176,
      right: 500,
      bottom: 176,
      x: 100,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerMove(target, { pointerType: 'mouse', clientX: 110 });
    expect(readout(container)).toBe('D1 · 40.0');
    fireEvent.pointerLeave(target, { pointerType: 'mouse' });
    expect(readout(container)).toBe('D1 · 40.0');
    fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 330 });
    expect(readout(container)).toBe('D3 · 50.0');
    target.getBoundingClientRect = () => ({ left: 0, width: 0, top: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerMove(target, { pointerType: 'mouse', clientX: 0 });
    expect(readout(container)).toBe('D3 · 50.0');
  });

  it('has exactly one tab stop', () => {
    const { container } = renderChart();
    expect(container.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
    expect(container.querySelectorAll('[tabindex]')).toHaveLength(1);
  });

  it('shows a legend with three series and none with one', () => {
    const { container, unmount } = renderChart();
    expect(container.querySelector('ul')).toBeNull();
    unmount();
    renderChart({ series: three });
    expect(screen.getByText('T20')).toBeTruthy();
    expect(screen.getByText('T19')).toBeTruthy();
    expect(screen.getByText('T18')).toBeTruthy();
  });

  it('gives the three styles different markers, colours and dash patterns', () => {
    const { container } = renderChart({ series: three });
    const markers = [...plot(container).querySelectorAll('[data-marker]')].map((marker) => marker.getAttribute('data-marker'));
    expect(new Set(markers)).toEqual(new Set(['accent', 'text', 'muted']));
    const lines = ['t20', 't19', 't18'].map((id) => container.querySelector(`path[data-series="${id}"]`));
    expect(lines.map((line) => line?.getAttribute('stroke-dasharray') ?? 'solid')).toEqual(['solid', '8 6', '0.1 6']);
    const colours = lines.map((line) => line?.getAttribute('class')?.match(/stroke-\(--color-[a-z-]+\)/)?.[0]);
    expect(colours).toEqual(['stroke-(--color-accent)', 'stroke-(--color-text)', 'stroke-(--color-text-muted)']);
    const shapes = ['accent', 'text', 'muted'].map((style) => plot(container).querySelector(`[data-marker="${style}"]`)?.className ?? '');
    expect(shapes[0]).toContain('rounded-full');
    expect(shapes[1]).toContain('rounded-none');
    expect(shapes[2]).toContain('clip-path:polygon');
  });

  it('keeps lines and markers visible in forced-colours mode', () => {
    const { container } = renderChart({ series: three });
    for (const line of container.querySelectorAll('path[data-series]')) {
      expect(line.getAttribute('class')).toContain('forced-colors:stroke-[CanvasText]');
    }
    for (const marker of container.querySelectorAll('[data-marker]')) {
      expect(marker.className).toContain('forced-color-adjust-none');
      expect(marker.className).toContain('forced-colors:bg-[CanvasText]');
    }
    for (const grid of container.querySelectorAll('line[data-grid]')) {
      expect(grid.getAttribute('class')).toContain('forced-colors:stroke-[GrayText]');
    }
  });

  it('draws only the last marker of each series above 30 slots', () => {
    const values = Array.from({ length: 40 }, (_, index) => 40 + (index % 7));
    const { container } = renderChart({
      series: [
        { id: 'a', label: 'A', values, style: 'accent' },
        { id: 'b', label: 'B', values: values.map((value) => value - 10), style: 'text' },
      ],
    });
    expect(plot(container).querySelectorAll('[data-marker]')).toHaveLength(2);
  });

  it('draws every marker and the area for a short single series', () => {
    const { container } = renderChart();
    expect(plot(container).querySelectorAll('[data-marker]')).toHaveLength(3);
    expect(container.querySelector('path[fill^="url(#"]')).not.toBeNull();
  });

  it('shows only the empty text without values', () => {
    const { container } = renderChart({ series: [{ id: 'a', label: 'A', values: [null, null], style: 'accent' }] });
    expect(screen.getByText('Brak danych.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(container.querySelector('[tabindex="0"]')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
  });
});
