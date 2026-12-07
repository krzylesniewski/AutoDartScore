import { describe, expect, it } from 'vitest';
import { periodStart, startOfDay } from './period.js';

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
