import { describe, expect, it } from 'vitest';
import { CIRCLES_PER_ROW, LARGE_MAX, MAX_ROWS, tryRow } from './target-game-row';

const GROUP = 3;
const GROUPS_PER_ROW = CIRCLES_PER_ROW / GROUP;

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

describe('tryRow in groups of three (Snajper)', () => {
  it('pins the limits', () => {
    expect([LARGE_MAX, GROUP, GROUPS_PER_ROW, MAX_ROWS]).toEqual([9, 3, 4, 2]);
  });

  it('shows only the next dart before the first miss', () => {
    expect(tryRow(0, GROUP)).toEqual({ size: 'large', hidden: 0, groups: [[1]] });
  });

  it('keeps nine large circles in one group', () => {
    expect(tryRow(8, GROUP)).toEqual({ size: 'large', hidden: 0, groups: [range(1, 9)] });
  });

  it('groups ten circles by three from the first dart', () => {
    expect(tryRow(9, GROUP)).toEqual({ size: 'small', hidden: 0, groups: [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10]] });
  });

  it('shows all 24 darts of eight full groups', () => {
    const row = tryRow(23, GROUP);
    expect(row.hidden).toBe(0);
    expect(row.groups).toHaveLength(8);
    expect(row.groups.flat()).toEqual(range(1, 24));
  });

  it.each([
    [30, 9, 10, 31],
    [37, 15, 16, 38],
    [70, 48, 49, 71],
  ])('hides earlier darts at %i misses', (misses, hidden, first, last) => {
    const row = tryRow(misses, GROUP);
    expect(row.size).toBe('small');
    expect(row.hidden).toBe(hidden);
    expect(row.groups.flat()).toEqual(range(first, last));
    expect(row.groups.length).toBeLessThanOrEqual(GROUPS_PER_ROW * MAX_ROWS);
  });

  it('starts every visible group on a dart after a multiple of three', () => {
    for (const group of tryRow(37, GROUP).groups) {
      expect(((group[0] ?? 0) - 1) % GROUP).toBe(0);
    }
  });
});

describe('tryRow with single circles (Finisher)', () => {
  it('keeps nine large circles in one group', () => {
    expect(tryRow(8, 1)).toEqual({ size: 'large', hidden: 0, groups: [range(1, 9)] });
  });

  it('gives every small circle its own group', () => {
    expect(tryRow(9, 1)).toEqual({ size: 'small', hidden: 0, groups: range(1, 10).map((attempt) => [attempt]) });
  });

  it.each([
    [23, 0, 1, 24],
    [24, 1, 2, 25],
    [30, 7, 8, 31],
    [37, 14, 15, 38],
  ])('shows the last 24 circles at %i failed attempts', (failed, hidden, first, last) => {
    const row = tryRow(failed, 1);
    expect(row.size).toBe('small');
    expect(row.hidden).toBe(hidden);
    expect(row.groups).toEqual(range(first, last).map((attempt) => [attempt]));
  });
});
