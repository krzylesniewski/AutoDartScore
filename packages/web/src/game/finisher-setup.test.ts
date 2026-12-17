import { isThreeDartCheckout } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { addFinisherTarget, checkFinisherTarget, drawFinisherTargets } from './finisher-setup';

const RANGES = [
  { range: '2-50', from: 2, to: 50, size: 49 },
  { range: '51-100', from: 51, to: 100, size: 50 },
  { range: '101-170', from: 101, to: 170, size: 63 },
  { range: 'all', from: 2, to: 170, size: 162 },
] as const;

describe('checkFinisherTarget', () => {
  it.each(['2', '40', '121', '170', ' 121 '])('accepts „%s”', (text) => {
    expect(checkFinisherTarget(text, [])).toEqual({ status: 'ok', target: Number(text) });
  });

  it.each(['', '   '])('reports „%s” as empty', (text) => {
    expect(checkFinisherTarget(text, [121])).toEqual({ status: 'empty' });
  });

  it.each(['0', '1', '171', '99999999999999999999', '12,5', '12.5', '-5', '+5', '1e2', '0x10', 'abc', '12 1'])(
    'reports „%s” as out of range',
    (text) => {
      expect(checkFinisherTarget(text, [])).toEqual({ status: 'out_of_range' });
    },
  );

  it.each([159, 162, 163, 165, 166, 168, 169])('reports %i as impossible', (score) => {
    expect(checkFinisherTarget(String(score), [])).toEqual({ status: 'impossible', score });
  });

  it('reports a listed checkout as a duplicate', () => {
    expect(checkFinisherTarget('121', [40, 121])).toEqual({ status: 'duplicate', score: 121 });
    expect(checkFinisherTarget('0121', [40, 121])).toEqual({ status: 'duplicate', score: 121 });
  });
});

describe('addFinisherTarget', () => {
  it('appends checkouts in pick order', () => {
    expect(addFinisherTarget(addFinisherTarget([], 121), 40)).toEqual([121, 40]);
  });

  it('returns the same list for a duplicate', () => {
    const targets = [121, 40];
    expect(addFinisherTarget(targets, 121)).toBe(targets);
  });

  it('refuses a 7th checkout', () => {
    const targets = [10, 20, 30, 40, 50, 60];
    expect(addFinisherTarget(targets, 70)).toBe(targets);
  });
});

describe('drawFinisherTargets', () => {
  it.each(RANGES)('draws different closable scores inside $range', ({ range, from, to }) => {
    for (const count of [2, 3, 4, 5, 6]) {
      for (let round = 0; round < 50; round += 1) {
        const drawn = drawFinisherTargets(range, count);
        expect(drawn).toHaveLength(count);
        expect(new Set(drawn).size).toBe(count);
        expect(drawn.every((score) => score >= from && score <= to && isThreeDartCheckout(score))).toBe(true);
      }
    }
  });

  it.each(RANGES)('has $size scores to draw in $range', ({ range, from, to, size }) => {
    const pool = drawFinisherTargets(range, 1000, () => 0);
    expect(pool).toHaveLength(size);
    expect(pool[0]).toBe(from);
    expect(pool.at(-1)).toBe(to);
  });

  it.each(RANGES)('stays inside $range for random() of 0 and 1', ({ range, from, to }) => {
    expect(drawFinisherTargets(range, 2, () => 0)).toEqual([from, from + 1]);
    expect(drawFinisherTargets(range, 2, () => 1)).toEqual([to, from]);
  });
});
