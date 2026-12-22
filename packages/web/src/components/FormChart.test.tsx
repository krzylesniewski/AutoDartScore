import type { PlayerFormPoint } from '@autoscore/schema';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { pl } from '../i18n/pl';
import { FormChart } from './FormChart';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');

// Gry o 10:30 UTC, czyli 11:30 w Warszawie, po jednej dziennie. Ostatnia jest dzisiaj.
function form(averages: readonly number[]): PlayerFormPoint[] {
  return averages.map((average, index) => ({
    matchId: `m${index + 1}`,
    type: 'match',
    createdAt: new Date(Date.parse('2026-12-21T10:30:00.000Z') - (averages.length - 1 - index) * 86_400_000).toISOString(),
    average,
    legs: 1,
  }));
}

function chart(): HTMLElement {
  return screen.getByRole('img', { name: /^Wykres formy/ });
}

// Liczby osi mają położenie w stylu inline. Niewidoczna kopia trzymająca szerokość osi go nie ma.
function axisLabels(container: HTMLElement): (string | null)[][] {
  return [...container.querySelectorAll('[aria-hidden="true"]:not([data-value-label])')].map((axis) =>
    [...axis.querySelectorAll(':scope > span[style]')].map((label) => label.textContent),
  );
}

function valueLabels(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll('[data-value-label]')].map((label) => label.textContent);
}

describe('FormChart', () => {
  it('shows the empty state without games', () => {
    render(<FormChart points={[]} now={NOW} />);
    expect(screen.getByText(pl.formEmpty)).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(pl.formEmpty).toBe('Brak ukończonych legów w ostatnich 7 dniach.');
  });

  it('draws one dashed horizontal grid line per round average, under the line', () => {
    render(<FormChart points={form([40, 80, 60])} now={NOW} />);
    const lines = [...chart().querySelectorAll('line[data-grid]')];
    expect(lines).toHaveLength(5);
    for (const line of lines) {
      expect(line.getAttribute('y1')).toBe(line.getAttribute('y2'));
      expect(line.getAttribute('vector-effect')).toBe('non-scaling-stroke');
      expect(line.getAttribute('stroke-dasharray')).not.toBeNull();
    }
    const children = [...chart().children];
    const lastGrid = children.findLastIndex((child) => child.hasAttribute('data-grid'));
    const line = children.findIndex((child) => child.hasAttribute('data-series'));
    expect(lastGrid).toBeLessThan(line);
  });

  it('labels the grid with averages and the days with dates and dziś, without game numbers', () => {
    const { container } = render(<FormChart points={form([40, 80, 60])} now={NOW} />);
    const labels = axisLabels(container);
    expect(labels).toContainEqual(['40,00', '50,00', '60,00', '70,00', '80,00']);
    expect(labels).toContainEqual(['19.12', '20.12', 'dziś']);
    expect(labels.flat()).not.toContain('1');
    expect(chart().querySelector('text')).toBeNull();
  });

  it('labels only the first game of each day and separates the days', () => {
    const points = [...form([40, 50]), { ...form([60])[0], matchId: 'm3', createdAt: '2026-12-21T11:00:00.000Z' } as PlayerFormPoint];
    const { container } = render(<FormChart points={points} now={NOW} />);
    expect(axisLabels(container)).toContainEqual(['20.12', 'dziś']);
    expect(chart().querySelectorAll('line[data-separator]')).toHaveLength(1);
  });

  it('shows values only at the highest, lowest and last game', () => {
    const { container } = render(<FormChart points={form([50, 70, 40, 55, 60])} now={NOW} />);
    expect(valueLabels(container)).toEqual(['70,00', '40,00', '60,00']);
  });

  it('reads the last game by default as date and average', () => {
    const { container } = render(<FormChart points={form([45.5, 60.25])} now={NOW} />);
    expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe('dziś · 60,25');
  });

  it('keeps the chart name and lists the games for screen readers', () => {
    const { container } = render(<FormChart points={form([45.5, 60.25])} now={NOW} />);
    expect(chart().getAttribute('aria-label')).toBe('Wykres formy: 2 gry, ostatnia średnia 60,25');
    const items = within(container.querySelector('ol') as HTMLElement).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['Gra 1, 20.12: 45,50', 'Gra 2, dziś: 60,25']);
  });
});
