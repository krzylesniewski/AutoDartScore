import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { playerDays } from '../test/snapshots';
import { DailyDoublesChart } from './DailyDoublesChart';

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

const days = playerDays({
  15: { doubleAttempts: 2, doublesHit: 0, doublesPercent: 0 },
  17: {},
  18: { doubleAttempts: 12, doublesHit: 4, doublesPercent: 33.3 },
});

describe('DailyDoublesChart', () => {
  it('names the chart with the last percent and reads hits and attempts after it', () => {
    const { container } = render(<DailyDoublesChart days={days} />);
    expect(screen.getByRole('img', { name: 'Wykres % doubli na dzień, ostatnio 33%' })).toBeTruthy();
    expect(readout(container)).toBe('pt 18.12 · 33% · 4/12');
  });

  it('shows a whole percent at every point', () => {
    const { container } = render(<DailyDoublesChart days={days} />);
    expect(container.querySelectorAll('[data-plot] [data-marker]')).toHaveLength(2);
    expect(valueLabels(container)).toEqual(['0%', '33%']);
  });

  it('lists every day for screen readers', () => {
    const { container } = render(<DailyDoublesChart days={days} />);
    expect(listed(container)).toEqual([
      'wt 15.12: 0%, 0/2',
      'śr 16.12: brak gier',
      'cz 17.12: brak prób na double',
      'pt 18.12: 33%, 4/12',
      'sb 19.12: brak gier',
      'nd 20.12: brak gier',
      'dziś: brak gier',
    ]);
  });

  it('says when there are no games in the window', () => {
    render(<DailyDoublesChart days={playerDays()} />);
    expect(screen.getByText('Brak gier w ostatnich 7 dniach.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('says when no game in the window has an attempt on a double', () => {
    render(<DailyDoublesChart days={playerDays({ 18: { average: 40 } })} />);
    expect(screen.getByText('Brak prób na double w ostatnich 7 dniach.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
