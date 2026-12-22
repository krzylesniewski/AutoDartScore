import { describe, expect, it } from 'vitest';
import { playerDays } from '../test/snapshots';
import { dailyAverageChart, dailyDoublesChart, dailyTriplesChart, hasGames } from './daily-charts';

const days = playerDays({
  15: { average: 45.5, t20Hits: 3, t19Hits: 1, t18Hits: 2, doubleAttempts: 12, doublesHit: 4, doublesPercent: 33.3 },
  17: {},
  21: { average: 60.25, t20Hits: 5, doubleAttempts: 2, doublesHit: 0, doublesPercent: 0 },
});

describe('daily chart slots', () => {
  it.each([
    ['average', dailyAverageChart],
    ['triples', dailyTriplesChart],
    ['doubles', dailyDoublesChart],
  ])('gives the %s chart one slot per day, the last one is today', (_, chart) => {
    const { slots, series } = chart(days);
    const labels = ['wt 15.12', 'śr 16.12', 'cz 17.12', 'pt 18.12', 'sb 19.12', 'nd 20.12', 'dziś'];
    expect(slots.map((slot) => slot.axisLabel)).toEqual(labels);
    expect(slots.map((slot) => slot.readoutLabel)).toEqual(labels);
    expect(slots.map((slot) => slot.srLabel)).toEqual(labels);
    expect(slots.map((slot) => slot.axisLabelShort)).toEqual(['15.12', '16.12', '17.12', '18.12', '19.12', '20.12', 'dziś']);
    for (const entry of series) {
      expect(entry.values).toHaveLength(7);
      expect(entry.values[1]).toBeNull();
    }
    expect(slots[1]?.noValueText).toBe('brak gier');
  });
});

describe('dailyAverageChart', () => {
  it('has no value on a day with games but without a completed leg', () => {
    const { slots, series } = dailyAverageChart(days);
    expect(series.map((entry) => entry.values)).toEqual([[45.5, null, null, null, null, null, 60.25]]);
    expect(slots[2]?.noValueText).toBe('brak ukończonych legów');
  });
});

describe('dailyTriplesChart', () => {
  it('keeps zero hits as 0 on a day with games', () => {
    const { series } = dailyTriplesChart(days);
    expect(series.map(({ id, label, style, values }) => ({ id, label, style, values }))).toEqual([
      { id: 't20', label: 'T20', style: 'accent', values: [3, null, 0, null, null, null, 5] },
      { id: 't19', label: 'T19', style: 'text', values: [1, null, 0, null, null, null, 0] },
      { id: 't18', label: 'T18', style: 'muted', values: [2, null, 0, null, null, null, 0] },
    ]);
  });
});

describe('dailyDoublesChart', () => {
  it('gives hits and attempts as the detail of a day with an attempt', () => {
    const { slots, series } = dailyDoublesChart(days);
    expect(series.map((entry) => entry.values)).toEqual([[33.3, null, null, null, null, null, 0]]);
    expect(slots.map((slot) => slot.detail)).toEqual(['4/12', undefined, undefined, undefined, undefined, undefined, '0/2']);
  });

  it('names a day with games but without an attempt', () => {
    expect(dailyDoublesChart(days).slots[2]?.noValueText).toBe('brak prób na double');
  });
});

describe('hasGames', () => {
  it('is false only when every day is without games', () => {
    expect(hasGames(playerDays())).toBe(false);
    expect(hasGames(playerDays({ 16: {} }))).toBe(true);
  });
});
