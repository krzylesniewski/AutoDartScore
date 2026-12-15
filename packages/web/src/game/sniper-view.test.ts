import type { SniperFieldResult, SniperSession } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { sniperPractice, sniperSession } from '../test/snapshots';
import {
  sniperBestDarts,
  sniperCanMove,
  sniperControls,
  sniperFastest,
  sniperFieldStates,
  sniperHardest,
  sniperNextUp,
  sniperQueue,
  sniperReorderAvailable,
  sniperTotalDarts,
  sniperTotals,
} from './sniper-view';

const D20 = { segment: 20, multiplier: 2 } as const;
const D6 = { segment: 6, multiplier: 2 } as const;
const D11 = { segment: 11, multiplier: 2 } as const;
const BULL = { segment: 25, multiplier: 2 } as const;

function hit(darts: number): SniperFieldResult {
  return { hit: true, darts };
}

function skipped(darts: number): SniperFieldResult {
  return { hit: false, darts };
}

// Trzy pola, trzech graczy. W polu D6 Anna trafiła, Bartek pominął, Celina rzuca.
function threePlayers(overrides: Partial<SniperSession> = {}): SniperSession {
  return sniperSession({
    targets: [D20, D6, D11],
    targetIndex: 1,
    currentDarts: 7,
    players: [
      { playerId: 'p1', results: [hit(12), hit(3)] },
      { playerId: 'p2', results: [hit(4), skipped(5)] },
      { playerId: 'p3', results: [skipped(9)] },
    ],
    ...overrides,
  });
}

const playing = sniperPractice(threePlayers(), { currentPlayerId: 'p3' });

describe('sniperFieldStates', () => {
  it('marks done, current and next fields', () => {
    expect(sniperFieldStates(threePlayers())).toEqual(['done', 'current', 'next']);
  });

  it('marks every field done after the end', () => {
    const ended = threePlayers({ targetIndex: 2, ranking: [{ playerId: 'p1', place: 1, targetsHit: 3, darts: 16 }] });
    expect(sniperFieldStates(ended)).toEqual(['done', 'done', 'done']);
  });
});

describe('sniperQueue', () => {
  it('gives the result of finished players, the thrower and the waiting ones', () => {
    const state = sniperPractice(
      threePlayers({
        players: [
          { playerId: 'p1', results: [hit(12), hit(3)] },
          { playerId: 'p2', results: [hit(4)] },
          { playerId: 'p3', results: [skipped(9)] },
        ],
      }),
      { currentPlayerId: 'p2' },
    );
    expect(sniperQueue(state)).toEqual([
      { playerId: 'p1', status: 'hit', darts: 3 },
      { playerId: 'p2', status: 'throwing', darts: 7 },
      { playerId: 'p3', status: 'waiting', darts: null },
    ]);
  });

  it('shows a skipped field with the misses before the skip', () => {
    expect(sniperQueue(playing)[1]).toEqual({ playerId: 'p2', status: 'skipped', darts: 5 });
  });
});

describe('sniperNextUp', () => {
  it('gives the next player in the field', () => {
    const state = sniperPractice(threePlayers(), { currentPlayerId: 'p2' });
    expect(sniperNextUp(state)).toEqual({ kind: 'player', playerId: 'p3' });
  });

  it('gives the next field after the last player', () => {
    expect(sniperNextUp(playing)).toEqual({ kind: 'field', target: D11 });
  });

  it('gives null for the last player in the last field and after the end', () => {
    expect(sniperNextUp(sniperPractice(threePlayers({ targetIndex: 2 }), { currentPlayerId: 'p3' }))).toBeNull();
    expect(sniperNextUp(sniperPractice(threePlayers(), { currentPlayerId: null }))).toBeNull();
  });
});

describe('sniperTotals', () => {
  it('lists finished fields, the field in progress and the sum', () => {
    expect(sniperTotals(playing)).toEqual([
      {
        playerId: 'p1',
        parts: [
          { label: 'D20', hit: true, darts: 12, inProgress: false },
          { label: 'D6', hit: true, darts: 3, inProgress: false },
        ],
        sum: 15,
      },
      {
        playerId: 'p2',
        parts: [
          { label: 'D20', hit: true, darts: 4, inProgress: false },
          { label: 'D6', hit: false, darts: 5, inProgress: false },
        ],
        sum: 9,
      },
      {
        playerId: 'p3',
        parts: [
          { label: 'D20', hit: false, darts: 9, inProgress: false },
          { label: 'D6', hit: null, darts: 7, inProgress: true },
        ],
        sum: 16,
      },
    ]);
  });
});

describe('end of game values', () => {
  const ended = sniperSession({
    targets: [D20, BULL],
    targetIndex: 1,
    players: [
      { playerId: 'p1', results: [hit(3), skipped(4)] },
      { playerId: 'p2', results: [hit(2), hit(1)] },
      { playerId: 'p3', results: [hit(2), hit(15)] },
    ],
  });

  it('gives the lowest hit per field, also when two players share it', () => {
    expect(sniperBestDarts(ended)).toEqual([2, 1]);
  });

  it('gives null for a field nobody hit', () => {
    const missed = sniperSession({
      players: [
        { playerId: 'p1', results: [skipped(3), hit(2)] },
        { playerId: 'p2', results: [skipped(1), hit(5)] },
      ],
    });
    expect(sniperBestDarts(missed)).toEqual([null, 2]);
  });

  it('gives the fastest hit, the earlier field first, then the earlier player', () => {
    expect(sniperFastest(ended)).toEqual({ playerId: 'p2', targetIndex: 1, darts: 1 });
    const tied = sniperSession({
      players: [
        { playerId: 'p1', results: [hit(2), hit(1)] },
        { playerId: 'p2', results: [hit(1), hit(1)] },
      ],
    });
    expect(sniperFastest(tied)).toEqual({ playerId: 'p2', targetIndex: 0, darts: 1 });
  });

  it('gives no fastest hit when nothing was hit', () => {
    const none = sniperSession({
      players: [
        { playerId: 'p1', results: [skipped(3), skipped(0)] },
        { playerId: 'p2', results: [skipped(1), skipped(2)] },
      ],
    });
    expect(sniperFastest(none)).toBeNull();
  });

  it('gives the hardest field with skips counted', () => {
    expect(sniperHardest(ended)).toEqual({ targetIndex: 1, average: 20 / 3 });
  });

  it('gives the earlier field on a tie for the hardest', () => {
    const tied = sniperSession({
      players: [
        { playerId: 'p1', results: [hit(2), hit(4)] },
        { playerId: 'p2', results: [hit(4), hit(2)] },
      ],
    });
    expect(sniperHardest(tied)).toEqual({ targetIndex: 0, average: 3 });
  });

  it('counts all darts of all players', () => {
    expect(sniperTotalDarts(ended)).toBe(27);
    expect(sniperTotalDarts(threePlayers())).toBe(12 + 3 + 4 + 5 + 9 + 7);
  });
});

describe('sniperControls', () => {
  const fresh = sniperPractice();

  it('allows results and skip in a connected game in progress', () => {
    expect(sniperControls(fresh, true)).toEqual({ results: true, skip: true, undo: false });
  });

  it('blocks results and skip without a connection', () => {
    expect(sniperControls(fresh, false)).toEqual({ results: false, skip: false, undo: false });
  });

  it('allows undo after a miss, a finished field or a pending camera hit', () => {
    expect(sniperControls(sniperPractice(sniperSession({ currentDarts: 1 })), true).undo).toBe(true);
    expect(sniperControls(playing, true).undo).toBe(true);
    expect(sniperControls({ ...fresh, awaitingReview: true }, true).undo).toBe(true);
  });

  it('allows undo once the log has an entry, also with no darts', () => {
    expect(sniperControls({ ...fresh, eventSeq: 0 }, true).undo).toBe(false);
    expect(sniperControls({ ...fresh, eventSeq: 1 }, true).undo).toBe(true);
    expect(sniperControls({ ...fresh, eventSeq: 1, status: 'abandoned' }, true).undo).toBe(false);
  });

  it('keeps only undo after the end', () => {
    const ended = sniperPractice(threePlayers({ ranking: [{ playerId: 'p1', place: 1, targetsHit: 2, darts: 15 }] }));
    expect(sniperControls(ended, true)).toEqual({ results: false, skip: false, undo: true });
  });

  it('blocks everything in an abandoned game', () => {
    expect(sniperControls({ ...playing, status: 'abandoned' }, true)).toEqual({ results: false, skip: false, undo: false });
  });
});

describe('sniperCanMove', () => {
  const movable = [false, true, true, true];

  it('moves only between two movable neighbours', () => {
    expect(sniperCanMove(movable, 1, 1)).toBe(true);
    expect(sniperCanMove(movable, 2, -1)).toBe(true);
    expect(sniperCanMove(movable, 3, -1)).toBe(true);
  });

  it('keeps the outer arrows of the movable run inactive', () => {
    expect(sniperCanMove(movable, 1, -1)).toBe(false);
    expect(sniperCanMove(movable, 3, 1)).toBe(false);
  });

  it('never moves a locked item', () => {
    expect(sniperCanMove(movable, 0, 1)).toBe(false);
    expect(sniperCanMove([], 0, 1)).toBe(false);
  });
});

describe('sniperReorderAvailable', () => {
  it('is true when two players or two fields can swap', () => {
    expect(sniperReorderAvailable(sniperSession({ movablePlayers: [true, true] }))).toBe(true);
    expect(sniperReorderAvailable(sniperSession({ movableTargets: [true, true] }))).toBe(true);
  });

  it('is false when every movable run has a single item', () => {
    expect(sniperReorderAvailable(sniperSession())).toBe(false);
    expect(sniperReorderAvailable(sniperSession({ movablePlayers: [false, true], movableTargets: [false, true] }))).toBe(false);
  });
});
