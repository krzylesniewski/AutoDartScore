import type { MatchSnapshot, SniperFieldResult, SniperSession } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { finisherPractice, finisherSession, sniperPractice, sniperSession } from '../test/snapshots';
import {
  canMoveItem,
  finisherTargetGame,
  reorderAvailable,
  sniperTargetGame,
  targetBestTries,
  targetFastest,
  targetGameControls,
  targetHardest,
  targetNextUp,
  targetQueue,
  targetStates,
  targetTotals,
  targetTotalTries,
  type TargetGameSession,
} from './target-game';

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

function sessionOf(state: MatchSnapshot): TargetGameSession {
  if (state.sniper) {
    return sniperTargetGame(state.sniper);
  }
  if (state.finisher) {
    return finisherTargetGame(state.finisher);
  }
  throw new Error('no target game session');
}

const playing = sniperPractice(threePlayers(), { currentPlayerId: 'p3' });

describe('targetStates', () => {
  it('marks done, current and next fields', () => {
    expect(targetStates(sniperTargetGame(threePlayers()))).toEqual(['done', 'current', 'next']);
  });

  it('marks every field done after the end', () => {
    const ended = threePlayers({ targetIndex: 2, ranking: [{ playerId: 'p1', place: 1, targetsHit: 3, darts: 16 }] });
    expect(targetStates(sniperTargetGame(ended))).toEqual(['done', 'done', 'done']);
  });
});

describe('targetQueue', () => {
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
    expect(targetQueue(state, sessionOf(state))).toEqual([
      { playerId: 'p1', status: 'closed', tries: 3 },
      { playerId: 'p2', status: 'throwing', tries: 7 },
      { playerId: 'p3', status: 'waiting', tries: null },
    ]);
  });

  it('shows a skipped field with the misses before the skip', () => {
    expect(targetQueue(playing, sessionOf(playing))[1]).toEqual({ playerId: 'p2', status: 'skipped', tries: 5 });
  });
});

describe('targetNextUp', () => {
  it('gives the next player in the field', () => {
    const state = sniperPractice(threePlayers(), { currentPlayerId: 'p2' });
    expect(targetNextUp(state, sessionOf(state))).toEqual({ kind: 'player', playerId: 'p3' });
  });

  it('gives the next field after the last player', () => {
    expect(targetNextUp(playing, sessionOf(playing))).toEqual({ kind: 'target', target: 'D11' });
  });

  it('gives null for the last player in the last field and after the end', () => {
    const last = sniperPractice(threePlayers({ targetIndex: 2 }), { currentPlayerId: 'p3' });
    expect(targetNextUp(last, sessionOf(last))).toBeNull();
    const over = sniperPractice(threePlayers(), { currentPlayerId: null });
    expect(targetNextUp(over, sessionOf(over))).toBeNull();
  });
});

describe('targetTotals', () => {
  it('lists finished fields, the field in progress and the sum', () => {
    expect(targetTotals(playing, sessionOf(playing))).toEqual([
      {
        playerId: 'p1',
        parts: [
          { label: 'D20', closed: true, tries: 12, inProgress: false },
          { label: 'D6', closed: true, tries: 3, inProgress: false },
        ],
        sum: 15,
      },
      {
        playerId: 'p2',
        parts: [
          { label: 'D20', closed: true, tries: 4, inProgress: false },
          { label: 'D6', closed: false, tries: 5, inProgress: false },
        ],
        sum: 9,
      },
      {
        playerId: 'p3',
        parts: [
          { label: 'D20', closed: false, tries: 9, inProgress: false },
          { label: 'D6', closed: null, tries: 7, inProgress: true },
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
    expect(targetBestTries(sniperTargetGame(ended))).toEqual([2, 1]);
  });

  it('gives null for a field nobody hit', () => {
    const missed = sniperSession({
      players: [
        { playerId: 'p1', results: [skipped(3), hit(2)] },
        { playerId: 'p2', results: [skipped(1), hit(5)] },
      ],
    });
    expect(targetBestTries(sniperTargetGame(missed))).toEqual([null, 2]);
  });

  it('gives the fastest hit, the earlier field first, then the earlier player', () => {
    expect(targetFastest(sniperTargetGame(ended))).toEqual({ playerId: 'p2', targetIndex: 1, tries: 1 });
    const tied = sniperSession({
      players: [
        { playerId: 'p1', results: [hit(2), hit(1)] },
        { playerId: 'p2', results: [hit(1), hit(1)] },
      ],
    });
    expect(targetFastest(sniperTargetGame(tied))).toEqual({ playerId: 'p2', targetIndex: 0, tries: 1 });
  });

  it('gives no fastest hit when nothing was hit', () => {
    const none = sniperSession({
      players: [
        { playerId: 'p1', results: [skipped(3), skipped(0)] },
        { playerId: 'p2', results: [skipped(1), skipped(2)] },
      ],
    });
    expect(targetFastest(sniperTargetGame(none))).toBeNull();
  });

  it('gives the hardest field with skips counted', () => {
    expect(targetHardest(sniperTargetGame(ended))).toEqual({ targetIndex: 1, average: 20 / 3 });
  });

  it('gives the earlier field on a tie for the hardest', () => {
    const tied = sniperSession({
      players: [
        { playerId: 'p1', results: [hit(2), hit(4)] },
        { playerId: 'p2', results: [hit(4), hit(2)] },
      ],
    });
    expect(targetHardest(sniperTargetGame(tied))).toEqual({ targetIndex: 0, average: 3 });
  });

  it('counts all darts of all players', () => {
    expect(targetTotalTries(sniperTargetGame(ended))).toBe(27);
    expect(targetTotalTries(sniperTargetGame(threePlayers()))).toBe(12 + 3 + 4 + 5 + 9 + 7);
  });
});

describe('targetGameControls', () => {
  const fresh = sniperPractice();

  function controls(state: MatchSnapshot, connected: boolean) {
    return targetGameControls(state, sessionOf(state), connected);
  }

  it('allows results and skip in a connected game in progress', () => {
    expect(controls(fresh, true)).toEqual({ results: true, skip: true, undo: false });
  });

  it('blocks results and skip without a connection', () => {
    expect(controls(fresh, false)).toEqual({ results: false, skip: false, undo: false });
  });

  it('allows undo after a miss, a finished field or a pending camera hit', () => {
    expect(controls(sniperPractice(sniperSession({ currentDarts: 1 })), true).undo).toBe(true);
    expect(controls(playing, true).undo).toBe(true);
    expect(controls({ ...fresh, awaitingReview: true }, true).undo).toBe(true);
  });

  it('allows undo once the log has an entry, also with no darts', () => {
    expect(controls({ ...fresh, eventSeq: 0 }, true).undo).toBe(false);
    expect(controls({ ...fresh, eventSeq: 1 }, true).undo).toBe(true);
    expect(controls({ ...fresh, eventSeq: 1, status: 'abandoned' }, true).undo).toBe(false);
  });

  it('keeps only undo after the end', () => {
    const ended = sniperPractice(threePlayers({ ranking: [{ playerId: 'p1', place: 1, targetsHit: 2, darts: 15 }] }));
    expect(controls(ended, true)).toEqual({ results: false, skip: false, undo: true });
  });

  it('blocks everything in an abandoned game', () => {
    expect(controls({ ...playing, status: 'abandoned' }, true)).toEqual({ results: false, skip: false, undo: false });
  });
});

describe('canMoveItem', () => {
  const movable = [false, true, true, true];

  it('moves only between two movable neighbours', () => {
    expect(canMoveItem(movable, 1, 1)).toBe(true);
    expect(canMoveItem(movable, 2, -1)).toBe(true);
    expect(canMoveItem(movable, 3, -1)).toBe(true);
  });

  it('keeps the outer arrows of the movable run inactive', () => {
    expect(canMoveItem(movable, 1, -1)).toBe(false);
    expect(canMoveItem(movable, 3, 1)).toBe(false);
  });

  it('never moves a locked item', () => {
    expect(canMoveItem(movable, 0, 1)).toBe(false);
    expect(canMoveItem([], 0, 1)).toBe(false);
  });
});

describe('reorderAvailable', () => {
  it('is true when two players or two fields can swap', () => {
    expect(reorderAvailable(sniperTargetGame(sniperSession({ movablePlayers: [true, true] })))).toBe(true);
    expect(reorderAvailable(sniperTargetGame(sniperSession({ movableTargets: [true, true] })))).toBe(true);
  });

  it('is false when every movable run has a single item', () => {
    expect(reorderAvailable(sniperTargetGame(sniperSession()))).toBe(false);
    expect(reorderAvailable(sniperTargetGame(sniperSession({ movablePlayers: [false, true], movableTargets: [false, true] })))).toBe(false);
  });
});

describe('finisherTargetGame', () => {
  // Anna zamknęła 121 za drugim razem, Bartek pominął je po czterech podejściach, a 40 zaczęła Anna.
  const session = finisherSession({
    targets: [121, 40, 87],
    targetIndex: 1,
    currentAttempts: 2,
    players: [
      { playerId: 'p1', results: [{ closed: true, attempts: 2 }] },
      { playerId: 'p2', results: [{ closed: false, attempts: 4 }] },
    ],
    movablePlayers: [false, true],
    movableTargets: [false, false, true],
  });
  const state = finisherPractice(session);
  const game = finisherTargetGame(session);

  it('maps the checkouts, the attempts and the movable flags', () => {
    expect(game).toEqual({
      targets: ['121', '40', '87'],
      targetIndex: 1,
      currentTries: 2,
      players: [
        { playerId: 'p1', results: [{ closed: true, tries: 2 }] },
        { playerId: 'p2', results: [{ closed: false, tries: 4 }] },
      ],
      ranking: [],
      movablePlayers: [false, true],
      movableTargets: [false, false, true],
    });
  });

  it('maps the ranking', () => {
    const ended = finisherSession({ ranking: [{ playerId: 'p2', place: 1, targetsClosed: 2, attempts: 5 }] });
    expect(finisherTargetGame(ended).ranking).toEqual([{ playerId: 'p2', place: 1, closed: 2, tries: 5 }]);
  });

  it('gives the states, the queue and the next player', () => {
    expect(targetStates(game)).toEqual(['done', 'current', 'next']);
    expect(targetQueue(state, game)).toEqual([
      { playerId: 'p1', status: 'throwing', tries: 2 },
      { playerId: 'p2', status: 'waiting', tries: null },
    ]);
    expect(targetNextUp(state, game)).toEqual({ kind: 'player', playerId: 'p2' });
  });

  it('gives the next checkout after the last player', () => {
    const last = finisherPractice(session, { currentPlayerId: 'p2' });
    expect(targetNextUp(last, game)).toEqual({ kind: 'target', target: '87' });
  });

  it('lists the totals with the skipped checkout and the one in progress', () => {
    expect(targetTotals(state, game)).toEqual([
      {
        playerId: 'p1',
        parts: [
          { label: '121', closed: true, tries: 2, inProgress: false },
          { label: '40', closed: null, tries: 2, inProgress: true },
        ],
        sum: 4,
      },
      { playerId: 'p2', parts: [{ label: '121', closed: false, tries: 4, inProgress: false }], sum: 4 },
    ]);
  });

  it('gives the best, the fastest, the hardest and all attempts', () => {
    expect(targetBestTries(game)).toEqual([2, null, null]);
    expect(targetFastest(game)).toEqual({ playerId: 'p1', targetIndex: 0, tries: 2 });
    expect(targetHardest(game)).toEqual({ targetIndex: 0, average: 3 });
    expect(targetTotalTries(game)).toBe(8);
  });

  it('allows undo after a failed attempt and no reorder of single items', () => {
    expect(targetGameControls(state, game, true)).toEqual({ results: true, skip: true, undo: true });
    expect(reorderAvailable(game)).toBe(false);
  });
});
