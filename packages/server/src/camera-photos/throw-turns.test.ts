import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createReplayCache } from '../replay-cache.js';
import type { ReplayedMatch } from '../replay.js';
import { createStore } from '../store/store.js';
import { createGame, createPlayers, D, LEG_301, MISS, S, setup, T, throwDarts, undo, type Dart, type TestApp } from '../test-helpers.js';
import { throwTurns } from './throw-turns.js';

let t: TestApp;
beforeEach(async () => {
  t = await setup();
});
afterEach(async () => {
  await t.close();
});

const BULL: Dart = [25, 2];

async function replayOf(matchId: string): Promise<ReplayedMatch> {
  const store = createStore(t.db);
  const match = await store.findMatch(matchId);
  if (match === null) {
    throw new Error(`No match ${matchId}`);
  }
  return createReplayCache({ store, log: { warn: () => undefined }, maxEntries: 0 }).one(match);
}

// Tury jako listy rzutek [segment, mnożnik] z flagą zamknięcia.
async function turnsOf(matchId: string) {
  const { turns, openTurn } = throwTurns(await replayOf(matchId));
  return {
    turns: turns.map(({ turn, throws, closed }) => ({
      turn,
      closed,
      darts: throws.map(({ segment, multiplier }) => [segment, multiplier]),
    })),
    openTurn,
  };
}

async function game(payload: (players: string[]) => object, players = 2): Promise<string> {
  const ids = await createPlayers(t.app, players);
  return (await createGame(t.app, payload(ids))).id;
}

const match = (bestOf: number) => (players: string[]) => ({ type: 'match', playerIds: players, startingScore: 301, bestOf });

describe('throwTurns', () => {
  it('numbers the turns of a 1v1 match across two legs and leaves the rest open', async () => {
    const id = await game(match(3));
    await throwDarts(t.app, id, [...LEG_301, MISS, MISS, MISS, T(20)]);
    expect(await turnsOf(id)).toEqual({
      turns: [
        { turn: 1, closed: true, darts: [T(20), T(20), T(20)] },
        { turn: 2, closed: true, darts: [MISS, MISS, MISS] },
        { turn: 3, closed: true, darts: [T(20), T(17), D(5)] },
        { turn: 4, closed: true, darts: [MISS, MISS, MISS] },
        { turn: 5, closed: false, darts: [T(20)] },
      ],
      openTurn: 5,
    });
  });

  it('closes a bust turn after the dart that busts', async () => {
    const id = await game(match(1));
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(20), S(5)]);
    expect(await turnsOf(id)).toEqual({
      turns: [
        { turn: 1, closed: true, darts: [T(20), T(20), T(20)] },
        { turn: 2, closed: true, darts: [MISS, MISS, MISS] },
        { turn: 3, closed: true, darts: [T(20), T(20)] },
        { turn: 4, closed: false, darts: [S(5)] },
      ],
      openTurn: 4,
    });
  });

  it('closes a 1-dart checkout turn and has no open turn after the match', async () => {
    const id = await game(match(1));
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), S(11), MISS, MISS, MISS, MISS, BULL]);
    const { turns, openTurn } = await turnsOf(id);
    expect(turns.at(-1)).toEqual({ turn: 5, closed: true, darts: [BULL] });
    expect(turns.every((turn) => turn.closed)).toBe(true);
    expect(openTurn).toBe(6);
  });

  it('keeps numbering in a casual game after a finished player drops out', async () => {
    const id = await game((players) => ({ type: 'casual', playerIds: players, startingScore: 301 }), 3);
    const anna = [T(20), T(20), T(20), MISS, MISS, MISS, MISS, MISS, MISS, T(20), T(17), D(5)];
    await throwDarts(t.app, id, [...anna, MISS, MISS, MISS, S(1), S(1), S(1), S(2)]);
    const { turns, openTurn } = await turnsOf(id);
    expect(turns.map((turn) => [turn.turn, turn.darts.length, turn.closed])).toEqual([
      [1, 3, true],
      [2, 3, true],
      [3, 3, true],
      [4, 3, true],
      [5, 3, true],
      [6, 3, true],
      [7, 1, false],
    ]);
    expect(turns[5]?.darts).toEqual([S(1), S(1), S(1)]);
    expect(openTurn).toBe(7);
  });

  it('uses runs of 3 throws in free run', async () => {
    const id = await game((players) => ({ type: 'practice', practiceMode: 'free_run', playerIds: players }), 1);
    await throwDarts(t.app, id, [S(1), S(2), S(3), S(4), S(5), S(6), S(7)]);
    expect(await turnsOf(id)).toEqual({
      turns: [
        { turn: 1, closed: true, darts: [S(1), S(2), S(3)] },
        { turn: 2, closed: true, darts: [S(4), S(5), S(6)] },
        { turn: 3, closed: false, darts: [S(7)] },
      ],
      openTurn: 3,
    });
  });

  it('has no turns in checkout practice', async () => {
    const id = await game((players) => ({ type: 'practice', practiceMode: 'checkouts', playerIds: players, checkoutRange: '2-50' }), 1);
    expect(await turnsOf(id)).toEqual({ turns: [], openTurn: 1 });
  });

  it('reopens a turn after an undo of its last dart', async () => {
    const id = await game(match(1));
    await throwDarts(t.app, id, [T(20), T(20), T(20), S(1)]);
    expect((await turnsOf(id)).openTurn).toBe(2);
    expect((await undo(t.app, id)).statusCode).toBe(200);
    expect((await undo(t.app, id)).statusCode).toBe(200);
    expect(await turnsOf(id)).toEqual({
      turns: [{ turn: 1, closed: false, darts: [T(20), T(20)] }],
      openTurn: 1,
    });
  });

  it('starts at turn 1 before the first dart', async () => {
    const id = await game(match(1));
    expect(await turnsOf(id)).toEqual({ turns: [], openTurn: 1 });
  });
});
