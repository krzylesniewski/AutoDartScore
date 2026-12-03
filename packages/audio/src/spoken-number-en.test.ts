import { describe, expect, it } from 'vitest';
import { spokenNumberEn } from './index.js';

describe('spokenNumberEn', () => {
  it.each([
    [0, 'No score'],
    [7, 'seven'],
    [11, 'eleven'],
    [19, 'nineteen'],
    [20, 'twenty'],
    [45, 'forty-five'],
    [88, 'eighty-eight'],
    [100, 'one hundred'],
    [101, 'one hundred and one'],
    [115, 'one hundred and fifteen'],
    [128, 'one hundred and twenty-eight'],
    [140, 'one hundred and forty'],
    [180, 'one hundred and eighty'],
  ])('reads %i as %s', (value, words) => {
    expect(spokenNumberEn(value)).toBe(words);
  });

  it('reads every turn total from 0 to 180 as words', () => {
    for (let value = 0; value <= 180; value++) {
      const words = spokenNumberEn(value);
      expect(words).not.toBe('');
      expect(words).not.toMatch(/\d/);
      expect(words).not.toMatch(/^ | $| {2}|-$|- /);
    }
  });

  it.each([-1, 181, 2.5])('throws RangeError for %d', (value) => {
    expect(() => spokenNumberEn(value)).toThrow(RangeError);
  });
});
