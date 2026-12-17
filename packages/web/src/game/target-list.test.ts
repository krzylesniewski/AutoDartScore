import { describe, expect, it } from 'vitest';
import { drawCount, drawTargets, removeTarget } from './target-list';

const POOL = ['a', 'b', 'c', 'd', 'e'] as const;

describe('removeTarget', () => {
  it('removes the item at the index', () => {
    expect(removeTarget(POOL, 0)).toEqual(['b', 'c', 'd', 'e']);
    expect(removeTarget(POOL, 2)).toEqual(['a', 'b', 'd', 'e']);
    expect(removeTarget(POOL, 4)).toEqual(['a', 'b', 'c', 'd']);
  });

  it.each([-1, 5, 1.5, Number.NaN])('returns the same array for index %s', (index) => {
    expect(removeTarget(POOL, index)).toBe(POOL);
  });
});

describe('drawCount', () => {
  it.each([
    [0, 4],
    [1, 2],
    [2, 2],
    [5, 5],
  ])('draws for %i selected items %i items', (selected, count) => {
    expect(drawCount(selected, 2)).toBe(count);
  });
});

describe('drawTargets', () => {
  it('draws different items from the pool', () => {
    for (let round = 0; round < 50; round += 1) {
      const drawn = drawTargets(POOL, 4);
      expect(new Set(drawn).size).toBe(4);
      expect(drawn.every((item) => POOL.includes(item))).toBe(true);
    }
  });

  it('leaves the pool unchanged', () => {
    const pool = [...POOL];
    drawTargets(pool, 3, () => 0.9);
    expect(pool).toEqual(POOL);
  });

  it('stays in the pool for random() of 0 and 1', () => {
    expect(drawTargets(POOL, 3, () => 0)).toEqual(['a', 'b', 'c']);
    expect(drawTargets(POOL, 3, () => 1)).toEqual(['e', 'a', 'b']);
  });

  it('draws no more items than the pool has', () => {
    expect(drawTargets(POOL, 9)).toHaveLength(5);
  });
});
