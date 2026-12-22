import type { PlayerFormPoint } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { formChartData } from './form-chart';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');

function game(createdAt: string, average: number, index = 0): PlayerFormPoint {
  return { matchId: `m${index + 1}`, type: 'match', createdAt, average, legs: 1 };
}

describe('formChartData', () => {
  it('labels the first game of each day and separates the days', () => {
    const data = formChartData(
      [game('2026-12-20T18:00:00.000Z', 45.5, 0), game('2026-12-20T19:00:00.000Z', 52, 1), game('2026-12-21T09:00:00.000Z', 60.25, 2)],
      NOW,
    );
    expect(data.slots).toEqual([
      { axisLabel: '20.12', readoutLabel: '20.12', srLabel: 'Gra 1, 20.12' },
      { readoutLabel: '20.12', srLabel: 'Gra 2, 20.12' },
      { axisLabel: 'dziś', readoutLabel: 'dziś', srLabel: 'Gra 3, dziś' },
    ]);
    expect(data.separators).toEqual([2]);
    expect(data.series).toEqual([{ id: 'average', label: 'Forma', values: [45.5, 52, 60.25], style: 'accent' }]);
  });

  it('puts a game at 23:30 UTC in December on the next Warsaw day', () => {
    const data = formChartData([game('2026-12-19T22:00:00.000Z', 40, 0), game('2026-12-20T23:30:00.000Z', 50, 1)], NOW);
    expect(data.slots.map((slot) => slot.axisLabel)).toEqual(['19.12', 'dziś']);
    expect(data.separators).toEqual([1]);
  });

  it('has no slots without games', () => {
    expect(formChartData([], NOW)).toEqual({
      slots: [],
      series: [{ id: 'average', label: 'Forma', values: [], style: 'accent' }],
      separators: [],
    });
  });

  it('keeps one slot per game for 40 games', () => {
    const games = Array.from({ length: 40 }, (_, index) =>
      game(`2026-12-21T0${Math.floor(index / 10)}:${String(index % 10).padStart(2, '0')}:00.000Z`, 50, index),
    );
    const data = formChartData(games, NOW);
    expect(data.slots).toHaveLength(40);
    expect(data.series[0]?.values).toHaveLength(40);
    expect(data.slots.filter((slot) => slot.axisLabel !== undefined)).toHaveLength(1);
    expect(data.separators).toEqual([]);
  });
});
