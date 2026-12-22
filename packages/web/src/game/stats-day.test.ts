import { describe, expect, it } from 'vitest';
import { formatStatsDay, statsDayKey } from './stats-day';

describe('statsDayKey', () => {
  it('moves a late December evening in UTC to the next Warsaw day (UTC+1)', () => {
    expect(statsDayKey('2026-12-20T23:30:00.000Z')).toBe('2026-12-21');
    expect(statsDayKey('2026-12-20T22:30:00.000Z')).toBe('2026-12-20');
  });

  it('uses UTC+2 after the March clock change', () => {
    expect(statsDayKey('2026-03-29T22:30:00.000Z')).toBe('2026-03-30');
    expect(statsDayKey('2026-03-29T21:30:00.000Z')).toBe('2026-03-29');
  });

  it('accepts a timestamp', () => {
    expect(statsDayKey(Date.parse('2026-12-20T23:30:00.000Z'))).toBe('2026-12-21');
  });
});

describe('formatStatsDay', () => {
  it('names today', () => {
    expect(formatStatsDay('2026-12-21', '2026-12-21')).toBe('dziś');
  });

  it('shows another day as zero-padded DD.MM', () => {
    expect(formatStatsDay('2026-12-05', '2026-12-21')).toBe('05.12');
    expect(formatStatsDay('2026-01-09', '2026-12-21')).toBe('09.01');
  });
});
