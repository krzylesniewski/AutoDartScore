import { describe, expect, it } from 'vitest';
import { moveItem } from './move-item';

describe('moveItem', () => {
  const list = ['a', 'b', 'c', 'd'] as const;

  it('moves an item up', () => {
    expect(moveItem(list, 2, -1)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('moves an item down', () => {
    expect(moveItem(list, 0, 1)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('leaves the input unchanged', () => {
    moveItem(list, 1, 1);
    expect(list).toEqual(['a', 'b', 'c', 'd']);
  });

  it('returns the same list when the first item moves up or the last moves down', () => {
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(moveItem(list, 3, 1)).toBe(list);
  });

  it('returns the same list for an index out of range or not an integer', () => {
    for (const index of [-1, 4, 10, 1.5, Number.NaN]) {
      expect(moveItem(list, index, 1)).toBe(list);
      expect(moveItem(list, index, -1)).toBe(list);
    }
    const empty: readonly string[] = [];
    expect(moveItem(empty, 0, 1)).toBe(empty);
  });
});
