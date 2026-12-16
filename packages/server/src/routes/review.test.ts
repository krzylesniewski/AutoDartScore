import {
  ApiError,
  CameraPairingCode,
  LiveMessage,
  PairCameraResponse,
  ReviewQueue,
  ReviewResult,
  RestMissResult,
  StaleStateError,
  ThrowResult,
  UndoResult,
  type HitEvent,
  type MatchSnapshot,
} from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_TTL_MS, createToken } from '../auth/credentials.js';
import {
  D,
  LEG_301,
  MISS,
  S,
  T,
  abandon,
  countRows,
  createGame,
  createPlayers,
  endPractice,
  flagThrow,
  getMatch,
  hitEvent,
  postThrow,
  restMiss,
  reviewQueue,
  setup,
  throwDarts,
  undo,
  verifyThrow,
  type Dart,
  type TestApp,
} from '../test-helpers.js';

// Typy ws nie są zależnością pakietu, więc opisujemy tylko to, czego używa test.
interface TestSocket {
  on(event: 'message', listener: (data: Buffer) => void): void;
  terminate(): void;
}

let t: TestApp;
const sockets: TestSocket[] = [];
beforeEach(async () => {
  t = await setup();
});
afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.terminate();
  }
  await t.close();
  vi.useRealTimers();
});

const hit = ([segment, multiplier]: Dart) => ({ segment, multiplier });

// Anna i Bartek mają po 20, rzuca Anna.
const BOTH_AT_20: readonly Dart[] = [T(20), T(20), T(20), T(20), T(20), T(20), T(20), T(13), S(2), T(20), T(13), S(2)];

async function subscribe(matchId: string): Promise<unknown[]> {
  const messages: unknown[] = [];
  const socket: TestSocket = await t.app.injectWS(
    `/matches/${matchId}/live`,
    {},
    {
      onInit(ws: TestSocket) {
        ws.on('message', (data) => messages.push(JSON.parse(data.toString())));
      },
    },
  );
  sockets.push(socket);
  await vi.waitFor(() => expect(messages).toHaveLength(1));
  messages.length = 0;
  return messages;
}

async function received(messages: unknown[], count: number): Promise<LiveMessage[]> {
  await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(count));
  return messages.splice(0).map((message) => LiveMessage.parse(message));
}

// Aplikacja czyta zegar w chwili żądania, ale startuje od nowa, żeby nic nie zostało z wcześniejszego czasu.
async function useFakeDate(time: string): Promise<void> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(time));
  await t.close();
  t = await setup();
}

async function match301() {
  const [anna = '', bartek = ''] = await createPlayers(t.app, 2);
  const { id } = await createGame(t.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
  return { id, anna, bartek };
}

async function practice(practiceMode: 'free_run' | 'solo_501') {
  const [anna = ''] = await createPlayers(t.app, 1);
  const { id } = await createGame(t.app, { type: 'practice', practiceMode, playerIds: [anna] });
  return { id, anna };
}

async function post(matchId: string, dart: Dart, overrides: Partial<HitEvent> = {}) {
  const response = await postThrow(t.app, matchId, hitEvent(matchId, dart, overrides));
  expect(response.statusCode).toBe(201);
  return ThrowResult.parse(response.json());
}

function postPending(matchId: string, dart: Dart, overrides: Partial<HitEvent> = {}) {
  return post(matchId, dart, { source: 'camera-1', confidence: 0.5, ...overrides });
}

async function verify(matchId: string, throwId: string, dart: Dart) {
  const response = await verifyThrow(t.app, matchId, throwId, dart);
  expect(response.statusCode).toBe(200);
  return ReviewResult.parse(response.json());
}

async function flag(matchId: string, throwId: string) {
  const response = await flagThrow(t.app, matchId, throwId);
  expect(response.statusCode).toBe(200);
  return ReviewResult.parse(response.json());
}

function expectError(response: { statusCode: number; json(): unknown }, statusCode: number, code: string): void {
  expect(response.statusCode).toBe(statusCode);
  expect(ApiError.parse(response.json()).error).toBe(code);
}

async function reviewEntries(matchId: string) {
  return t.db
    .selectFrom('match_events')
    .select(['seq', 'type', 'throw_id', 'reason', 'actor', 'segment', 'multiplier'])
    .where('match_id', '=', matchId)
    .where('type', 'in', ['throw_flagged', 'throw_verified'])
    .orderBy('seq')
    .execute();
}

async function rows() {
  return { throws: await countRows(t.db, 'throws'), entries: await countRows(t.db, 'match_events') };
}

function scorings(state: MatchSnapshot) {
  return state.lastTurnThrows.map((entry) => [entry.status, entry.scoring]);
}

describe('pending throws', () => {
  it('holds a throw below the default threshold of 0.8 and counts one at 0.8', async () => {
    const { id } = await match301();
    const confirmed = await post(id, T(20), { confidence: 0.8 });
    expect(confirmed.state.awaitingReview).toBe(false);
    expect(scorings(confirmed.state)).toEqual([['confirmed', 'counted']]);

    const pending = await post(id, T(20), { confidence: 0.79 });
    expect(pending.events).toEqual([]);
    expect(pending.state.awaitingReview).toBe(true);
    expect(pending.state.currentDarts).toEqual([hit(T(20))]);
    expect(scorings(pending.state)).toEqual([
      ['confirmed', 'counted'],
      ['pending', 'waiting'],
    ]);
  });

  it('uses a custom threshold', async () => {
    await t.close();
    t = await setup({ pendingConfidence: 0.5 });
    const { id } = await match301();
    expect((await post(id, T(20), { confidence: 0.6 })).state.awaitingReview).toBe(false);
    expect((await post(id, T(20), { confidence: 0.5 })).state.awaitingReview).toBe(false);
    expect((await post(id, T(20), { confidence: 0.49 })).state.awaitingReview).toBe(true);
  });

  it('keeps the turn open for a hit with confidence 0.5 and gives no domain events until it is verified', async () => {
    const { id, anna, bartek } = await match301();
    const messages = await subscribe(id);

    const pending = await postPending(id, T(20));
    expect(pending.events).toEqual([]);
    expect(pending.state).toMatchObject({ awaitingReview: true, currentPlayerId: anna, currentDarts: [], eventSeq: 2 });
    expect(await reviewEntries(id)).toEqual([
      {
        seq: 2,
        type: 'throw_flagged',
        throw_id: pending.throw.id,
        reason: 'low_confidence',
        actor: 'system',
        segment: null,
        multiplier: null,
      },
    ]);
    const first = await received(messages, 3);
    expect(first.map((message) => message.type)).toEqual(['throw_registered', 'throw_flagged', 'state_updated']);
    expect(first.map((message) => message.eventSeq)).toEqual([2, 2, 2]);
    expect(first[1]).toMatchObject({ throw: { id: pending.throw.id, status: 'pending', scoring: 'waiting', review: { resolved: null } } });

    for (const dart of [T(20), T(20)]) {
      const waiting = await post(id, dart);
      expect(waiting.events).toEqual([]);
      expect(waiting.state.currentDarts).toEqual([]);
      expect((await received(messages, 2)).map((message) => message.type)).toEqual(['throw_registered', 'state_updated']);
    }

    const verified = await verify(id, pending.throw.id, T(20));
    const turn = {
      type: 'turn_completed',
      playerId: anna,
      legIndex: 0,
      turnIndex: 0,
      darts: [T(20), T(20), T(20)].map(hit),
      total: 180,
      remaining: 121,
    };
    const nextTurn = { type: 'turn_started', playerId: bartek, remaining: 301 };
    expect(verified.events).toEqual([turn, nextTurn]);
    expect(verified.throw).toMatchObject({
      status: 'confirmed',
      scoring: 'counted',
      review: { reason: 'low_confidence', flaggedBy: 'system', resolved: { segment: 20, multiplier: 3, by: 'player' } },
    });
    expect(verified.state).toMatchObject({
      awaitingReview: false,
      eventSeq: 5,
      currentPlayerId: expect.not.stringMatching(anna) as string,
    });
    const last = await received(messages, 4);
    expect(last.map((message) => message.type)).toEqual(['throw_verified', 'turn_completed', 'turn_started', 'state_updated']);
    expect(last.map((message) => message.eventSeq)).toEqual([5, 5, 5, 5]);
    expect(last[1]).toMatchObject(turn);
    expect(last[2]).toMatchObject(nextTurn);
    expect(last.at(-1)).toMatchObject({ state: verified.state });
  });

  it('takes the reason, candidates, frames and tip from the review the hit carried', async () => {
    const { id } = await match301();
    const review = {
      reason: 'near_wire' as const,
      candidates: [
        { segment: 5, multiplier: 1 as const, probability: 0.48 },
        { segment: 20, multiplier: 1 as const, probability: 0.45 },
      ],
      frames: { before: 'session-01/0042-before.jpg', after: 'session-01/0042-after.jpg' },
      tip: { x: 412, y: 238 },
    };
    const pending = await postPending(id, S(20), { review });
    expect(pending.throw.review).toEqual(review);
    expect(pending.state.lastTurnThrows[0]?.review).toEqual({ ...review, flaggedBy: 'system', resolved: null });
    expect((await reviewEntries(id))[0]).toMatchObject({ reason: 'near_wire', actor: 'system' });

    const plain = await postPending(id, S(1));
    expect(plain.throw).not.toHaveProperty('review');
    expect(plain.state.lastTurnThrows[1]?.review).toEqual({
      reason: 'low_confidence',
      flaggedBy: 'system',
      candidates: [],
      resolved: null,
    });
  });

  it('stores the review of a confident hit without flagging it', async () => {
    const { id } = await match301();
    const result = await post(id, S(20), { confidence: 0.9, review: { reason: 'occlusion', candidates: [] } });
    expect(result.throw.review).toEqual({ reason: 'occlusion', candidates: [] });
    expect(result.state.lastTurnThrows).toMatchObject([{ status: 'confirmed', scoring: 'counted', review: null }]);
    expect(await reviewEntries(id)).toEqual([]);
    expect((await getMatch(t.app, id)).currentDarts).toEqual([hit(S(20))]);
  });

  it('writes and flags nothing on an idempotent resend of a pending hit and rejects the same eventId with another review', async () => {
    const { id } = await match301();
    const review = { reason: 'occlusion' as const, candidates: [{ segment: 20, multiplier: 1 as const, probability: 0.3 }] };
    const sent = hitEvent(id, S(20), { confidence: 0.3, review });
    const first = await postThrow(t.app, id, sent);
    expect(first.statusCode).toBe(201);
    const before = await rows();

    const again = await postThrow(t.app, id, sent);
    expect(again.statusCode).toBe(200);
    const repeated = ThrowResult.parse(again.json());
    expect(repeated.throw).toEqual(ThrowResult.parse(first.json()).throw);
    expect(repeated.throw.review).toEqual(review);
    expect(repeated.events).toEqual([]);
    expect(await rows()).toEqual(before);

    expectError(await postThrow(t.app, id, { ...sent, review: { ...review, reason: 'near_wire' } }), 409, 'event_id_conflict');
    expectError(await postThrow(t.app, id, { ...sent, review: undefined }), 409, 'event_id_conflict');
    expect(await rows()).toEqual(before);
  });

  it('rejects a 4th dart while the turn waits and writes nothing', async () => {
    const { id } = await match301();
    await postPending(id, S(20));
    await throwDarts(t.app, id, [S(1), S(1)]);
    const before = await rows();
    expectError(await postThrow(t.app, id, hitEvent(id, S(1))), 409, 'turn_pending');
    expectError(await postThrow(t.app, id, hitEvent(id, S(1), { confidence: 0.1 })), 409, 'turn_pending');
    expect(await rows()).toEqual(before);
  });

  it('keeps the stats unchanged while throws wait and counts the corrected value after the verification', async () => {
    const { id, anna } = await match301();
    await throwDarts(t.app, id, [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(17)]);
    const stats = async () => (await t.app.inject({ method: 'GET', url: `/players/${anna}/stats` })).json<Record<string, unknown>>();
    const before = await stats();
    expect(before).toMatchObject({ legsWon: 0, highestCheckout: null });

    const pending = await postPending(id, S(5));
    expect(await stats()).toEqual(before);

    const verified = await verify(id, pending.throw.id, D(5));
    expect(verified.state.winnerId).toBe(anna);
    expect(await stats()).toMatchObject({ legsWon: 1, matchesWon: 1, highestCheckout: 121 });
  });

  it('holds a Free run visit and keeps the leg turns on the verified values', async () => {
    const { id } = await practice('free_run');
    const pending = await postPending(id, T(20));
    const held = (await throwDarts(t.app, id, [S(1), S(1)])).at(-1);
    expect(held?.state).toMatchObject({ freeRun: { dartsThrown: 0, totalPoints: 0 }, legTurns: [], awaitingReview: true });

    const verified = await verify(id, pending.throw.id, S(20));
    expect(verified.state.freeRun).toMatchObject({ dartsThrown: 3, totalPoints: 22 });
    expect(verified.state.legTurns).toEqual([
      {
        playerId: expect.any(String) as string,
        turnIndex: 0,
        darts: [S(20), S(1), S(1)].map(hit),
        points: 22,
        remainingAfter: null,
        bust: false,
      },
    ]);
  });
});

describe('POST /matches/:id/throws/:throwId/flag', () => {
  it('flags a counted throw of the current turn and takes it out of the game', async () => {
    const { id } = await match301();
    const [first] = await throwDarts(t.app, id, [S(20), S(19)]);
    const messages = await subscribe(id);

    const result = await flag(id, first?.throw.id ?? '');
    expect(result.events).toEqual([]);
    expect(result.throw).toMatchObject({
      id: first?.throw.id,
      status: 'pending',
      scoring: 'waiting',
      review: { reason: 'manual', flaggedBy: 'player', candidates: [], resolved: null },
    });
    expect(result.state).toMatchObject({ awaitingReview: true, currentDarts: [], eventSeq: 3 });
    expect(result.state.players[0]?.remaining).toBe(301);
    expect(scorings(result.state)).toEqual([
      ['pending', 'waiting'],
      ['confirmed', 'waiting'],
    ]);
    expect(await reviewEntries(id)).toEqual([
      { seq: 3, type: 'throw_flagged', throw_id: first?.throw.id, reason: 'manual', actor: 'player', segment: null, multiplier: null },
    ]);
    const live = await received(messages, 2);
    expect(live.map((message) => message.type)).toEqual(['throw_flagged', 'state_updated']);
    expect(live.map((message) => message.eventSeq)).toEqual([3, 3]);
  });

  it('ignores a request body other than expectedSeq', async () => {
    const { id } = await match301();
    const [thrown] = await throwDarts(t.app, id, [S(20)]);
    const response = await t.app.inject({
      method: 'POST',
      url: `/matches/${id}/throws/${thrown?.throw.id}/flag`,
      headers: { 'content-type': 'application/json' },
      payload: '{broken',
    });
    expect(response.statusCode).toBe(200);
  });

  it('reopens a finished game inside the lock window and gives match_locked after it', async () => {
    await useFakeDate('2026-10-21T20:00:00.000Z');
    const { id } = await match301();
    const winning = (await throwDarts(t.app, id, LEG_301)).at(-1)?.throw.id ?? '';

    vi.setSystemTime(new Date('2026-10-21T20:04:59.999Z'));
    const reopened = await flag(id, winning);
    expect(reopened.state).toMatchObject({
      finished: false,
      status: 'in_progress',
      winnerId: null,
      finishedAt: null,
      editableUntil: null,
      awaitingReview: true,
    });

    vi.setSystemTime(new Date('2026-10-21T20:06:00.000Z'));
    const verified = await verify(id, winning, D(5));
    expect(verified.events.map((event) => event.type)).toEqual(['turn_completed', 'leg_won', 'match_won']);
    expect(verified.state).toMatchObject({
      finished: true,
      finishedAt: '2026-10-21T20:06:00.000Z',
      editableUntil: '2026-10-21T20:11:00.000Z',
    });

    vi.setSystemTime(new Date('2026-10-21T20:11:00.000Z'));
    const before = await rows();
    expectError(await flagThrow(t.app, id, winning), 409, 'match_locked');
    expectError(await verifyThrow(t.app, id, winning, D(5)), 409, 'match_locked');
    expect(await rows()).toEqual(before);
    expect((await getMatch(t.app, id)).finished).toBe(true);
  });

  it.each([
    ['of an earlier turn', async (id: string) => (await throwDarts(t.app, id, [S(1), S(1), S(1), S(2)]))[0]?.throw.id ?? ''],
    [
      'that was undone',
      async (id: string) => {
        const [thrown] = await throwDarts(t.app, id, [S(1)]);
        expect((await undo(t.app, id)).statusCode).toBe(200);
        return thrown?.throw.id ?? '';
      },
    ],
    [
      'voided by a bust',
      async (id: string) => {
        await throwDarts(t.app, id, BOTH_AT_20);
        const pending = await postPending(id, D(10));
        const [voided] = await throwDarts(t.app, id, [S(5)]);
        await verify(id, pending.throw.id, S(20));
        return voided?.throw.id ?? '';
      },
    ],
  ])('gives throw_not_flaggable for a throw %s', async (_name, prepare) => {
    const { id } = await match301();
    const throwId = await prepare(id);
    const before = await rows();
    expectError(await flagThrow(t.app, id, throwId), 409, 'throw_not_flaggable');
    expect(await rows()).toEqual(before);
  });

  it('sends only throw_flagged and state_updated for the last dart of a closed turn', async () => {
    const { id } = await match301();
    const [, , last] = await throwDarts(t.app, id, [S(20), S(20), S(20)]);
    const messages = await subscribe(id);

    await flag(id, last!.throw.id);
    expect((await received(messages, 2)).map((message) => message.type)).toEqual(['throw_flagged', 'state_updated']);

    // Kolejna pełna lista złapie też wiadomość, która przyszłaby po oznaczeniu z opóźnieniem.
    await verify(id, last!.throw.id, S(20));
    expect((await received(messages, 4)).map((message) => message.type)).toEqual([
      'throw_verified',
      'turn_completed',
      'turn_started',
      'state_updated',
    ]);
  });

  it('gives throw_already_pending for a pending throw', async () => {
    const { id } = await match301();
    const pending = await postPending(id, S(1));
    const before = await rows();
    expectError(await flagThrow(t.app, id, pending.throw.id), 409, 'throw_already_pending');
    expect(await rows()).toEqual(before);
  });
});

describe('POST /matches/:id/throws/:throwId/verify', () => {
  it('keeps the reading and updates the value and the resolution on a correction', async () => {
    await useFakeDate('2026-10-21T20:00:00.000Z');
    const { id, bartek } = await match301();
    const pending = await postPending(id, T(20));
    await throwDarts(t.app, id, [T(20), T(20)]);

    vi.setSystemTime(new Date('2026-10-21T20:00:30.000Z'));
    const result = await verify(id, pending.throw.id, S(20));
    expect(result.throw).toMatchObject({
      reading: hit(T(20)),
      value: hit(S(20)),
      status: 'confirmed',
      scoring: 'counted',
      review: { resolved: { segment: 20, multiplier: 1, by: 'player', at: '2026-10-21T20:00:30.000Z' } },
    });
    expect(result.events).toMatchObject([
      { type: 'turn_completed', total: 140, remaining: 161 },
      { type: 'turn_started', playerId: bartek, remaining: 301 },
    ]);
    expect(result.state.legTurns).toMatchObject([{ darts: [S(20), T(20), T(20)].map(hit), points: 140 }]);
    expect(await reviewEntries(id)).toMatchObject([
      { type: 'throw_flagged', throw_id: pending.throw.id },
      { type: 'throw_verified', throw_id: pending.throw.id, actor: 'player', segment: 20, multiplier: 1 },
    ]);
    const stored = await t.db
      .selectFrom('throws')
      .select(['segment', 'multiplier'])
      .where('id', '=', pending.throw.id)
      .executeTakeFirstOrThrow();
    expect(stored).toEqual(hit(T(20)));
    expect((await getMatch(t.app, id)).lastTurnThrows[0]).toEqual(result.throw);
  });

  it('voids the waiting darts when the correction busts and passes the turn on', async () => {
    const { id, bartek } = await match301();
    await throwDarts(t.app, id, BOTH_AT_20);
    const pending = await postPending(id, D(10));
    await throwDarts(t.app, id, [S(5)]);
    const result = await verify(id, pending.throw.id, S(20));
    expect(result.events).toMatchObject([
      { type: 'bust', remaining: 20, darts: [hit(S(20))] },
      { type: 'turn_started', playerId: bartek, remaining: 20 },
    ]);
    expect(result.state).toMatchObject({ currentPlayerId: bartek, awaitingReview: false, currentDarts: [] });
    expect(scorings(result.state)).toEqual([
      ['confirmed', 'counted'],
      ['confirmed', 'void'],
    ]);
  });

  it('wins the leg and the match when the correction checks out', async () => {
    const { id, anna } = await match301();
    await throwDarts(t.app, id, BOTH_AT_20);
    const pending = await postPending(id, S(20));
    await throwDarts(t.app, id, [MISS]);
    const result = await verify(id, pending.throw.id, D(10));
    expect(result.events.map((event) => event.type)).toEqual(['turn_completed', 'leg_won', 'match_won']);
    expect(result.events[1]).toMatchObject({ playerId: anna, checkout: 20 });
    expect(result.state).toMatchObject({ finished: true, winnerId: anna, awaitingReview: false });
    expect(scorings(result.state)).toEqual([
      ['confirmed', 'counted'],
      ['confirmed', 'void'],
    ]);
    expectError(await postThrow(t.app, id, hitEvent(id, S(1))), 409, 'match_finished');
  });

  it('busts and checks out Solo 501 through a verification', async () => {
    const { id, anna } = await practice('solo_501');
    await throwDarts(t.app, id, [T(20), T(20), T(20), T(20), T(20), T(20), T(20), T(19)]);
    const busted = await postPending(id, S(12));
    expect((await verify(id, busted.throw.id, T(20))).events).toMatchObject([
      { type: 'bust', remaining: 141 },
      { type: 'turn_started', playerId: anna, remaining: 141 },
    ]);
    await throwDarts(t.app, id, [T(20), T(19)]);
    const checkout = await postPending(id, S(12));
    const result = await verify(id, checkout.throw.id, D(12));
    expect(result.events.map((event) => event.type)).toEqual(['turn_completed', 'leg_won']);
    expect(result.state).toMatchObject({ finished: true, status: 'finished' });
  });

  it('rejects an invalid body with invalid_request', async () => {
    const { id } = await match301();
    const pending = await postPending(id, S(1));
    for (const payload of [{ segment: 25, multiplier: 3 }, { segment: 20 }, { segment: 20, multiplier: 1, expectedSeq: -1 }]) {
      expectError(
        await t.app.inject({ method: 'POST', url: `/matches/${id}/throws/${pending.throw.id}/verify`, payload }),
        400,
        'invalid_request',
      );
    }
  });

  it('gives throw_not_pending for a counted throw, an undone throw and a second verify', async () => {
    const { id } = await match301();
    const [counted] = await throwDarts(t.app, id, [S(1)]);
    expectError(await verifyThrow(t.app, id, counted?.throw.id ?? '', S(2)), 409, 'throw_not_pending');

    const pending = await postPending(id, S(1));
    await verify(id, pending.throw.id, S(2));
    const before = await rows();
    expectError(await verifyThrow(t.app, id, pending.throw.id, S(3)), 409, 'throw_not_pending');
    expect(await rows()).toEqual(before);

    const undone = await postPending(id, S(1));
    expect((await undo(t.app, id)).statusCode).toBe(200);
    expectError(await verifyThrow(t.app, id, undone.throw.id, S(3)), 409, 'throw_not_pending');
  });
});

describe('flag and verify checks', () => {
  const commands = [
    ['flag', (matchId: string, throwId: string, payload?: object) => flagThrow(t.app, matchId, throwId, payload)],
    ['verify', (matchId: string, throwId: string, payload?: object) => verifyThrow(t.app, matchId, throwId, S(1), payload)],
  ] as const;

  it.each(commands)('%s gives 404 for an unknown match, an unknown throw and a throw of another match', async (_name, command) => {
    const { id, anna } = await match301();
    const other = await createGame(t.app, { type: 'practice', practiceMode: 'free_run', playerIds: [anna] });
    const [foreign] = await throwDarts(t.app, other.id, [S(1)]);
    const foreignId = foreign?.throw.id ?? '';
    expectError(await command('nope', foreignId), 404, 'not_found');
    expectError(await command(id, 'nope'), 404, 'not_found');
    expectError(await command(id, foreignId), 404, 'not_found');
  });

  it.each(commands)('%s gives 404 for an unknown throw before stale_state', async (_name, command) => {
    const { id } = await match301();
    expectError(await command(id, 'nope', { expectedSeq: 7 }), 404, 'not_found');
  });

  it.each(commands)('%s gives throws_not_allowed in checkout practice', async (_name, command) => {
    const [anna = ''] = await createPlayers(t.app, 1);
    const { id } = await createGame(t.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '2-50' });
    expectError(await command(id, 'any'), 409, 'throws_not_allowed');
  });

  it.each(commands)('%s gives stale_state with the current state and writes nothing', async (_name, command) => {
    const { id } = await match301();
    const pending = await postPending(id, S(1));
    const before = await rows();
    const response = await command(id, pending.throw.id, { expectedSeq: 1 });
    expect(response.statusCode).toBe(409);
    const error = StaleStateError.parse(response.json());
    expect(error.state).toMatchObject({ eventSeq: 2, awaitingReview: true });
    expect(await rows()).toEqual(before);
  });

  it('flags and verifies with the current expectedSeq', async () => {
    const { id } = await match301();
    const [thrown] = await throwDarts(t.app, id, [S(1)]);
    const flagged = await flagThrow(t.app, id, thrown?.throw.id ?? '', { expectedSeq: 1 });
    expect(flagged.statusCode).toBe(200);
    const verified = await verifyThrow(t.app, id, thrown?.throw.id ?? '', S(1), { expectedSeq: 2 });
    expect(verified.statusCode).toBe(200);
    expect(ReviewResult.parse(verified.json()).state.eventSeq).toBe(3);
  });

  it.each(commands)('%s gives practice_ended after the practice ended', async (_name, command) => {
    const { id } = await practice('free_run');
    const [thrown] = await throwDarts(t.app, id, [S(1)]);
    expect((await endPractice(t.app, id)).statusCode).toBe(200);
    expectError(await command(id, thrown?.throw.id ?? ''), 409, 'practice_ended');
  });

  it.each(commands)('%s gives match_abandoned in an abandoned match', async (_name, command) => {
    const { id, anna } = await match301();
    const pending = await postPending(id, S(1));
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    expectError(await command(id, pending.throw.id), 409, 'match_abandoned');
  });
});

describe('GET /matches/:id/review-queue', () => {
  it('lists the pending throws in log order before and after a verification', async () => {
    const { id } = await match301();
    await throwDarts(t.app, id, [S(5)]);
    const first = await postPending(id, S(1));
    const second = await postPending(id, S(2));

    const before = await reviewQueue(t.app, id);
    expect(before.statusCode).toBe(200);
    const queue = ReviewQueue.parse(before.json());
    expect(queue).toMatchObject({ matchId: id, eventSeq: 5 });
    expect(queue.throws.map((entry) => entry.id)).toEqual([first.throw.id, second.throw.id]);

    await verify(id, first.throw.id, S(1));
    const after = ReviewQueue.parse((await reviewQueue(t.app, id)).json());
    expect(after.eventSeq).toBe(6);
    expect(after.throws.map((entry) => entry.id)).toEqual([second.throw.id]);

    await verify(id, second.throw.id, S(2));
    expect(ReviewQueue.parse((await reviewQueue(t.app, id)).json()).throws).toEqual([]);
  });

  it('gives 404 for an unknown match', async () => {
    expectError(await reviewQueue(t.app, 'nope'), 404, 'not_found');
  });
});

describe('commands while a throw waits', () => {
  it('undoes a pending throw without domain events', async () => {
    const { id } = await match301();
    await throwDarts(t.app, id, [S(20), S(20)]);
    const pending = await postPending(id, S(20));
    const messages = await subscribe(id);

    const response = await undo(t.app, id);
    expect(response.statusCode).toBe(200);
    const result = UndoResult.parse(response.json());
    expect(result.undoneThrowId).toBe(pending.throw.id);
    expect(result.state).toMatchObject({ awaitingReview: false, currentDarts: [S(20), S(20)].map(hit), eventSeq: 5 });
    expect((await received(messages, 2)).map((message) => message.type)).toEqual(['throw_undone', 'state_updated']);
    expect(ReviewQueue.parse((await reviewQueue(t.app, id)).json()).throws).toEqual([]);
  });

  it('undoes a waiting throw behind a pending one', async () => {
    const { id } = await match301();
    const pending = await postPending(id, S(20));
    const [waiting] = await throwDarts(t.app, id, [S(19)]);
    const result = UndoResult.parse((await undo(t.app, id)).json());
    expect(result.undoneThrowId).toBe(waiting?.throw.id);
    expect(result.state.lastTurnThrows.map((entry) => entry.id)).toEqual([pending.throw.id]);
    expect(result.state.awaitingReview).toBe(true);
  });

  it('gives turn_pending to rest-miss and writes nothing', async () => {
    const { id } = await match301();
    await postPending(id, S(20));
    const before = await rows();
    const response = await restMiss(t.app, id, { eventId: crypto.randomUUID() });
    expectError(response, 409, 'turn_pending');
    expect(await rows()).toEqual(before);
  });

  it('gives rest-miss the open turn after the verification', async () => {
    const { id } = await match301();
    const pending = await postPending(id, S(20));
    await verify(id, pending.throw.id, S(20));
    const response = await restMiss(t.app, id, { eventId: crypto.randomUUID() });
    expect(response.statusCode).toBe(201);
    expect(RestMissResult.parse(response.json()).throws).toHaveLength(2);
  });

  it('gives turn_pending to ending a practice and writes nothing', async () => {
    const { id } = await practice('free_run');
    await throwDarts(t.app, id, [S(1), S(1), S(1)]);
    const pending = await postPending(id, S(20));
    const before = await rows();
    expectError(await endPractice(t.app, id), 409, 'turn_pending');
    expect(await rows()).toEqual(before);
    await verify(id, pending.throw.id, S(20));
    expect((await endPractice(t.app, id)).statusCode).toBe(200);
  });
});

describe('camera token', () => {
  it('gets 403 camera_forbidden on flag, verify and the review queue', async () => {
    const auth = { password: 'tajne', tokenSecret: 's'.repeat(32) };
    await t.close();
    t = await setup({ auth });
    const asApp = { authorization: `Bearer ${createToken(auth, Date.now() + TOKEN_TTL_MS)}` };
    const issued = await t.app.inject({ method: 'POST', url: '/cameras/pairing', headers: asApp });
    const { code } = CameraPairingCode.parse(issued.json());
    const paired = await t.app.inject({ method: 'POST', url: '/cameras/pair', payload: { code } });
    const { token } = PairCameraResponse.parse(paired.json());
    const asCamera = { authorization: `Bearer ${token}` };

    for (const [method, url, payload] of [
      ['POST', '/matches/m1/throws/t1/flag', undefined],
      ['POST', '/matches/m1/throws/t1/verify', { segment: 20, multiplier: 1 }],
      ['GET', '/matches/m1/review-queue', undefined],
    ] as const) {
      const response = await t.app.inject({ method, url, headers: asCamera, ...(payload === undefined ? {} : { payload }) });
      expectError(response, 403, 'camera_forbidden');
      expect((await t.app.inject({ method, url, headers: asApp, ...(payload === undefined ? {} : { payload }) })).statusCode).toBe(404);
    }
  });
});

describe('camera token on its active match', () => {
  async function pairCamera(): Promise<{ authorization: string }> {
    const issued = await t.app.inject({ method: 'POST', url: '/cameras/pairing' });
    const { code } = CameraPairingCode.parse(issued.json());
    const paired = await t.app.inject({ method: 'POST', url: '/cameras/pair', payload: { code } });
    return { authorization: `Bearer ${PairCameraResponse.parse(paired.json()).token}` };
  }

  function getAsCamera(headers: { authorization: string }, matchId: string) {
    return t.app.inject({ method: 'GET', url: `/matches/${matchId}`, headers });
  }

  function verifyAsCamera(headers: { authorization: string }, matchId: string, throwId: string, [segment, multiplier]: Dart) {
    return t.app.inject({ method: 'POST', url: `/matches/${matchId}/throws/${throwId}/verify`, headers, payload: { segment, multiplier } });
  }

  it('reads the match and verifies a pending dart', async () => {
    const asCamera = await pairCamera();
    const { id } = await match301();
    const pending = await postPending(id, S(5));

    const read = await getAsCamera(asCamera, id);
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ id, awaitingReview: true });

    const response = await verifyAsCamera(asCamera, id, pending.throw.id, S(12));
    expect(response.statusCode).toBe(200);
    expect(ReviewResult.parse(response.json()).throw).toMatchObject({
      status: 'confirmed',
      value: { segment: 12, multiplier: 1 },
      review: { resolved: { segment: 12, multiplier: 1, by: 'player' } },
    });
  });

  it('keeps flag and the review queue forbidden on the active match', async () => {
    const asCamera = await pairCamera();
    const { id } = await match301();
    const pending = await postPending(id, S(5));
    const before = await rows();
    const flagged = await t.app.inject({ method: 'POST', url: `/matches/${id}/throws/${pending.throw.id}/flag`, headers: asCamera });
    expectError(flagged, 403, 'camera_forbidden');
    expectError(await t.app.inject({ method: 'GET', url: `/matches/${id}/review-queue`, headers: asCamera }), 403, 'camera_forbidden');
    expect(await rows()).toEqual(before);
  });

  it('gets 403 camera_forbidden on another match and writes nothing', async () => {
    const asCamera = await pairCamera();
    // Baza zapisuje czas z zegara ściennego, a dwie gry z tej samej milisekundy dałyby losową aktywną grę.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T18:00:00.000Z'));
    const { id, anna, bartek } = await match301();
    const pending = await postPending(id, S(5));
    vi.setSystemTime(new Date('2026-12-01T18:01:00.000Z'));
    // Nowsza gra staje się aktywną grą kamery.
    const newer = await createGame(t.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    const before = await rows();

    expectError(await getAsCamera(asCamera, id), 403, 'camera_forbidden');
    expectError(await verifyAsCamera(asCamera, id, pending.throw.id, S(12)), 403, 'camera_forbidden');
    expect(await rows()).toEqual(before);
    expect((await getMatch(t.app, id)).awaitingReview).toBe(true);
    expect((await getAsCamera(asCamera, newer.id)).statusCode).toBe(200);
  });

  it('gets 403 camera_forbidden on a finished match', async () => {
    const asCamera = await pairCamera();
    const { id } = await match301();
    await throwDarts(t.app, id, LEG_301);
    expect((await getMatch(t.app, id)).status).toBe('finished');
    expectError(await getAsCamera(asCamera, id), 403, 'camera_forbidden');
  });

  it('lets only the first of two verifies at once decide', async () => {
    const asCamera = await pairCamera();
    const { id } = await match301();
    const pending = await postPending(id, S(5));
    const messages = await subscribe(id);

    const responses = await Promise.all([
      verifyThrow(t.app, id, pending.throw.id, S(1)),
      verifyAsCamera(asCamera, id, pending.throw.id, S(12)),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const lost = responses.find((response) => response.statusCode === 409);
    expect(lost === undefined ? null : ApiError.parse(lost.json()).error).toBe('throw_not_pending');

    const entries = await reviewEntries(id);
    expect(entries.filter((entry) => entry.type === 'throw_verified')).toHaveLength(1);
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    // Chwila zapasu na spóźnioną wiadomość z przegranej weryfikacji, której być nie powinno.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const delivered = await received(messages, 2);
    expect(delivered.map((message) => message.type)).toEqual(['throw_verified', 'state_updated']);
  });
});
