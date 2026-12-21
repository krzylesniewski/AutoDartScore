import { describe, expect, it } from 'vitest';
import { buildDaily, type DailyGame } from './daily.js';
import { EMPTY_TOTALS, type PlayerTotals } from './tally.js';

const DAYS = ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18'];

function game(createdAt: string, legs: readonly [number, number][], totals: Partial<PlayerTotals> = {}): DailyGame {
  return {
    createdAt,
    legs: legs.map(([points, darts], legIndex) => ({ playerId: 'anna', legIndex, points, darts })),
    totals: { ...EMPTY_TOTALS, ...totals },
  };
}

const EMPTY_DAY = {
  games: 0,
  average: null,
  t20Hits: 0,
  t19Hits: 0,
  t18Hits: 0,
  doubleAttempts: 0,
  doublesHit: 0,
  doublesPercent: null,
};

describe('buildDaily', () => {
  it('gives an empty day without games', () => {
    expect(buildDaily(['2026-11-18'], [])).toEqual([{ date: '2026-11-18', ...EMPTY_DAY }]);
  });

  it('counts closed turns of a game without a completed leg but gives no average', () => {
    const days = buildDaily(DAYS, [
      game('2026-11-18T10:00:00.000Z', [], { t20Hits: 2, t19Hits: 1, t18Hits: 3, doubleAttempts: 4, doublesHit: 1 }),
    ]);
    expect(days.at(-1)).toEqual({
      date: '2026-11-18',
      games: 1,
      average: null,
      t20Hits: 2,
      t19Hits: 1,
      t18Hits: 3,
      doubleAttempts: 4,
      doublesHit: 1,
      doublesPercent: 25,
    });
  });

  it('puts games on their own days', () => {
    const days = buildDaily(DAYS, [
      game('2026-11-13T18:00:00.000Z', [[90, 3]], { t20Hits: 1 }),
      game('2026-11-17T18:00:00.000Z', [[45, 3]], { t20Hits: 2 }),
      game('2026-11-17T19:00:00.000Z', [[75, 3]]),
    ]);
    expect(days.map((day) => [day.date, day.games, day.average, day.t20Hits])).toEqual([
      ['2026-11-12', 0, null, 0],
      ['2026-11-13', 1, 90, 1],
      ['2026-11-14', 0, null, 0],
      ['2026-11-15', 0, null, 0],
      ['2026-11-16', 0, null, 0],
      ['2026-11-17', 2, 60, 2],
      ['2026-11-18', 0, null, 0],
    ]);
  });

  it('counts a game started at 23:50 Warsaw time for that day, not the next', () => {
    const days = buildDaily(DAYS, [game('2026-11-15T22:50:00.000Z', [[60, 3]])]);
    expect(days.find((day) => day.date === '2026-11-15')?.games).toBe(1);
    expect(days.find((day) => day.date === '2026-11-16')?.games).toBe(0);
  });

  it('has no doubles percent without a double attempt', () => {
    const [day] = buildDaily(['2026-11-18'], [game('2026-11-18T10:00:00.000Z', [[60, 3]], { t20Hits: 1 })]);
    expect(day?.doubleAttempts).toBe(0);
    expect(day?.doublesPercent).toBeNull();
  });

  it('averages the day as total points over total darts, not as a mean of game averages', () => {
    // Średnie gier to 50 i 30, więc średnia średnich dałaby 40.
    const [day] = buildDaily(['2026-11-18'], [game('2026-11-18T09:00:00.000Z', [[50, 3]]), game('2026-11-18T10:00:00.000Z', [[70, 7]])]);
    expect(day?.average).toBe(36);
  });

  it('ignores a game outside the days and keeps one entry per day in input order', () => {
    const days = ['2026-11-18', '2026-11-12', '2026-11-15'];
    const result = buildDaily(days, [game('2026-11-11T12:00:00.000Z', [[60, 3]]), game('2026-11-19T12:00:00.000Z', [[60, 3]])]);
    expect(result).toEqual(days.map((date) => ({ date, ...EMPTY_DAY })));
  });
});
