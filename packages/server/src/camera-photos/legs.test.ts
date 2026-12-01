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
import { currentLegIndex, wonLegs } from './legs.js';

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

// Legi jako [indeks, [numer tury, rzutki]].
async function legsOf(matchId: string) {
  return wonLegs(await replayOf(matchId)).map(({ legIndex, turns }) => [
    legIndex,
    turns.map(({ turn, darts }) => [turn, darts.map(({ segment, multiplier }) => [segment, multiplier])]),
  ]);
}

async function game(payload: (players: string[]) => object, players = 2): Promise<{ id: string; players: string[] }> {
  const ids = await createPlayers(t.app, players);
  return { id: (await createGame(t.app, payload(ids))).id, players: ids };
}

const match = (bestOf: number) => (players: string[]) => ({ type: 'match', playerIds: players, startingScore: 301, bestOf });

const LEG_1_TURNS = [
  [1, [T(20), T(20), T(20)]],
  [2, [MISS, MISS, MISS]],
  [3, [T(20), T(17), D(5)]],
];

describe('wonLegs', () => {
  it('returns a won leg of a 1v1 match but not the leg in progress', async () => {
    const { id } = await game(match(3));
    await throwDarts(t.app, id, [...LEG_301, T(20)]);
    expect(await legsOf(id)).toEqual([[0, LEG_1_TURNS]]);
    expect(currentLegIndex((await replayOf(id)).game)).toBe(1);
  });

  it('numbers the turns across legs and returns every leg once the match is won', async () => {
    const { id } = await game(match(3));
    await throwDarts(t.app, id, [...LEG_301, ...LEG_301, ...LEG_301]);
    const legs = await legsOf(id);
    expect(legs.map(([legIndex]) => legIndex)).toEqual([0, 1, 2]);
    expect(legs[1]).toEqual([
      1,
      [
        [4, [T(20), T(20), T(20)]],
        [5, [MISS, MISS, MISS]],
        [6, [T(20), T(17), D(5)]],
      ],
    ]);
    expect(currentLegIndex((await replayOf(id)).game)).toBe(2);
  });

  it('keeps a bust turn with the darts thrown before the bust', async () => {
    const { id } = await game(match(1));
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(20), MISS, MISS, MISS, T(20), T(17), D(5)]);
    const legs = await legsOf(id);
    expect(legs[0]?.[1]).toEqual([
      [1, [T(20), T(20), T(20)]],
      [2, [MISS, MISS, MISS]],
      [3, [T(20), T(20)]],
      [4, [MISS, MISS, MISS]],
      [5, [T(20), T(17), D(5)]],
    ]);
  });

  it('wins the casual leg only when the whole game is over', async () => {
    const { id } = await game((players) => ({ type: 'casual', playerIds: players, startingScore: 301 }), 3);
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, MISS, MISS, MISS, T(20), T(17), D(5)]);
    expect(await legsOf(id)).toEqual([]);
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(17), D(5)]);
    const legs = await legsOf(id);
    expect(legs.map(([legIndex, turns]) => [legIndex, (turns as unknown[]).length])).toEqual([[0, 7]]);
    expect(currentLegIndex((await replayOf(id)).game)).toBe(0);
  });

  it('wins a Solo 501 leg at the checkout and not when the practice is ended earlier', async () => {
    const solo = (players: string[]) => ({ type: 'practice', practiceMode: 'solo_501', playerIds: players });
    const won = await game(solo, 1);
    await throwDarts(t.app, won.id, [T(20), T(20), T(20), T(20), T(20), T(20)]);
    expect(await legsOf(won.id)).toEqual([]);
    await throwDarts(t.app, won.id, [T(20), T(19), D(12)]);
    expect((await legsOf(won.id)).map(([legIndex, turns]) => [legIndex, (turns as unknown[]).length])).toEqual([[0, 3]]);

    await t.close();
    t = await setup();
    const ended = await game(solo, 1);
    await throwDarts(t.app, ended.id, [S(1), S(1), S(1)]);
    expect((await endPractice(t.app, ended.id)).statusCode).toBe(200);
    expect(await legsOf(ended.id)).toEqual([]);
  });

  it('has no legs in free run', async () => {
    const { id } = await game((players) => ({ type: 'practice', practiceMode: 'free_run', playerIds: players }), 1);
    await throwDarts(t.app, id, [S(1), S(2), S(3), S(4)]);
    expect(await legsOf(id)).toEqual([]);
  });

  it('leaves out the leg in progress of an abandoned match', async () => {
    const { id, players } = await game(match(3));
    await throwDarts(t.app, id, [...LEG_301, T(20), T(20), T(20)]);
    expect((await abandon(t.app, id, { playerId: players[0] })).statusCode).toBe(200);
    expect((await legsOf(id)).map(([legIndex]) => legIndex)).toEqual([0]);
  });

  it('reopens a leg when its checkout dart is undone', async () => {
    const { id } = await game(match(1));
    await throwDarts(t.app, id, LEG_301);
    expect((await legsOf(id)).map(([legIndex]) => legIndex)).toEqual([0]);
    expect((await undo(t.app, id)).statusCode).toBe(200);
    expect(await legsOf(id)).toEqual([]);
  });
});
