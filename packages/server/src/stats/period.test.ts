import { describe, expect, it } from 'vitest';
import { dayKey, periodStart, startOfDay, trendDays, trendStart } from './period.js';

const NOW = Date.UTC(2026, 10, 15, 12, 30, 45, 678);

describe('periodStart', () => {
  it('has no bound for all', () => {
    expect(periodStart('all', NOW)).toBeNull();
  });

  it('goes back exactly 30 days for 30d', () => {
    expect(periodStart('30d', NOW)).toBe('2026-10-16T12:30:45.678Z');
    expect(Date.parse(periodStart('30d', NOW) ?? '')).toBe(NOW - 30 * 86_400_000);
  });

  it('goes back exactly 7 rolling days for 7d', () => {
    expect(periodStart('7d', NOW)).toBe('2026-11-08T12:30:45.678Z');
    expect(Date.parse(periodStart('7d', NOW) ?? '')).toBe(NOW - 7 * 86_400_000);
  });
});

describe('today', () => {
  it('starts at midnight in Poland in winter (UTC+1)', () => {
    expect(periodStart('today', NOW)).toBe('2026-11-14T23:00:00.000Z');
  });

  it('starts at midnight in Poland in summer (UTC+2)', () => {
    expect(periodStart('today', Date.UTC(2026, 6, 10, 8, 0))).toBe('2026-07-09T22:00:00.000Z');
  });

  it('is already the next day in Poland shortly after midnight while UTC is still on the previous day', () => {
    expect(periodStart('today', Date.UTC(2026, 10, 15, 23, 30))).toBe('2026-11-15T23:00:00.000Z');
  });

  it('keeps midnight on the days the clocks change', () => {
    expect(periodStart('today', Date.UTC(2026, 2, 29, 12, 0))).toBe('2026-03-28T23:00:00.000Z');
    expect(periodStart('today', Date.UTC(2026, 9, 25, 12, 0))).toBe('2026-10-24T22:00:00.000Z');
  });

  it('works in UTC too', () => {
    expect(new Date(startOfDay(NOW, 'UTC')).toISOString()).toBe('2026-11-15T00:00:00.000Z');
  });
});

describe('trend window', () => {
  it('starts at local midnight six days back across the March clock change', () => {
    const now = Date.parse('2026-04-01T10:00:00Z');
    expect(trendStart(now)).toBe('2026-03-25T23:00:00.000Z');
    expect(trendDays(now)).toEqual(['2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31', '2026-04-01']);
  });

  it('starts at local midnight six days back across the October clock change', () => {
    const now = Date.parse('2026-10-28T12:00:00Z');
    expect(trendStart(now)).toBe('2026-10-21T22:00:00.000Z');
    expect(trendDays(now)).toEqual(['2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28']);
  });

  it('is already the next day in Poland shortly after midnight while UTC is still on the previous day', () => {
    const now = Date.parse('2026-11-15T23:30:00Z');
    expect(dayKey(now)).toBe('2026-11-16');
    expect(trendStart(now)).toBe('2026-11-09T23:00:00.000Z');
    expect(trendDays(now).at(-1)).toBe('2026-11-16');
    expect(trendDays(now)).toHaveLength(7);
  });

  it('puts a late evening in UTC on the next Polish day', () => {
    expect(dayKey(Date.parse('2026-10-24T22:30:00Z'))).toBe('2026-10-25');
  });
});
