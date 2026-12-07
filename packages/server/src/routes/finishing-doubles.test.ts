import { ApiError, FinishingDoubles } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { D, LEG_301, S, T, createGame, createPlayer, createPlayers, setup, throwDarts, undo, type TestApp } from '../test-helpers.js';

let t: TestApp;
let anna: string;
let bartek: string;
beforeEach(async () => {
  t = await setup();
  [anna, bartek] = (await createPlayers(t.app, 2)) as [string, string];
});
afterEach(async () => {
  await t.close();
});

async function finishingDoubles(query = ''): Promise<FinishingDoubles> {
  const response = await t.app.inject({ method: 'GET', url: `/stats/finishing-doubles${query}` });
  expect(response.statusCode).toBe(200);
  return FinishingDoubles.parse(response.json());
}

function newMatch(playerIds: string[] = [anna, bartek]) {
  return createGame(t.app, { type: 'match', playerIds, startingScore: 301, bestOf: 1 });
}

// Bartek zaczyna i zamyka 121 na Bull, Anna rzuca trzy jedynki.
const BULL_121 = [T(20), T(20), T(20), S(1), S(1), S(1), T(20), S(11), D(25)];
// Solo 501: 8 × T20 i S19 zostawiają 2, D1 zamyka.
const SOLO_D1 = [T(20), T(20), T(20), T(20), T(20), T(20), T(20), T(20), S(19), D(1)];

describe('GET /stats/finishing-doubles', () => {
  it('counts the finishing doubles of all players, most frequent first', async () => {
    await throwDarts(t.app, (await newMatch()).id, LEG_301);
    await throwDarts(t.app, (await newMatch()).id, LEG_301);
    await throwDarts(t.app, (await newMatch([bartek, anna])).id, BULL_121);
    const solo = await createGame(t.app, { type: 'practice', practiceMode: 'solo_501', playerIds: [anna] });
    await throwDarts(t.app, solo.id, SOLO_D1);

    expect(await finishingDoubles()).toEqual({
      filter: 'all',
      period: 'all',
      playerId: null,
      finishes: 4,
      doubles: [
        { segment: 5, count: 2 },
        { segment: 25, count: 1 },
        { segment: 1, count: 1 },
      ],
    });
  });

  it('narrows to one player and to the game type', async () => {
    await throwDarts(t.app, (await newMatch()).id, LEG_301);
    await throwDarts(t.app, (await newMatch([bartek, anna])).id, BULL_121);
    const solo = await createGame(t.app, { type: 'practice', practiceMode: 'solo_501', playerIds: [anna] });
    await throwDarts(t.app, solo.id, SOLO_D1);

    expect((await finishingDoubles(`?playerId=${anna}`)).doubles).toEqual([
      { segment: 5, count: 1 },
      { segment: 1, count: 1 },
    ]);
    expect(await finishingDoubles(`?type=match&playerId=${anna}`)).toMatchObject({
      filter: 'match',
      playerId: anna,
      finishes: 1,
      doubles: [{ segment: 5, count: 1 }],
    });
    expect((await finishingDoubles('?type=practice')).doubles).toEqual([{ segment: 1, count: 1 }]);
    expect((await finishingDoubles(`?playerId=${bartek}`)).doubles).toEqual([{ segment: 25, count: 1 }]);
  });

  it('leaves guests and Free run out', async () => {
    const guest = await createPlayer(t.app, 'Gość', { guest: true });
    await throwDarts(t.app, (await newMatch([guest.id, anna])).id, LEG_301);
    const freeRun = await createGame(t.app, { type: 'practice', practiceMode: 'free_run', playerIds: [anna] });
    await throwDarts(t.app, freeRun.id, [D(20), D(20), D(20)]);

    expect(await finishingDoubles()).toMatchObject({ finishes: 0, doubles: [] });
  });

  it('drops an undone finish', async () => {
    const { id } = await newMatch();
    await throwDarts(t.app, id, LEG_301.slice(0, -1));
    await throwDarts(t.app, id, [D(5)]);
    expect((await finishingDoubles()).doubles).toEqual([{ segment: 5, count: 1 }]);

    expect((await undo(t.app, id)).statusCode).toBe(200);
    expect(await finishingDoubles()).toMatchObject({ finishes: 0, doubles: [] });
  });

  it('answers 404 for an unknown player and 400 for a bad filter', async () => {
    const missing = await t.app.inject({ method: 'GET', url: '/stats/finishing-doubles?playerId=nobody' });
    expect(missing.statusCode).toBe(404);
    expect(ApiError.parse(missing.json()).error).toBe('not_found');

    const bad = await t.app.inject({ method: 'GET', url: '/stats/finishing-doubles?type=cricket' });
    expect(bad.statusCode).toBe(400);
  });
});
