import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { playerDays } from '../test/snapshots';
import { DailyAverageChart } from './DailyAverageChart';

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

const days = playerDays({ 15: { average: 45.5 }, 17: {}, 18: { average: 52 }, 20: { average: 60.25 } });

describe('DailyAverageChart', () => {
  it('names the chart with the last average and reads that day by default', () => {
    const { container } = render(<DailyAverageChart days={days} />);
    expect(screen.getByRole('img', { name: 'Wykres średniej dnia, ostatnia średnia 60,25' })).toBeTruthy();
    expect(readout(container)).toBe('nd 20.12 · 60,25');
  });

  it('shows the value at every point', () => {
    const { container } = render(<DailyAverageChart days={days} />);
    expect(container.querySelectorAll('[data-plot] [data-marker]')).toHaveLength(3);
    expect(valueLabels(container)).toEqual(['45,50', '52,00', '60,25']);
  });

  it('lists every day for screen readers', () => {
    const { container } = render(<DailyAverageChart days={days} />);
    expect(listed(container)).toEqual([
      'wt 15.12: 45,50',
      'śr 16.12: brak gier',
      'cz 17.12: brak ukończonych legów',
      'pt 18.12: 52,00',
      'sb 19.12: brak gier',
      'nd 20.12: 60,25',
      'dziś: brak gier',
    ]);
  });

  it('says when there are no games in the window', () => {
    render(<DailyAverageChart days={playerDays()} />);
    expect(screen.getByText('Brak gier w ostatnich 7 dniach.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('says when no game in the window has a completed leg', () => {
    render(<DailyAverageChart days={playerDays({ 18: {} })} />);
    expect(screen.getByText('Brak ukończonych legów w ostatnich 7 dniach.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
