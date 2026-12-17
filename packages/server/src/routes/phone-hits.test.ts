import { randomUUID } from 'node:crypto';
import {
  ApiError,
  Camera,
  CameraActiveMatch,
  CameraPairingCode,
  MatchSnapshot,
  PairCameraResponse,
  phoneHitSource,
  ReviewQueue,
  ThrowResult,
  type HitEvent,
} from '@autoscore/schema';
import { afterEach, describe, expect, it } from 'vitest';
import {
  backdateMatch,
  countRows,
  createGame,
  createPlayers,
  flagThrow,
  getMatch,
  hitEvent,
  setup,
  undo,
  verifyThrow,
  type Dart,
  type TestApp,
} from '../test-helpers.js';

type App = TestApp['app'];

const PHOTO_ID = '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69';
const TIP = { x: 212.5, y: 140 };
const CANDIDATES = [
  { segment: 20, multiplier: 3 as const, probability: 0.55 },
  { segment: 5, multiplier: 3 as const, probability: 0.3 },
];

let t: TestApp | null = null;
afterEach(async () => {
  await t?.close();
  t = null;
});

async function start(): Promise<App> {
  t = await setup();
  return t.app;
}

function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

function errorCode(response: { json(): unknown }): string {
  return ApiError.parse(response.json()).error;
}

async function pairCamera(app: App): Promise<PairCameraResponse> {
  const { code } = CameraPairingCode.parse((await app.inject({ method: 'POST', url: '/cameras/pairing' })).json());
  const response = await app.inject({ method: 'POST', url: '/cameras/pair', payload: { code } });
  expect(response.statusCode).toBe(201);
  return PairCameraResponse.parse(response.json());
}

async function newMatch(app: App, playerIds?: string[]): Promise<string> {
  return (await createGame(app, { type: 'match', playerIds: playerIds ?? (await createPlayers(app, 2)), startingScore: 301 })).id;
}

// Trafienie, jakie wysyła telefon: własne źródło, zdjęcie lotki i odczyt detektora z kandydatami i czubkiem.
function phoneHit(cameraId: string, matchId: string, dart: Dart, overrides: Partial<HitEvent> = {}): HitEvent {
  return hitEvent(matchId, dart, {
    source: phoneHitSource(cameraId),
    confidence: 0.9,
    photoId: PHOTO_ID,
    review: { reason: 'low_confidence', candidates: CANDIDATES, tip: TIP },
    ...overrides,
  });
}

function postAsCamera(app: App, token: string, matchId: string, payload: object) {
  return app.inject({ method: 'POST', url: `/matches/${matchId}/throws`, headers: bearer(token), payload });
}

function setLiveHits(app: App, cameraId: string, liveHits: boolean) {
  return app.inject({ method: 'PATCH', url: `/cameras/${cameraId}`, payload: { liveHits } });
}

async function queueOf(app: App, matchId: string): Promise<ReviewQueue> {
  return ReviewQueue.parse((await app.inject({ method: 'GET', url: `/matches/${matchId}/review-queue` })).json());
}

describe('camera hits on POST /matches/:id/throws', () => {
  it('stores a hit to the active match with the phone source and the photo id', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const hit = phoneHit(camera.id, matchId, [20, 3]);

    const response = await postAsCamera(app, token, matchId, hit);
    expect(response.statusCode).toBe(201);
    const stored = ThrowResult.parse(response.json()).throw;
    expect(stored).toMatchObject({ source: `phone-${camera.id}`, photoId: PHOTO_ID, segment: 20, multiplier: 3 });
    const state = await getMatch(app, matchId);
    expect(state.currentDarts).toEqual([{ segment: 20, multiplier: 3 }]);
    expect(state.lastTurnThrows[0]).toMatchObject({ id: stored.id, photoId: PHOTO_ID, status: 'confirmed', review: null });
  });

  it('gives 403 camera_forbidden for a match that is not the active one and stores nothing', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const playerIds = await createPlayers(app, 2);
    const older = await newMatch(app, playerIds);
    await backdateMatch(t!.db, older, Date.now() - 60_000);
    await newMatch(app, playerIds);

    const response = await postAsCamera(app, token, older, phoneHit(camera.id, older, [20, 1]));
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('camera_forbidden');
    expect(await countRows(t!.db, 'throws')).toBe(0);
  });

  it('gives 403 camera_forbidden for a Finisher game, which is never the active match, and stores nothing', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const playerIds = await createPlayers(app, 2);
    const { id } = await createGame(app, { type: 'practice', practiceMode: 'finisher', playerIds, finisherTargets: [121, 40] });

    const response = await postAsCamera(app, token, id, phoneHit(camera.id, id, [20, 1]));
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('camera_forbidden');
    expect(await countRows(t!.db, 'throws')).toBe(0);
    expect(await countRows(t!.db, 'match_events')).toBe(0);
  });

  it.each([
    ['the keypad source', () => 'keypad'],
    ['the source of another camera', () => phoneHitSource('fedcba9876543210')],
  ])('gives 400 source_mismatch for %s and stores nothing', async (_name, source) => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const response = await postAsCamera(app, token, matchId, phoneHit(camera.id, matchId, [20, 1], { source: source() }));
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('source_mismatch');
    expect(await countRows(t!.db, 'throws')).toBe(0);
  });

  it('gives 400 invalid_request for a body that is not a hit, before the source and the switch', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    expect((await setLiveHits(app, camera.id, false)).statusCode).toBe(200);
    const response = await postAsCamera(app, token, matchId, { ...phoneHit(camera.id, matchId, [20, 1]), source: 'keypad', photoId: 'x' });
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('invalid_request');
    expect(await countRows(t!.db, 'throws')).toBe(0);
  });

  it('gives 409 camera_hits_off while the switch is off and takes hits again once it is back on', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    expect((await setLiveHits(app, camera.id, false)).statusCode).toBe(200);

    const hit = phoneHit(camera.id, matchId, [20, 1]);
    const off = await postAsCamera(app, token, matchId, hit);
    expect(off.statusCode).toBe(409);
    expect(errorCode(off)).toBe('camera_hits_off');
    expect(await countRows(t!.db, 'throws')).toBe(0);

    // Laptop wpisuje rzuty jak dotąd, także z wyłączonym przełącznikiem.
    expect((await app.inject({ method: 'POST', url: `/matches/${matchId}/throws`, payload: hitEvent(matchId, [1, 1]) })).statusCode).toBe(
      201,
    );

    expect((await setLiveHits(app, camera.id, true)).statusCode).toBe(200);
    expect((await postAsCamera(app, token, matchId, { ...hit, sequence: 1 })).statusCode).toBe(201);
    expect(await countRows(t!.db, 'throws')).toBe(2);
  });

  it('shows the switch in GET /cameras and in the active match of the phone', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const activeMatch = async () =>
      CameraActiveMatch.parse(
        (await app.inject({ method: 'GET', url: `/cameras/${camera.id}/active-match`, headers: bearer(token) })).json(),
      );
    const cameras = async () => Camera.array().parse((await app.inject({ method: 'GET', url: '/cameras' })).json());

    expect(await activeMatch()).toEqual({ match: { id: matchId }, liveHits: true });
    const off = await setLiveHits(app, camera.id, false);
    expect(Camera.parse(off.json())).toEqual({ ...camera, liveHits: false });
    expect(await cameras()).toEqual([{ ...camera, liveHits: false }]);
    expect(await activeMatch()).toEqual({ match: { id: matchId }, liveHits: false });
    await setLiveHits(app, camera.id, true);
    expect(await activeMatch()).toEqual({ match: { id: matchId }, liveHits: true });
  });

  it('gives 409 event_id_conflict for the same event id with another photo id', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const hit = phoneHit(camera.id, matchId, [20, 1]);
    expect((await postAsCamera(app, token, matchId, hit)).statusCode).toBe(201);
    expect((await postAsCamera(app, token, matchId, hit)).statusCode).toBe(200);
    const other = await postAsCamera(app, token, matchId, { ...hit, photoId: randomUUID() });
    expect(other.statusCode).toBe(409);
    expect(errorCode(other)).toBe('event_id_conflict');
    const withoutPhoto = Object.fromEntries(Object.entries(hit).filter(([key]) => key !== 'photoId'));
    expect((await postAsCamera(app, token, matchId, withoutPhoto)).statusCode).toBe(409);
    expect(await countRows(t!.db, 'throws')).toBe(1);
  });
});

describe('manual entry wins', () => {
  it('keeps the value of the player after a retry of a verified camera hit', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const hit = phoneHit(camera.id, matchId, [20, 3], { confidence: 0.4 });
    const posted = await postAsCamera(app, token, matchId, hit);
    expect(posted.statusCode).toBe(201);
    const throwId = ThrowResult.parse(posted.json()).throw.id;
    expect((await verifyThrow(app, matchId, throwId, [5, 3])).statusCode).toBe(200);

    const retry = await postAsCamera(app, token, matchId, hit);
    expect(retry.statusCode).toBe(200);
    expect(ThrowResult.parse(retry.json()).events).toEqual([]);
    const state = MatchSnapshot.parse(await getMatch(app, matchId));
    expect(state.currentDarts).toEqual([{ segment: 5, multiplier: 3 }]);
    expect(state.lastTurnThrows[0]).toMatchObject({ value: { segment: 5, multiplier: 3 }, status: 'confirmed' });
    expect(state.lastTurnThrows[0]?.review?.resolved).toMatchObject({ segment: 5, multiplier: 3, by: 'player' });
    expect(await countRows(t!.db, 'throws')).toBe(1);
  });

  it('does not bring back a camera hit the laptop undid', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const hit = phoneHit(camera.id, matchId, [20, 3]);
    expect((await postAsCamera(app, token, matchId, hit)).statusCode).toBe(201);
    expect((await undo(app, matchId)).statusCode).toBe(200);

    const retry = await postAsCamera(app, token, matchId, hit);
    expect(retry.statusCode).toBe(200);
    const state = await getMatch(app, matchId);
    expect(state.currentDarts).toEqual([]);
    expect(state.players.map((player) => player.remaining)).toEqual([301, 301]);
    expect(await countRows(t!.db, 'throws')).toBe(1);
  });
});

describe('uncertain camera hits', () => {
  it('makes a hit below the threshold pending with the reason of the detector', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const hit = phoneHit(camera.id, matchId, [20, 3], {
      confidence: 0.5,
      review: { reason: 'near_wire', candidates: CANDIDATES, tip: TIP },
    });
    expect((await postAsCamera(app, token, matchId, hit)).statusCode).toBe(201);

    const [pending] = (await queueOf(app, matchId)).throws;
    expect(pending).toMatchObject({
      status: 'pending',
      photoId: PHOTO_ID,
      review: { reason: 'near_wire', flaggedBy: 'system', candidates: CANDIDATES, tip: TIP, resolved: null },
    });
  });

  it('makes a hit without a read pending with no candidates', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const hit = phoneHit(camera.id, matchId, [0, 0], { confidence: 0, review: { reason: 'low_confidence', candidates: [] } });
    expect((await postAsCamera(app, token, matchId, hit)).statusCode).toBe(201);
    const [pending] = (await queueOf(app, matchId)).throws;
    expect(pending).toMatchObject({ status: 'pending', confidence: 0, review: { reason: 'low_confidence', candidates: [] } });
    expect(pending?.review).not.toHaveProperty('tip');
  });

  it('keeps the candidates and the tip of a confident camera hit in a later manual flag', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const posted = await postAsCamera(app, token, matchId, phoneHit(camera.id, matchId, [20, 3]));
    const throwId = ThrowResult.parse(posted.json()).throw.id;
    expect((await getMatch(app, matchId)).lastTurnThrows[0]).toMatchObject({ status: 'confirmed', review: null });

    expect((await flagThrow(app, matchId, throwId)).statusCode).toBe(200);
    const [flagged] = (await queueOf(app, matchId)).throws;
    expect(flagged).toMatchObject({
      id: throwId,
      status: 'pending',
      photoId: PHOTO_ID,
      review: { reason: 'manual', flaggedBy: 'player', candidates: CANDIDATES, tip: TIP, resolved: null },
    });
  });
});
