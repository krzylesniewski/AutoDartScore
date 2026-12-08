import { describe, expect, it } from 'vitest';
import { legTurn } from '../test/snapshots';
import { highestTurn, spectatorRounds } from './spectator-rounds';

const T20 = { segment: 20, multiplier: 3 } as const;
const S1 = { segment: 1, multiplier: 1 } as const;
const D16 = { segment: 16, multiplier: 2 } as const;

describe('spectatorRounds', () => {
  it('puts the n-th turn of every player in round n, newest round first', () => {
    const turns = [
      legTurn('p1', { turnIndex: 0, darts: [T20, T20, T20], points: 180, remainingAfter: 121 }),
      legTurn('p2', { turnIndex: 1, darts: [S1, S1, S1], points: 3, remainingAfter: 298 }),
      legTurn('p1', { turnIndex: 2, darts: [T20, T20], points: 0, remainingAfter: 121, bust: true }),
    ];
    const rounds = spectatorRounds(turns, ['p1', 'p2'], null);
    expect(rounds.map((round) => round.round)).toEqual([2, 1]);
    expect(rounds[0]?.cells).toEqual([
      { darts: [T20, T20], points: 0, remainingAfter: 121, bust: true, checkout: false, open: false },
      null,
    ]);
    expect(rounds[1]?.cells[1]).toMatchObject({ points: 3, remainingAfter: 298 });
  });

  it('marks the checkout and adds the open turn with its running sum', () => {
    const turns = [
      legTurn('p1', { turnIndex: 0, darts: [T20, T20, T20], points: 180, remainingAfter: 121 }),
      legTurn('p2', { turnIndex: 1, darts: [T20, S1, D16], points: 93, remainingAfter: 0 }),
    ];
    const rounds = spectatorRounds(turns, ['p1', 'p2'], { playerId: 'p1', darts: [T20, S1] });
    expect(rounds[1]?.cells[1]?.checkout).toBe(true);
    expect(rounds[0]?.cells[0]).toEqual({ darts: [T20, S1], points: 61, remainingAfter: null, bust: false, checkout: false, open: true });
  });

  it('skips an empty open turn and turns of an unknown player', () => {
    const rounds = spectatorRounds([legTurn('p9')], ['p1', 'p2'], { playerId: 'p1', darts: [] });
    expect(rounds).toEqual([]);
  });
});

describe('highestTurn', () => {
  it('takes the best closed turn without busts', () => {
    const turns = [
      legTurn('p1', { points: 60 }),
      legTurn('p1', { points: 0, bust: true, remainingAfter: 40 }),
      legTurn('p1', { points: 100 }),
      legTurn('p2', { points: 140 }),
    ];
    expect(highestTurn(turns, 'p1')).toBe(100);
    expect(highestTurn(turns, 'p3')).toBeNull();
  });
});
