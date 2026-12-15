import { randomUUID } from 'node:crypto';
import {
  ApiError,
  CameraActiveMatch,
  CameraPairingCode,
  LiveMessage,
  MatchSnapshot,
  PairCameraResponse,
  phoneHitSource,
  ReviewQueue,
  ReviewResult,
  ThrowResult,
  UndoResult,
  type HitEvent,
  type SniperTarget,
} from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replayLog } from '../replay.js';
import { createStore } from '../store/store.js';
import {
  LEG_301,
  abandon,
  countRows,
  createGame,
  createPlayers,
  flagThrow,
  getMatch,
  hitEvent,
  postThrow,
  restMiss,
  resume,
  reviewQueue,
  setup,
  sniperDart,
  sniperOrder,
  sniperSkip,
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

const D20: SniperTarget = { segment: 20, multiplier: 2 };
const D6: SniperTarget = { segment: 6, multiplier: 2 };
const OUTER_BULL: SniperTarget = { segment: 25, multiplier: 1 };
const BULL: SniperTarget = { segment: 25, multiplier: 2 };
const LOW = 0.5;

let t: TestApp;
let anna: string;
let bartek: string;
const sockets: TestSocket[] = [];
beforeEach(async () => {
  t = await setup();
  [anna, bartek] = (await createPlayers(t.app, 2)) as [string, string];
});
afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.terminate();
  }
  await t.close();
});

async function sniper(playerIds: readonly string[] = [anna], targets: readonly SniperTarget[] = [D20, BULL]): Promise<string> {
  return (await createGame(t.app, { type: 'practice', practiceMode: 'sniper', playerIds, sniperTargets: targets })).id;
}

function cameraHit(matchId: string, dart: Dart, overrides: Partial<HitEvent> = {}): HitEvent {
  return hitEvent(matchId, dart, { source: 'camera-1', ...overrides });
}

async function hitOk(matchId: string, dart: Dart, overrides: Partial<HitEvent> = {}): Promise<ThrowResult> {
  const response = await postThrow(t.app, matchId, cameraHit(matchId, dart, overrides));
  expect(response.statusCode).toBe(201);
  return ThrowResult.parse(response.json());
}

async function verifyOk(matchId: string, throwId: string, dart: Dart): Promise<ReviewResult> {
  const response = await verifyThrow(t.app, matchId, throwId, dart);
  expect(response.statusCode).toBe(200);
  return ReviewResult.parse(response.json());
}

async function undoOk(matchId: string): Promise<UndoResult> {
  const response = await undo(t.app, matchId);
  expect(response.statusCode).toBe(200);
  return UndoResult.parse(response.json());
}

function expectError(response: { statusCode: number; json(): unknown }, statusCode: number, code: string) {
  expect(response.statusCode).toBe(statusCode);
  expect(ApiError.parse(response.json()).error).toBe(code);
}

async function logRows(matchId: string) {
  const rows = await t.db
    .selectFrom('match_events')
    .select(['seq', 'type', 'throw_id', 'success'])
    .where('match_id', '=', matchId)
    .orderBy('seq')
    .execute();
  return rows.map(({ seq, type, throw_id: throwId, success }) => [seq, type, throwId, success]);
}

async function rowCounts(): Promise<[number, number]> {
  return [await countRows(t.db, 'throws'), await countRows(t.db, 'match_events')];
}

// reviewed nie wychodzi w migawce, więc czytamy je z odtworzenia logu.
async function reviewedIds(matchId: string): Promise<string[]> {
  const store = createStore(t.db);
  const match = await store.findMatch(matchId);
  if (!match) {
    throw new Error(`Match ${matchId} is missing`);
  }
  return replayLog(match, await store.loadLog(matchId)).reviewed.map((entry) => entry.id);
}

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
  return messages;
}

describe('confident camera hits in Snajper', () => {
  it('counts a hit on the field as a hit and stores the decision with the throw id, without a throw entry', async () => {
    const id = await sniper();
    const { throw: record, events, state } = await hitOk(id, [20, 2]);
    expect(record).toMatchObject({ matchId: id, source: 'camera-1', segment: 20, multiplier: 2 });
    expect(events.map((event) => event.type)).toEqual(['sniper_hit', 'sniper_target_started']);
    expect(state.sniper).toMatchObject({
      targetIndex: 1,
      currentDarts: 0,
      players: [{ playerId: anna, results: [{ hit: true, darts: 1 }] }],
    });
    expect(state).toMatchObject({ awaitingReview: false, lastTurnThrows: [], eventSeq: 1 });
    expect(await logRows(id)).toEqual([[1, 'sniper_dart', record.id, 1]]);
    expect(await countRows(t.db, 'throws')).toBe(1);
    expect(await getMatch(t.app, id)).toEqual(state);
    expect(await reviewedIds(id)).toEqual([record.id]);
  });

  it.each([
    ['another segment', [20, 1] as Dart],
    ['another double', [6, 2] as Dart],
    ['another multiplier', [20, 3] as Dart],
    ['a miss', [0, 0] as Dart],
  ])('counts %s as a miss', async (_name, dart) => {
    const id = await sniper();
    const { throw: record, events, state } = await hitOk(id, dart);
    expect(events.map((event) => event.type)).toEqual(['sniper_missed']);
    expect(state.sniper).toMatchObject({ targetIndex: 0, currentDarts: 1, players: [{ results: [] }] });
    expect(await logRows(id)).toEqual([[1, 'sniper_dart', record.id, 0]]);
  });

  it('hits 25 only with the Outer Bull and Bull only with the Bull', async () => {
    const id = await sniper([anna], [OUTER_BULL, BULL]);
    expect((await hitOk(id, [25, 2])).state.sniper).toMatchObject({ targetIndex: 0, currentDarts: 1 });
    expect((await hitOk(id, [25, 1])).state.sniper).toMatchObject({ targetIndex: 1, currentDarts: 0 });
    expect((await hitOk(id, [25, 1])).state.sniper).toMatchObject({ targetIndex: 1, currentDarts: 1 });
    const { state } = await hitOk(id, [25, 2]);
    expect(state.status).toBe('finished');
    expect(state.sniper?.players[0]?.results).toEqual([
      { hit: true, darts: 2 },
      { hit: true, darts: 2 },
    ]);
  });

  it('sends throw_registered, the Snajper events and state_updated in this order', async () => {
    const id = await sniper();
    const messages = await subscribe(id);
    const { throw: record } = await hitOk(id, [20, 2]);
    await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(5));
    const live = messages.slice(1).map((message) => LiveMessage.parse(message));
    expect(live.map((message) => message.type)).toEqual(['throw_registered', 'sniper_hit', 'sniper_target_started', 'state_updated']);
    expect(live[0]).toMatchObject({ throw: { id: record.id }, eventSeq: 1 });
  });

  it('answers 409 match_finished after the last field and stores nothing', async () => {
    const id = await sniper();
    await hitOk(id, [20, 2]);
    await hitOk(id, [25, 2]);
    const counts = await rowCounts();
    expectError(await postThrow(t.app, id, cameraHit(id, [20, 2])), 409, 'match_finished');
    expectError(await postThrow(t.app, id, cameraHit(id, [20, 2], { confidence: LOW })), 409, 'match_finished');
    expect(await rowCounts()).toEqual(counts);
  });

  it('answers 409 match_abandoned on an abandoned game and stores nothing', async () => {
    const id = await sniper([anna, bartek]);
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    const counts = await rowCounts();
    expectError(await postThrow(t.app, id, cameraHit(id, [20, 2])), 409, 'match_abandoned');
    expectError(await postThrow(t.app, id, cameraHit(id, [20, 2], { confidence: LOW })), 409, 'match_abandoned');
    expect(await rowCounts()).toEqual(counts);
  });

  it('still answers 409 throws_not_allowed for flag and rest-miss', async () => {
    const id = await sniper();
    const { throw: record } = await hitOk(id, [20, 1]);
    const counts = await rowCounts();
    expectError(await flagThrow(t.app, id, record.id), 409, 'throws_not_allowed');
    expectError(await restMiss(t.app, id, { eventId: randomUUID() }), 409, 'throws_not_allowed');
    expect(await rowCounts()).toEqual(counts);
  });
});

describe('pending camera hits in Snajper', () => {
  it('waits for review, blocks another camera hit and is confirmed by a verify with the same value', async () => {
    const id = await sniper();
    const { throw: record, events, state } = await hitOk(id, [20, 2], { confidence: LOW });
    expect(events).toEqual([]);
    expect(state.sniper).toMatchObject({ targetIndex: 0, currentDarts: 0 });
    expect(state.awaitingReview).toBe(true);
    expect(state.lastTurnThrows).toEqual([
      expect.objectContaining({ id: record.id, status: 'pending', scoring: 'waiting', value: { segment: 20, multiplier: 2 } }),
    ]);
    expect(state.lastTurnThrows[0]?.review).toMatchObject({ reason: 'low_confidence', flaggedBy: 'system', resolved: null });
    expect(await getMatch(t.app, id)).toEqual(state);
    const queue = ReviewQueue.parse((await reviewQueue(t.app, id)).json());
    expect(queue.throws.map((entry) => entry.id)).toEqual([record.id]);

    const counts = await rowCounts();
    expectError(await postThrow(t.app, id, cameraHit(id, [20, 2])), 409, 'turn_pending');
    expect(await rowCounts()).toEqual(counts);

    const verified = await verifyOk(id, record.id, [20, 2]);
    expect(verified.events.map((event) => event.type)).toEqual(['sniper_hit', 'sniper_target_started']);
    expect(verified.throw).toMatchObject({ id: record.id, status: 'confirmed', scoring: 'counted', value: { segment: 20, multiplier: 2 } });
    expect(verified.state).toMatchObject({ awaitingReview: false, lastTurnThrows: [], sniper: { targetIndex: 1 } });
    expect(verified.state.sniper?.players[0]?.results).toEqual([{ hit: true, darts: 1 }]);
    expect(await logRows(id)).toEqual([
      [1, 'throw_flagged', record.id, null],
      [2, 'throw_verified', record.id, null],
      [3, 'sniper_dart', record.id, 1],
    ]);
    expect(await getMatch(t.app, id)).toEqual(verified.state);
    expect(ReviewQueue.parse((await reviewQueue(t.app, id)).json()).throws).toEqual([]);
    expect(await reviewedIds(id)).toEqual([record.id]);

    expectError(await verifyThrow(t.app, id, record.id, [20, 2]), 409, 'throw_not_pending');
  });

  it('records the corrected decision when the verify changes the value', async () => {
    const id = await sniper();
    const missRead = (await hitOk(id, [20, 1], { confidence: LOW })).throw;
    const corrected = await verifyOk(id, missRead.id, [20, 2]);
    expect(corrected.throw).toMatchObject({ reading: { segment: 20, multiplier: 1 }, value: { segment: 20, multiplier: 2 } });
    expect(corrected.throw.review?.resolved).toMatchObject({ segment: 20, multiplier: 2, by: 'player' });
    expect(corrected.state.sniper).toMatchObject({ targetIndex: 1, currentDarts: 0 });

    const hitRead = (await hitOk(id, [25, 2], { confidence: LOW })).throw;
    const missed = await verifyOk(id, hitRead.id, [25, 1]);
    expect(missed.events.map((event) => event.type)).toEqual(['sniper_missed']);
    expect(missed.state.sniper).toMatchObject({ targetIndex: 1, currentDarts: 1 });
    expect((await logRows(id)).slice(-2)).toEqual([
      [5, 'throw_verified', hitRead.id, null],
      [6, 'sniper_dart', hitRead.id, 0],
    ]);
    expect(await getMatch(t.app, id)).toEqual(missed.state);
  });

  it('sends throw_registered, throw_flagged and state_updated for a pending hit', async () => {
    const id = await sniper();
    const messages = await subscribe(id);
    await hitOk(id, [20, 2], { confidence: LOW });
    await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(4));
    expect(messages.slice(1).map((message) => LiveMessage.parse(message).type)).toEqual([
      'throw_registered',
      'throw_flagged',
      'state_updated',
    ]);
  });

  it('answers 409 throw_not_pending for a confirmed camera throw and 404 for an unknown one', async () => {
    const id = await sniper();
    const { throw: record } = await hitOk(id, [20, 1]);
    const counts = await rowCounts();
    expectError(await verifyThrow(t.app, id, record.id, [20, 2]), 409, 'throw_not_pending');
    expectError(await verifyThrow(t.app, id, 'nope', [20, 2]), 404, 'not_found');
    expect(await rowCounts()).toEqual(counts);
  });

  it('checks expectedSeq and abandonment before a verify', async () => {
    const id = await sniper([anna, bartek]);
    const { throw: record } = await hitOk(id, [20, 2], { confidence: LOW });
    expectError(await verifyThrow(t.app, id, record.id, [20, 2], { expectedSeq: 0 }), 409, 'stale_state');
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    expectError(await verifyThrow(t.app, id, record.id, [20, 2]), 409, 'match_abandoned');
    expect((await resume(t.app, id)).statusCode).toBe(200);
    expect((await verifyOk(id, record.id, [20, 2])).state.currentPlayerId).toBe(bartek);
  });
});

describe('manual entry wins over a pending camera hit', () => {
  it('discards the pending hit before a manual dart', async () => {
    const id = await sniper();
    const { throw: record } = await hitOk(id, [20, 1], { confidence: LOW });
    const response = await sniperDart(t.app, id, true, { expectedSeq: 1 });
    expect(response.statusCode).toBe(201);
    const state = MatchSnapshot.parse(response.json());
    expect(state).toMatchObject({ awaitingReview: false, lastTurnThrows: [], eventSeq: 3, sniper: { targetIndex: 1 } });
    expect(state.sniper?.players[0]?.results).toEqual([{ hit: true, darts: 1 }]);
    expect(await logRows(id)).toEqual([
      [1, 'throw_flagged', record.id, null],
      [2, 'undo', record.id, null],
      [3, 'sniper_dart', null, 1],
    ]);
    expect(await getMatch(t.app, id)).toEqual(state);
    expect(ReviewQueue.parse((await reviewQueue(t.app, id)).json()).throws).toEqual([]);
    expect(await reviewedIds(id)).toEqual([]);
    expectError(await verifyThrow(t.app, id, record.id, [20, 2]), 409, 'throw_not_pending');
  });

  it('discards the pending hit before a skip and sends throw_undone first', async () => {
    const id = await sniper();
    const { throw: record } = await hitOk(id, [20, 2], { confidence: LOW });
    const messages = await subscribe(id);
    const response = await sniperSkip(t.app, id);
    expect(response.statusCode).toBe(201);
    expect(MatchSnapshot.parse(response.json()).sniper?.players[0]?.results).toEqual([{ hit: false, darts: 0 }]);
    expect(await logRows(id)).toEqual([
      [1, 'throw_flagged', record.id, null],
      [2, 'undo', record.id, null],
      [3, 'sniper_skipped', null, null],
    ]);
    await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(5));
    const live = messages.slice(1).map((message) => LiveMessage.parse(message));
    expect(live.map((message) => message.type)).toEqual(['throw_undone', 'sniper_skipped', 'sniper_target_started', 'state_updated']);
    expect(live[0]).toMatchObject({ throwId: record.id, eventSeq: 2 });
  });

  it('writes nothing when expectedSeq is stale', async () => {
    const id = await sniper();
    await hitOk(id, [20, 2], { confidence: LOW });
    const counts = await rowCounts();
    expectError(await sniperDart(t.app, id, true, { expectedSeq: 0 }), 409, 'stale_state');
    expect(await rowCounts()).toEqual(counts);
  });

  it('discards the pending hit on Cofnij and leaves the steps unchanged', async () => {
    const id = await sniper();
    await sniperDart(t.app, id, false);
    const { throw: record } = await hitOk(id, [20, 2], { confidence: LOW });
    const messages = await subscribe(id);
    const { undoneThrowId, state } = await undoOk(id);
    expect(undoneThrowId).toBe(record.id);
    expect(state).toMatchObject({ awaitingReview: false, lastTurnThrows: [], sniper: { targetIndex: 0, currentDarts: 1 } });
    expect(await logRows(id)).toEqual([
      [1, 'sniper_dart', null, 0],
      [2, 'throw_flagged', record.id, null],
      [3, 'undo', record.id, null],
    ]);
    await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(3));
    expect(messages.slice(1).map((message) => LiveMessage.parse(message).type)).toEqual(['throw_undone', 'state_updated']);
    expect(await getMatch(t.app, id)).toEqual(state);

    expect((await undoOk(id)).undoneThrowId).toBeNull();
    expect((await getMatch(t.app, id)).sniper?.currentDarts).toBe(0);
  });
});

describe('reorder and camera hits in Snajper', () => {
  it('answers 409 turn_pending while a camera hit waits, keeps the hit pending and locks every movable flag', async () => {
    const id = await sniper([anna, bartek], [D20, D6, BULL]);
    const { throw: record, state } = await hitOk(id, [20, 2], { confidence: LOW });
    expect(state.sniper).toMatchObject({ movablePlayers: [false, false], movableTargets: [false, false, false] });
    expect(await getMatch(t.app, id)).toEqual(state);

    const counts = await rowCounts();
    expectError(await sniperOrder(t.app, id, { playerIds: [bartek, anna] }), 409, 'turn_pending');
    expectError(await sniperOrder(t.app, id, { targets: [D20, BULL, D6] }), 409, 'turn_pending');
    expect(await rowCounts()).toEqual(counts);
    const after = await getMatch(t.app, id);
    expect(after).toEqual(state);
    expect(after.lastTurnThrows).toEqual([expect.objectContaining({ id: record.id, status: 'pending' })]);

    const verified = await verifyOk(id, record.id, [20, 2]);
    expect(verified.state.sniper).toMatchObject({ movablePlayers: [false, true], movableTargets: [false, true, true] });
  });

  it('checks stale_state and match_abandoned before turn_pending', async () => {
    const id = await sniper([anna, bartek]);
    await hitOk(id, [20, 2], { confidence: LOW });
    expectError(await sniperOrder(t.app, id, { playerIds: [bartek, anna], expectedSeq: 0 }), 409, 'stale_state');
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    expectError(await sniperOrder(t.app, id, { playerIds: [bartek, anna] }), 409, 'match_abandoned');
  });

  it('judges a camera hit and a verify against the current field after a target reorder', async () => {
    const id = await sniper([anna], [D20, D6, BULL]);
    expect((await sniperOrder(t.app, id, { targets: [BULL, D6, D20] })).statusCode).toBe(201);
    const missed = await hitOk(id, [20, 2]);
    expect(missed.events.map((event) => event.type)).toEqual(['sniper_missed']);
    const hit = await hitOk(id, [25, 2]);
    expect(hit.events).toEqual([
      { type: 'sniper_hit', playerId: anna, targetIndex: 0, darts: 2 },
      { type: 'sniper_target_started', targetIndex: 1, target: D6 },
    ]);

    expect((await sniperOrder(t.app, id, { targets: [BULL, D20, D6] })).statusCode).toBe(201);
    const { throw: record } = await hitOk(id, [20, 2], { confidence: LOW });
    const verified = await verifyOk(id, record.id, [20, 2]);
    expect(verified.events).toEqual([
      { type: 'sniper_hit', playerId: anna, targetIndex: 1, darts: 1 },
      { type: 'sniper_target_started', targetIndex: 2, target: D6 },
    ]);
    expect(verified.state.sniper?.targets).toEqual([BULL, D20, D6]);
  });
});

describe('undo of a camera step', () => {
  it('pops the step, returns its throw id and drops the throw from reviewed', async () => {
    const id = await sniper();
    const { throw: record } = await hitOk(id, [20, 1]);
    expect(await reviewedIds(id)).toEqual([record.id]);
    const { undoneThrowId, state } = await undoOk(id);
    expect(undoneThrowId).toBe(record.id);
    expect(state.sniper).toMatchObject({ targetIndex: 0, currentDarts: 0 });
    expect(await reviewedIds(id)).toEqual([]);
    expect(await getMatch(t.app, id)).toEqual(state);
  });

  it('pops a verified step and the throw stays confirmed until then', async () => {
    const id = await sniper();
    const { throw: record } = await hitOk(id, [20, 2], { confidence: LOW });
    await verifyOk(id, record.id, [20, 2]);
    const { undoneThrowId, state } = await undoOk(id);
    expect(undoneThrowId).toBe(record.id);
    expect(state).toMatchObject({ awaitingReview: false, lastTurnThrows: [], sniper: { targetIndex: 0, currentDarts: 0 } });
    expect(await reviewedIds(id)).toEqual([]);
    expectError(await verifyThrow(t.app, id, record.id, [20, 2]), 409, 'throw_not_pending');
  });
});

describe('a repeated eventId in Snajper', () => {
  async function repeatOk(matchId: string, hit: HitEvent): Promise<void> {
    const counts = await rowCounts();
    const response = await postThrow(t.app, matchId, hit);
    expect(response.statusCode).toBe(200);
    expect(ThrowResult.parse(response.json()).events).toEqual([]);
    expect(await rowCounts()).toEqual(counts);
  }

  it('answers 200 and adds no row for a confirmed, a pending, a discarded hit and after the game end', async () => {
    const id = await sniper();
    const confirmed = cameraHit(id, [20, 1]);
    expect((await postThrow(t.app, id, confirmed)).statusCode).toBe(201);
    await repeatOk(id, confirmed);

    const pending = cameraHit(id, [20, 2], { confidence: LOW });
    expect((await postThrow(t.app, id, pending)).statusCode).toBe(201);
    await repeatOk(id, pending);

    await undoOk(id);
    await repeatOk(id, pending);

    await hitOk(id, [20, 2]);
    await hitOk(id, [25, 2]);
    expect((await getMatch(t.app, id)).status).toBe('finished');
    await repeatOk(id, confirmed);
    await repeatOk(id, pending);
  });

  it('answers 409 event_id_conflict for the same eventId with another segment', async () => {
    const id = await sniper();
    const hit = cameraHit(id, [20, 1]);
    expect((await postThrow(t.app, id, hit)).statusCode).toBe(201);
    const counts = await rowCounts();
    expectError(await postThrow(t.app, id, { ...hit, segment: 5 }), 409, 'event_id_conflict');
    expect(await rowCounts()).toEqual(counts);
  });
});

describe('a paired phone in Snajper', () => {
  type App = TestApp['app'];

  async function pairCamera(app: App): Promise<PairCameraResponse> {
    const { code } = CameraPairingCode.parse((await app.inject({ method: 'POST', url: '/cameras/pairing' })).json());
    const response = await app.inject({ method: 'POST', url: '/cameras/pair', payload: { code } });
    expect(response.statusCode).toBe(201);
    return PairCameraResponse.parse(response.json());
  }

  it('finds the game as its active match and posts a hit with its token', async () => {
    const { token, camera } = await pairCamera(t.app);
    const headers = { authorization: `Bearer ${token}` };
    const id = await sniper();
    const active = await t.app.inject({ method: 'GET', url: `/cameras/${camera.id}/active-match`, headers });
    expect(active.statusCode).toBe(200);
    expect(CameraActiveMatch.parse(active.json())).toEqual({ match: { id }, liveHits: true });

    const hit = hitEvent(id, [20, 2], { source: phoneHitSource(camera.id) });
    const response = await t.app.inject({ method: 'POST', url: `/matches/${id}/throws`, headers, payload: hit });
    expect(response.statusCode).toBe(201);
    expect(ThrowResult.parse(response.json()).state.sniper?.targetIndex).toBe(1);
  });
});

describe('Snajper camera games and stats', () => {
  it('leave the player stats, rankings and head-to-head unchanged', async () => {
    async function statsSnapshot() {
      const urls = [
        ...[anna, bartek].flatMap((player) =>
          ['all', 'match', 'casual', 'practice'].map((type) => `/players/${player}/stats?type=${type}`),
        ),
        ...['all', 'match', 'practice'].map((type) => `/stats/rankings?type=${type}`),
        `/players/${anna}/head-to-head/${bartek}`,
      ];
      const responses = await Promise.all(urls.map((url) => t.app.inject({ method: 'GET', url })));
      for (const response of responses) {
        expect(response.statusCode).toBe(200);
      }
      return responses.map((response) => response.json<unknown>());
    }

    const match = await createGame(t.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    await throwDarts(t.app, match.id, LEG_301);
    const before = await statsSnapshot();

    const id = await sniper([anna, bartek]);
    await hitOk(id, [20, 1]);
    await hitOk(id, [20, 2]);
    const { throw: pending } = await hitOk(id, [20, 2], { confidence: LOW });
    await verifyOk(id, pending.id, [20, 2]);
    await hitOk(id, [25, 2]);
    const { state } = await hitOk(id, [25, 2]);
    expect(state.status).toBe('finished');
    expect(state.sniper?.ranking.map(({ playerId, place }) => [playerId, place])).toEqual([
      [bartek, 1],
      [anna, 2],
    ]);
    expect(await statsSnapshot()).toEqual(before);
  });
});
