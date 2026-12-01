import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createReplayCache } from '../replay-cache.js';
import type { ReplayedMatch } from '../replay.js';
import { createStore } from '../store/store.js';
import {
  abandon,
  createGame,
  createPlayers,
  D,
  endPractice,
  LEG_301,
  MISS,
  S,
  setup,
  T,
  throwDarts,
  undo,
  type TestApp,
} from '../test-helpers.js';
import { finishedMatchTurns } from './match-turns.js';

let t: TestApp;
beforeEach(async () => {
  t = await setup();
});
afterEach(async () => {
  await t.close();
});

async function replayOf(matchId: string): Promise<ReplayedMatch> {
  const store = createStore(t.db);
  const match = await store.findMatch(matchId);
  if (match === null) {
    throw new Error(`No match ${matchId}`);
  }
  return createReplayCache({ store, log: { warn: () => undefined }, maxEntries: 0 }).one(match);
}

// Tury jako [numer, rzutki] albo null dla gry niezakończonej.
async function turnsOf(matchId: string) {
  const turns = finishedMatchTurns(await replayOf(matchId));
  return turns === null ? null : turns.map(({ turn, darts }) => [turn, darts.map(({ segment, multiplier }) => [segment, multiplier])]);
}

async function game(payload: (players: string[]) => object, players = 2): Promise<{ id: string; players: string[] }> {
  const ids = await createPlayers(t.app, players);
  return { id: (await createGame(t.app, payload(ids))).id, players: ids };
}

const match = (bestOf: number) => (players: string[]) => ({ type: 'match', playerIds: players, startingScore: 301, bestOf });

describe('finishedMatchTurns', () => {
  it('has no turns before a 1v1 match is won, also between legs', async () => {
    const { id } = await game(match(3));
    await throwDarts(t.app, id, LEG_301);
    expect(await turnsOf(id)).toBeNull();
  });

  it('numbers the turns of a won 1v1 match across all legs', async () => {
    const { id } = await game(match(3));
    await throwDarts(t.app, id, [...LEG_301, ...LEG_301, ...LEG_301]);
    const turns = await turnsOf(id);
    expect(turns?.map(([turn]) => turn)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(turns?.slice(3, 6)).toEqual([
      [4, [T(20), T(20), T(20)]],
      [5, [MISS, MISS, MISS]],
      [6, [T(20), T(17), D(5)]],
    ]);
  });

  it('keeps a bust turn with the darts thrown before the bust', async () => {
    const { id } = await game(match(1));
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(20), MISS, MISS, MISS, T(20), T(17), D(5)]);
    expect((await turnsOf(id))?.[2]).toEqual([3, [T(20), T(20)]]);
  });

  it('finishes a casual game only when all places are taken', async () => {
    const { id } = await game((players) => ({ type: 'casual', playerIds: players, startingScore: 301 }), 3);
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, MISS, MISS, MISS, T(20), T(17), D(5)]);
    expect(await turnsOf(id)).toBeNull();
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(17), D(5)]);
    expect((await turnsOf(id))?.length).toBe(7);
  });

  it('finishes Solo 501 at the checkout and not when the practice is ended earlier', async () => {
    const solo = (players: string[]) => ({ type: 'practice', practiceMode: 'solo_501', playerIds: players });
    const won = await game(solo, 1);
    await throwDarts(t.app, won.id, [T(20), T(20), T(20), T(20), T(20), T(20), T(20), T(19), D(12)]);
    expect((await turnsOf(won.id))?.length).toBe(3);

    await t.close();
    t = await setup();
    const ended = await game(solo, 1);
    await throwDarts(t.app, ended.id, [S(1), S(1), S(1)]);
    expect((await endPractice(t.app, ended.id)).statusCode).toBe(200);
    expect(await turnsOf(ended.id)).toBeNull();
  });

  it('has no turns in free run', async () => {
    const { id } = await game((players) => ({ type: 'practice', practiceMode: 'free_run', playerIds: players }), 1);
    await throwDarts(t.app, id, [S(1), S(2), S(3), S(4)]);
    expect(await turnsOf(id)).toBeNull();
  });

  it('has no turns for an abandoned match', async () => {
    const { id, players } = await game(match(3));
    await throwDarts(t.app, id, [...LEG_301, T(20), T(20), T(20)]);
    expect((await abandon(t.app, id, { playerId: players[0] })).statusCode).toBe(200);
    expect(await turnsOf(id)).toBeNull();
  });

  it('reopens the match when the winning dart is undone', async () => {
    const { id } = await game(match(1));
    await throwDarts(t.app, id, LEG_301);
    expect((await turnsOf(id))?.length).toBe(3);
    expect((await undo(t.app, id)).statusCode).toBe(200);
    expect(await turnsOf(id)).toBeNull();
  });
});
