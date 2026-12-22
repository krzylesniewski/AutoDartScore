import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { playerDays } from '../test/snapshots';
import { DailyTriplesChart } from './DailyTriplesChart';

function readout(container: HTMLElement): string | null | undefined {
  return container.querySelector('[data-readout]')?.textContent;
}

function valueLabels(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll('[data-value-label]')].map((label) => label.textContent);
}

function listed(container: HTMLElement): (string | null)[] {
  return within(container.querySelector('ol') as HTMLElement)
    .getAllByRole('listitem')
    .map((item) => item.textContent);
}

const days = playerDays({ 15: { t20Hits: 3, t19Hits: 1, t18Hits: 2 }, 17: {}, 21: { t20Hits: 12, t18Hits: 1 } });

describe('DailyTriplesChart', () => {
  it('names the chart and reads today by default', () => {
    const { container } = render(<DailyTriplesChart days={days} />);
    expect(screen.getByRole('img', { name: 'Wykres trafień T20, T19 i T18 na dzień' })).toBeTruthy();
    expect(readout(container)).toBe('dziś · T20 12 · T19 0 · T18 1');
  });

  it('names the three series in the legend and shows no values at the points', () => {
    const { container } = render(<DailyTriplesChart days={days} />);
    const legend = container.querySelector('ul') as HTMLElement;
    expect(
      within(legend)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['T20', 'T19', 'T18']);
    expect(valueLabels(container)).toEqual([]);
  });

  it('draws a point for zero hits and none for a day without games', () => {
    const { container } = render(<DailyTriplesChart days={days} />);
    expect(container.querySelectorAll('[data-plot] [data-marker="accent"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-plot] [data-marker="text"]')).toHaveLength(3);
    expect(container.querySelectorAll('[data-plot] [data-marker="muted"]')).toHaveLength(3);
  });

  it('lists every day for screen readers', () => {
    const { container } = render(<DailyTriplesChart days={days} />);
    expect(listed(container)).toEqual([
      'wt 15.12: T20 3, T19 1, T18 2',
      'śr 16.12: brak gier',
      'cz 17.12: T20 0, T19 0, T18 0',
      'pt 18.12: brak gier',
      'sb 19.12: brak gier',
      'nd 20.12: brak gier',
      'dziś: T20 12, T19 0, T18 1',
    ]);
  });

  it('says when there are no games in the window', () => {
    render(<DailyTriplesChart days={playerDays()} />);
    expect(screen.getByText('Brak gier w ostatnich 7 dniach.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
