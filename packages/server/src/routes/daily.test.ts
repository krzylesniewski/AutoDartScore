import { ApiError, PlayerDailyStats, type PlayerDay } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEG_301, T, backdateMatch, createGame, createPlayers, setup, throwDarts, type TestApp } from '../test-helpers.js';

const DAYS = ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18'];

let t: TestApp;
let anna: string;
let bartek: string;
let carla: string;
beforeEach(async () => {
  // Fałszywy Date przed setup(), więc zegar serwera idzie za vi.setSystemTime.
  vi.useFakeTimers({ toFake: ['Date'] });
  // 13:00 w Warszawie, okno 2026-11-12 … 2026-11-18 bez zmiany czasu.
  vi.setSystemTime(Date.UTC(2026, 10, 18, 12, 0));
  t = await setup();
  [anna, bartek, carla] = (await createPlayers(t.app, 3)) as [string, string, string];
});
afterEach(async () => {
  await t.close();
  vi.useRealTimers();
});

async function daily(playerId: string, type?: string): Promise<PlayerDailyStats> {
  const response = await t.app.inject({ method: 'GET', url: `/players/${playerId}/daily${type ? `?type=${type}` : ''}` });
  expect(response.statusCode).toBe(200);
  return PlayerDailyStats.parse(response.json());
}

async function playMatch(createdAt?: string): Promise<string> {
  const { id } = await createGame(t.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301, bestOf: 1 });
  await throwDarts(t.app, id, LEG_301);
  if (createdAt !== undefined) {
    await backdateMatch(t.db, id, Date.parse(createdAt));
  }
  return id;
}

function gamesPerDay(days: readonly PlayerDay[]): [string, number][] {
  return days.map((day) => [day.date, day.games]);
}

describe('GET /players/:id/daily', () => {
  it('returns seven days, today last', async () => {
    const stats = await daily(anna);
    expect(stats.playerId).toBe(anna);
    expect(stats.filter).toBe('all');
    expect(stats.days.map((day) => day.date)).toEqual(DAYS);
    expect(stats.days[0]).toEqual({
      date: '2026-11-12',
      games: 0,
      average: null,
      t20Hits: 0,
      t19Hits: 0,
      t18Hits: 0,
      doubleAttempts: 0,
      doublesHit: 0,
      doublesPercent: null,
    });
  });

  it('counts a finished match of today', async () => {
    await playMatch();
    expect((await daily(anna)).days.at(-1)).toEqual({
      date: '2026-11-18',
      games: 1,
      average: 150.5,
      t20Hits: 4,
      t19Hits: 0,
      t18Hits: 0,
      doubleAttempts: 1,
      doublesHit: 1,
      doublesPercent: 100,
    });
  });

  it('puts an older game on its day and leaves the days after it empty', async () => {
    await playMatch('2026-11-15T12:00:00Z');
    expect(gamesPerDay((await daily(anna)).days)).toEqual([
      ['2026-11-12', 0],
      ['2026-11-13', 0],
      ['2026-11-14', 0],
      ['2026-11-15', 1],
      ['2026-11-16', 0],
      ['2026-11-17', 0],
      ['2026-11-18', 0],
    ]);
  });

  it('starts the window at midnight in Warsaw six days back', async () => {
    await playMatch('2026-11-11T22:59:59.999Z');
    await playMatch('2026-11-11T23:00:00.000Z');
    const { days } = await daily(anna);
    expect(days.reduce((sum, day) => sum + day.games, 0)).toBe(1);
    expect(days[0]).toMatchObject({ date: '2026-11-12', games: 1 });
  });

  it('leaves out Free run', async () => {
    const freeRun = await createGame(t.app, { type: 'practice', practiceMode: 'free_run', playerIds: [anna] });
    await throwDarts(t.app, freeRun.id, [T(20), T(20), T(20)]);
    expect((await daily(anna)).days.at(-1)).toMatchObject({ games: 0, t20Hits: 0, average: null });
  });

  it('filters by game type', async () => {
    await playMatch();
    const casual = await createGame(t.app, { type: 'casual', playerIds: [anna, bartek, carla], startingScore: 301 });
    await throwDarts(t.app, casual.id, [T(19), T(19), T(19)]);

    expect((await daily(anna, 'casual')).days.at(-1)).toMatchObject({ games: 1, t19Hits: 3, t20Hits: 0, average: null });
    expect((await daily(anna, 'match')).days.at(-1)).toMatchObject({ games: 1, t19Hits: 0, t20Hits: 4 });
    expect((await daily(anna)).days.at(-1)).toMatchObject({ games: 2, t19Hits: 3, t20Hits: 4 });
  });

  it('answers 404 for an unknown player', async () => {
    const response = await t.app.inject({ method: 'GET', url: '/players/nobody/daily' });
    expect(response.statusCode).toBe(404);
    expect(ApiError.parse(response.json()).error).toBe('not_found');
  });

  it('answers 400 for an unknown filter', async () => {
    const response = await t.app.inject({ method: 'GET', url: `/players/${anna}/daily?type=bogus` });
    expect(response.statusCode).toBe(400);
    expect(ApiError.parse(response.json()).error).toBe('invalid_request');
  });
});
