import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError, SpectatorList, SpectatorMatch } from '@autoscore/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { PUBLIC_REQUESTS_PER_MINUTE } from '../public/rate-limiter.js';
import { SPECTATOR_FINISHED_MS, SPECTATOR_IDLE_MS, SPECTATOR_LIST_TTL_MS } from '../spectator-service.js';
import {
  LEG_301,
  MISS,
  S,
  T,
  createGame,
  createPlayers,
  createTournament,
  patchPlayer,
  setup,
  startFixture,
  throwDarts,
  type TestApp,
} from '../test-helpers.js';

const auth = { password: 'tajne hasło', tokenSecret: 's'.repeat(32) };
const clock = { now: 0 };

let t: TestApp | null = null;
let dir: string | null = null;
afterEach(async () => {
  await t?.close();
  t = null;
  if (dir !== null) {
    await rm(dir, { recursive: true, force: true });
    dir = null;
  }
});

// Store zapisuje czasy wpisów z zegara ściennego, więc zegar aplikacji startuje od teraz i potem go przesuwamy.
async function start(options: Parameters<typeof setup>[0] = {}): Promise<TestApp> {
  clock.now = Date.now();
  t = await setup({ now: () => clock.now, ...options });
  return t;
}

type App = TestApp['app'];

function later(ms: number): void {
  clock.now += ms;
}

async function list(app: App) {
  const response = await app.inject({ method: 'GET', url: '/public/live' });
  expect(response.statusCode).toBe(200);
  return SpectatorList.parse(response.json()).matches;
}

function detail(app: App, matchId: string, remoteAddress?: string) {
  return app.inject({ method: 'GET', url: `/public/live/${matchId}`, ...(remoteAddress === undefined ? {} : { remoteAddress }) });
}

function expectHidden(response: Awaited<ReturnType<typeof detail>>): void {
  expect(response.statusCode).toBe(404);
  expect(ApiError.parse(response.json())).toEqual({ error: 'not_found', message: 'Not found' });
}

describe('GET /public/live', () => {
  it('lists 1v1 matches and casual play in progress, newest activity first, without practice or finished games', async () => {
    const { app } = await start();
    const [anna, bartek, celina] = (await createPlayers(app, 3)) as [string, string, string];
    const match = await createGame(app, { type: 'match', playerIds: [anna, bartek], startingScore: 301, legsToWin: 2 });
    await throwDarts(app, match.id, [T(20), T(20), S(5)]);
    const finished = await createGame(app, { type: 'match', playerIds: [anna, celina], startingScore: 301 });
    await throwDarts(app, finished.id, LEG_301);
    await createGame(app, { type: 'practice', practiceMode: 'solo_501', playerIds: [anna] });
    await createGame(app, { type: 'practice', practiceMode: 'free_run', playerIds: [bartek] });
    const casual = await createGame(app, { type: 'casual', playerIds: [anna, bartek, celina], startingScore: 501 });

    const matches = await list(app);
    expect(matches.map((item) => item.id)).toEqual([casual.id, match.id]);
    expect(matches[0]).toMatchObject({ type: 'casual', startingScore: 501, legsToWin: null, startedAt: null, placements: [] });
    expect(matches[1]).toMatchObject({
      type: 'match',
      startingScore: 301,
      legsToWin: 2,
      currentPlayerId: bartek,
      legIndex: 0,
      tournamentLabel: null,
      players: [
        { id: anna, name: 'Anna', remaining: 176, legsWon: 0 },
        { id: bartek, name: 'Bartek', remaining: 301, legsWon: 0 },
      ],
    });
    expect(matches[1]?.startedAt).not.toBeNull();
  });

  it('hides an abandoned game, and from the list a game idle for more than an hour', async () => {
    const { app } = await start();
    const [anna, bartek] = (await createPlayers(app, 2)) as [string, string];
    const idle = await createGame(app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    await throwDarts(app, idle.id, [T(20)]);
    const abandoned = await createGame(app, { type: 'casual', playerIds: [anna, bartek], startingScore: 301 });
    const response = await app.inject({ method: 'POST', url: `/matches/${abandoned.id}/abandon`, payload: { playerId: anna } });
    expect(response.statusCode).toBe(200);
    expect((await list(app)).map((item) => item.id)).toEqual([idle.id]);
    expectHidden(await detail(app, abandoned.id));

    later(SPECTATOR_IDLE_MS + 60_000);
    expect(await list(app)).toEqual([]);
    // Kto ma już link do meczu, dalej go widzi, bo gra może wrócić po dłuższej przerwie.
    expect((await detail(app, idle.id)).statusCode).toBe(200);
  });

  it('keeps the list for a moment, so polling phones share one answer', async () => {
    const { app } = await start();
    const [anna, bartek] = (await createPlayers(app, 2)) as [string, string];
    expect(await list(app)).toEqual([]);
    await createGame(app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    expect(await list(app)).toEqual([]);
    later(SPECTATOR_LIST_TTL_MS);
    expect(await list(app)).toHaveLength(1);
  });

  it('shows the tournament label and only emoji avatars', async () => {
    const { app } = await start();
    const players = await createPlayers(app, 3);
    await patchPlayer(app, players[0]!, { avatar: 'https://example.com/photo.jpg' });
    await patchPlayer(app, players[1]!, { avatar: '🎯' });
    await patchPlayer(app, players[2]!, { avatar: 'https://example.com/photo.jpg' });
    const league = await createTournament(app, { name: 'Liga', format: 'league', playerIds: players });
    const started = await startFixture(app, league.id, 'g-1');
    expect(started.statusCode).toBe(201);
    const matchId = started.json<{ matchId: string }>().matchId;

    const [item] = await list(app);
    expect(item?.id).toBe(matchId);
    expect(item?.tournamentLabel).toMatch(/\S/);
    expect(item?.players.map((player) => player.avatar).every((avatar) => avatar === null || avatar === '🎯')).toBe(true);
    const body = SpectatorMatch.parse((await detail(app, matchId)).json());
    expect(body.tournamentLabel).toBe(item?.tournamentLabel);
    expect(body.match.players.map((player) => player.avatar)).toEqual(item?.players.map((player) => player.avatar));
    expect(JSON.stringify(body)).not.toContain('photo.jpg');
  });
});

describe('GET /public/live/:matchId', () => {
  it('shows the closed turns of every leg and the open turn of a 1v1 match', async () => {
    const { app } = await start();
    const [anna, bartek] = (await createPlayers(app, 2)) as [string, string];
    const match = await createGame(app, { type: 'match', playerIds: [anna, bartek], startingScore: 301, legsToWin: 2 });
    // Leg 1 wygrywa Anna. W legu 2 zaczyna Bartek, w drugiej turze ma bust po dwóch rzutkach (zostałby 1), potem Anna rzuca dwie rzutki otwartej tury.
    await throwDarts(app, match.id, LEG_301);
    await throwDarts(app, match.id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(20)]);
    await throwDarts(app, match.id, [T(20), S(1)]);

    const response = await detail(app, match.id);
    expect(response.statusCode).toBe(200);
    const body = SpectatorMatch.parse(response.json());
    expect(body).toMatchObject({
      type: 'match',
      legIndex: 1,
      currentDarts: [
        { segment: 20, multiplier: 3 },
        { segment: 1, multiplier: 1 },
      ],
    });
    expect(body.match).toMatchObject({ id: match.id, status: 'in_progress', currentPlayerId: anna });
    expect(body.legs.map((leg) => [leg.legIndex, leg.winnerId, leg.turns.length])).toEqual([
      [0, anna, 3],
      [1, null, 3],
    ]);
    const bust = body.legs[1]?.turns.at(-1);
    expect(bust).toMatchObject({ playerId: bartek, bust: true, points: 0, remainingAfter: 121 });
    expect(body.summary.players.map((player) => player.playerId)).toEqual([anna, bartek]);
  });

  it('shows casual play as one leg from the game state', async () => {
    const { app } = await start();
    const [anna, bartek, celina] = (await createPlayers(app, 3)) as [string, string, string];
    const casual = await createGame(app, { type: 'casual', playerIds: [anna, bartek, celina], startingScore: 301 });
    await throwDarts(app, casual.id, [T(20), T(20), T(20), S(1), S(1), S(1), T(19)]);

    const body = SpectatorMatch.parse((await detail(app, casual.id)).json());
    expect(body).toMatchObject({ type: 'casual', legIndex: 0, currentDarts: [{ segment: 19, multiplier: 3 }], placements: [] });
    expect(body.legs).toHaveLength(1);
    expect(body.legs[0]?.turns.map((turn) => [turn.playerId, turn.points])).toEqual([
      [anna, 180],
      [bartek, 3],
    ]);
    expect(body.summary.type).toBe('casual');
  });

  it('stays open 15 minutes after the last dart, then gives the same 404', async () => {
    const { app } = await start();
    const [anna, bartek] = (await createPlayers(app, 2)) as [string, string];
    const match = await createGame(app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    await throwDarts(app, match.id, LEG_301);

    later(SPECTATOR_FINISHED_MS - 1000);
    const body = SpectatorMatch.parse((await detail(app, match.id)).json());
    expect(body.match).toMatchObject({ status: 'finished', winnerId: anna });
    expect(body.legs[0]?.turns.at(-1)?.darts.at(-1)).toEqual({ segment: 5, multiplier: 2 });
    expect(await list(app)).toEqual([]);

    later(60_000);
    expectHidden(await detail(app, match.id));
  });

  it('gives practice and an unknown id the same 404', async () => {
    const { app } = await start();
    const [anna] = (await createPlayers(app, 1)) as [string];
    const solo = await createGame(app, { type: 'practice', practiceMode: 'solo_501', playerIds: [anna] });
    await throwDarts(app, solo.id, [T(20)]);
    expectHidden(await detail(app, solo.id));
    expectHidden(await detail(app, 'm_nope'));
  });

  it('limits requests per client', async () => {
    const { app } = await start();
    for (let i = 0; i < PUBLIC_REQUESTS_PER_MINUTE; i++) {
      expect((await detail(app, 'm_nope', '10.0.0.1')).statusCode).toBe(404);
    }
    const limited = await detail(app, 'm_nope', '10.0.0.1');
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect((await app.inject({ method: 'GET', url: '/public/live', remoteAddress: '10.0.0.1' })).statusCode).toBe(429);
    expect((await detail(app, 'm_nope', '10.0.0.2')).statusCode).toBe(404);
  });
});

describe('spectator mode with auth on', () => {
  it('reads the list and a match without a token, but writes still need one', async () => {
    dir = await mkdtemp(join(tmpdir(), 'autoscore-'));
    const path = join(dir, 'games.sqlite');
    const seed = await start({ path });
    const [anna, bartek] = (await createPlayers(seed.app, 2)) as [string, string];
    const match = await createGame(seed.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    await seed.close();
    t = null;
    const { app } = await start({ path, auth });

    expect((await list(app)).map((item) => item.id)).toEqual([match.id]);
    expect((await detail(app, match.id)).statusCode).toBe(200);
    const writes = await Promise.all([
      app.inject({ method: 'POST', url: '/public/live', payload: {} }),
      app.inject({ method: 'POST', url: `/public/live/${match.id}`, payload: {} }),
      app.inject({ method: 'GET', url: `/matches/${match.id}` }),
    ]);
    expect(writes.map((response) => response.statusCode)).toEqual([401, 401, 401]);
  });

  it('redirects /spectator to the spectator screen of the front without a token', async () => {
    dir = await mkdtemp(join(tmpdir(), 'autoscore-web-'));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'index.html'), '<!doctype html>');
    await writeFile(join(dir, 'spectator'), 'plik spectator');
    const { app } = await start({ webDir: dir, auth });
    const response = await app.inject({ method: 'GET', url: '/spectator' });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('/#/spectator');
  });
});
