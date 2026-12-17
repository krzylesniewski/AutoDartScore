import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ThrowResult } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  S,
  T,
  abandon,
  checkoutAttempt,
  checkoutSkip,
  createGame,
  createPlayers,
  createTournament,
  endPractice,
  finisherAttempt,
  finisherOrder,
  finisherSkip,
  flagThrow,
  getMatch,
  getTournament,
  hitEvent,
  playFixture,
  postThrow,
  reviewQueue,
  setup,
  sniperDart,
  sniperOrder,
  sniperSkip,
  startFixture,
  throwDarts,
  undo,
  verifyThrow,
} from './test-helpers.js';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'autoscore-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('restart', () => {
  it('rebuilds the same snapshot from a file database', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path });
    const [anna, bartek] = await createPlayers(first.app, 2);
    const { id } = await createGame(first.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    await throwDarts(first.app, id, [T(20), T(20), T(20), S(1), S(2)]);
    expect((await undo(first.app, id)).statusCode).toBe(200);
    const before = await getMatch(first.app, id);
    await first.close();

    const second = await setup({ path });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after).toMatchObject({ eventSeq: 6, currentPlayerId: bartek, currentDarts: [{ segment: 1, multiplier: 1 }] });
    } finally {
      await second.close();
    }
  });

  it('replays a log with pending, flagged and verified throws to the same snapshot and review queue', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path });
    const [anna, bartek] = await createPlayers(first.app, 2);
    const { id } = await createGame(first.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    const camera = { source: 'camera-1', confidence: 0.5, review: { reason: 'near_wire' as const, candidates: [] } };
    const pending = await postThrow(first.app, id, hitEvent(id, T(20), camera));
    const throwId = ThrowResult.parse(pending.json()).throw.id;
    await throwDarts(first.app, id, [T(20), T(20)]);
    expect((await verifyThrow(first.app, id, throwId, S(20))).statusCode).toBe(200);
    await throwDarts(first.app, id, [S(1)]);
    const [counted] = await throwDarts(first.app, id, [S(2)]);
    expect((await flagThrow(first.app, id, counted?.throw.id ?? '')).statusCode).toBe(200);
    const waiting = await postThrow(first.app, id, hitEvent(id, S(3), camera));
    expect(waiting.statusCode).toBe(201);
    const before = await getMatch(first.app, id);
    const queueBefore = (await reviewQueue(first.app, id)).json<unknown>();
    await first.close();

    const second = await setup({ path });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after).toMatchObject({
        eventSeq: 10,
        currentPlayerId: bartek,
        currentDarts: [{ segment: 1, multiplier: 1 }],
        awaitingReview: true,
      });
      expect(after.legTurns).toMatchObject([
        { playerId: anna, darts: [S(20), T(20), T(20)].map(([segment, multiplier]) => ({ segment, multiplier })) },
      ]);
      expect(after.lastTurnThrows.map((entry) => [entry.status, entry.scoring])).toEqual([
        ['confirmed', 'counted'],
        ['pending', 'waiting'],
        ['pending', 'waiting'],
      ]);
      expect((await reviewQueue(second.app, id)).json<unknown>()).toEqual(queueBefore);
    } finally {
      await second.close();
    }
  });

  it('keeps an abandoned game abandoned after reopening the file database', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path });
    const [anna, bartek] = await createPlayers(first.app, 2);
    const { id } = await createGame(first.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    await throwDarts(first.app, id, [T(20)]);
    expect((await abandon(first.app, id, { playerId: bartek, reason: 'koniec wieczoru' })).statusCode).toBe(200);
    const before = await getMatch(first.app, id);
    await first.close();

    const second = await setup({ path });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after).toMatchObject({ status: 'abandoned', abandonment: { playerId: bartek, reason: 'koniec wieczoru' } });
    } finally {
      await second.close();
    }
  });

  it('keeps an ended practice session ended after reopening the file database', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path });
    const [anna] = await createPlayers(first.app, 1);
    const { id } = await createGame(first.app, { type: 'practice', practiceMode: 'free_run', playerIds: [anna] });
    await throwDarts(first.app, id, [T(20), S(5)]);
    expect((await endPractice(first.app, id)).statusCode).toBe(200);
    const before = await getMatch(first.app, id);
    await first.close();

    const second = await setup({ path });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after).toMatchObject({ status: 'ended', freeRun: { dartsThrown: 2, totalPoints: 65 }, checkouts: null });
      expect(after.endedAt).not.toBeNull();
    } finally {
      await second.close();
    }
  });

  it('keeps the checkout targets and history after reopening the file database with another random()', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path, random: () => 0.123 });
    const [anna] = await createPlayers(first.app, 1);
    const { id } = await createGame(first.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '51-100' });
    for (const success of [true, false, true]) {
      expect((await checkoutAttempt(first.app, id, success)).statusCode).toBe(201);
    }
    expect((await undo(first.app, id)).statusCode).toBe(200);
    expect((await checkoutAttempt(first.app, id, false)).statusCode).toBe(201);
    const before = await getMatch(first.app, id);
    await first.close();

    const second = await setup({ path, random: () => 0.987 });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after.checkouts).toMatchObject({ range: '51-100', attempts: 3, successes: 1 });
      expect(after.checkouts?.history.map((attempt) => attempt.success)).toEqual([true, false, false]);
    } finally {
      await second.close();
    }
  });

  it('keeps the checkout attempts, triple misses, skips and undos after reopening the file database', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path, random: () => 0.456 });
    const [anna] = await createPlayers(first.app, 1);
    const { id } = await createGame(first.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '2-50' });
    const steps = [
      () => checkoutAttempt(first.app, id, false),
      () => checkoutSkip(first.app, id),
      () => checkoutAttempt(first.app, id, true),
      () => checkoutSkip(first.app, id),
      () => undo(first.app, id),
      () => checkoutAttempt(first.app, id, false),
      () => undo(first.app, id),
      () => checkoutSkip(first.app, id),
      () => checkoutAttempt(first.app, id, false),
      () => checkoutAttempt(first.app, id, false, { tripleMiss: true }),
      () => checkoutAttempt(first.app, id, false, { tripleMiss: true }),
      () => undo(first.app, id),
    ];
    for (const step of steps) {
      expect((await step()).statusCode).toBeLessThan(300);
    }
    const before = await getMatch(first.app, id);
    await first.close();

    const second = await setup({ path, random: () => 0.987 });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after.checkouts).toMatchObject({ range: '2-50', attempts: 4, successes: 1, skips: 2 });
      expect(after.checkouts?.history.map((attempt) => attempt.success)).toEqual([false, true, false, false]);
    } finally {
      await second.close();
    }
  });

  it('rebuilds the same Snajper snapshot with reorders and an undo from a file database', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path });
    const [anna, bartek, celina] = (await createPlayers(first.app, 3)) as [string, string, string];
    const D20 = { segment: 20, multiplier: 2 };
    const D6 = { segment: 6, multiplier: 2 };
    const BULL = { segment: 25, multiplier: 2 };
    const { id } = await createGame(first.app, {
      type: 'practice',
      practiceMode: 'sniper',
      playerIds: [anna, bartek, celina],
      sniperTargets: [D20, D6, BULL],
    });
    const steps = [
      () => sniperDart(first.app, id, true),
      () => sniperOrder(first.app, id, { playerIds: [anna, celina, bartek] }),
      () => sniperDart(first.app, id, false),
      () => sniperOrder(first.app, id, { targets: [D20, BULL, D6] }),
      () => undo(first.app, id),
      () => sniperOrder(first.app, id, { targets: [D20, BULL, D6] }),
      () => sniperDart(first.app, id, true),
      () => sniperSkip(first.app, id),
    ];
    for (const step of steps) {
      expect((await step()).statusCode).toBeLessThan(300);
    }
    const before = await getMatch(first.app, id);
    await first.close();

    const second = await setup({ path });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after).toMatchObject({ eventSeq: 8, currentPlayerId: anna, sniper: { targetIndex: 1, targets: [D20, BULL, D6] } });
      expect(after.players.map((player) => player.id)).toEqual([anna, celina, bartek]);
      expect(after.sniper?.players.map((player) => player.results)).toEqual([
        [{ hit: true, darts: 1 }],
        [{ hit: true, darts: 2 }],
        [{ hit: false, darts: 0 }],
      ]);
    } finally {
      await second.close();
    }
  });

  it('rebuilds the same Finisher snapshot with a skip, both reorders and an undo from a file database', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path });
    const [anna, bartek, celina] = (await createPlayers(first.app, 3)) as [string, string, string];
    const { id } = await createGame(first.app, {
      type: 'practice',
      practiceMode: 'finisher',
      playerIds: [anna, bartek, celina],
      finisherTargets: [121, 40, 87],
    });
    const steps = [
      () => finisherAttempt(first.app, id, true),
      () => finisherOrder(first.app, id, { playerIds: [anna, celina, bartek] }),
      () => finisherAttempt(first.app, id, false),
      () => finisherOrder(first.app, id, { targets: [121, 87, 40] }),
      () => finisherAttempt(first.app, id, false),
      () => undo(first.app, id),
      () => finisherAttempt(first.app, id, true),
      () => finisherSkip(first.app, id),
    ];
    for (const step of steps) {
      expect((await step()).statusCode).toBeLessThan(300);
    }
    const before = await getMatch(first.app, id);
    await first.close();

    const second = await setup({ path });
    try {
      const after = await getMatch(second.app, id);
      expect(after).toEqual(before);
      expect(after).toMatchObject({ eventSeq: 8, currentPlayerId: anna, finisher: { targetIndex: 1, targets: [121, 87, 40] } });
      expect(after.players.map((player) => player.id)).toEqual([anna, celina, bartek]);
      expect(after.finisher?.players.map((player) => player.results)).toEqual([
        [{ closed: true, attempts: 1 }],
        [{ closed: true, attempts: 2 }],
        [{ closed: false, attempts: 0 }],
      ]);
    } finally {
      await second.close();
    }
  });

  it('rebuilds the same tournament view from a file database', async () => {
    const path = join(dir, 'games.sqlite');
    const first = await setup({ path });
    const players = await createPlayers(first.app, 4);
    const created = await createTournament(first.app, { name: 'Liga testowa', format: 'league', playerIds: players });
    await playFixture(first.app, created.id, 'g-1');
    const started = await startFixture(first.app, created.id, 'g-2');
    expect(started.statusCode).toBe(201);
    await throwDarts(first.app, started.json<{ matchId: string }>().matchId, [T(20), S(5)]);
    const before = await getTournament(first.app, created.id);
    await first.close();

    const second = await setup({ path, random: () => 0.987 });
    try {
      const after = await getTournament(second.app, created.id);
      expect(after).toEqual(before);
      expect(after).toMatchObject({ status: 'in_progress', liveFixtureId: 'g-2', eventSeq: 3 });
      expect(after.fixtures.slice(0, 2).map((fixture) => fixture.status)).toEqual(['finished', 'in_progress']);
    } finally {
      await second.close();
    }
  });
});
