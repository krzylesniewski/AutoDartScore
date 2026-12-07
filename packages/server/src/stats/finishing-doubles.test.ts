import type { DomainEvent, Hit } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { countFinishingDoubles, finishingDarts } from './finishing-doubles.js';

const S = (segment: Hit['segment']): Hit => ({ segment, multiplier: 1 });
const D = (segment: Hit['segment']): Hit => ({ segment, multiplier: 2 });
const T = (segment: Hit['segment']): Hit => ({ segment, multiplier: 3 });

function turn(playerId: string, darts: Hit[], remaining: number): DomainEvent {
  return { type: 'turn_completed', playerId, legIndex: 0, turnIndex: 0, darts, total: 0, remaining };
}

describe('finishingDarts', () => {
  it('takes the last dart of each turn that reaches zero', () => {
    const events: DomainEvent[] = [
      turn('p1', [T(20), T(20), T(20)], 121),
      turn('p2', [S(20), D(8)], 0),
      { type: 'leg_won', playerId: 'p2', legIndex: 0, checkout: 36, dartsThrown: 2 },
      turn('p1', [T(20), D(25)], 0),
      turn('p2', [D(1)], 0),
    ];
    expect(finishingDarts(events)).toEqual([
      { playerId: 'p2', segment: 8 },
      { playerId: 'p1', segment: 25 },
      { playerId: 'p2', segment: 1 },
    ]);
  });

  it('skips busts and turns that leave points', () => {
    const events: DomainEvent[] = [
      turn('p1', [S(1), D(1)], 2),
      { type: 'bust', playerId: 'p1', legIndex: 0, turnIndex: 1, darts: [D(20)], remaining: 32 },
    ];
    expect(finishingDarts(events)).toEqual([]);
  });
});

describe('countFinishingDoubles', () => {
  it('gives nothing without finishes', () => {
    expect(countFinishingDoubles([])).toEqual([]);
  });

  it('lists every double used, most frequent first', () => {
    const darts = [1, 20, 1, 25, 1, 20].map((segment) => ({ playerId: 'p1', segment: segment }));
    expect(countFinishingDoubles(darts)).toEqual([
      { segment: 1, count: 3 },
      { segment: 20, count: 2 },
      { segment: 25, count: 1 },
    ]);
  });

  it('puts the higher segment first at an equal count, Bull before D20', () => {
    const darts = [4, 20, 25, 16].map((segment) => ({ playerId: 'p1', segment: segment }));
    expect(countFinishingDoubles(darts).map((double) => double.segment)).toEqual([25, 20, 16, 4]);
  });

  it('counts the finishes of all players together', () => {
    expect(
      countFinishingDoubles([
        { playerId: 'p1', segment: 16 },
        { playerId: 'p2', segment: 16 },
      ]),
    ).toEqual([{ segment: 16, count: 2 }]);
  });
});
