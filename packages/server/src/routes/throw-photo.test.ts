import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ApiError,
  CameraPairingCode,
  PairCameraResponse,
  phoneHitSource,
  ThrowResult,
  type CameraCalibration,
  type HitEvent,
} from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PhotoOptions } from '../camera-photo-service.js';
import { backdateMatch, createGame, createPlayers, hitEvent, setup, type TestApp } from '../test-helpers.js';

type App = TestApp['app'];

const CROP: CameraCalibration = {
  imageWidth: 400,
  imageHeight: 300,
  points: [
    { x: 180, y: 20 },
    { x: 370, y: 140 },
    { x: 210, y: 280 },
    { x: 30, y: 160 },
  ],
};

let t: TestApp | null = null;
let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'autoscore-throw-photo-'));
});

afterEach(async () => {
  await t?.close();
  t = null;
  await rm(dir, { recursive: true, force: true });
});

async function start(photos: Partial<PhotoOptions> | null = {}): Promise<App> {
  t = await setup({ photos: photos === null ? null : { dir, maxBytes: 1024 * 1024, ...photos } });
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

// Najmniejszy JPEG, który czyta jpegSize: SOI, SOF0 z rozmiarem, EOI.
function jpeg(width: number, height: number): Buffer {
  const sof = [
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 0xff,
    width >> 8,
    width & 0xff,
    0x03,
    1,
    0x22,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  ];
  return Buffer.from([0xff, 0xd8, ...sof, 0xff, 0xd9]);
}

const JPEG = jpeg(CROP.imageWidth, CROP.imageHeight);

async function uploadPhoto(app: App, cameraId: string, matchId: string, photoId = randomUUID()): Promise<string> {
  const response = await app.inject({
    method: 'POST',
    url: `/cameras/${cameraId}/photos`,
    payload: { photoId, matchId, series: 1, dart: 1, takenAt: new Date().toISOString(), calibration: CROP, image: JPEG.toString('base64') },
  });
  expect(response.statusCode).toBe(201);
  return photoId;
}

async function postHit(app: App, matchId: string, overrides: Partial<HitEvent>): Promise<string> {
  const response = await app.inject({ method: 'POST', url: `/matches/${matchId}/throws`, payload: hitEvent(matchId, [20, 3], overrides) });
  expect(response.statusCode).toBe(201);
  return ThrowResult.parse(response.json()).throw.id;
}

function getPhoto(app: App, matchId: string, throwId: string, headers: Record<string, string> = {}) {
  return app.inject({ method: 'GET', url: `/matches/${matchId}/throws/${throwId}/photo`, headers });
}

function expectNotFound(response: Awaited<ReturnType<typeof getPhoto>>): void {
  expect(response.statusCode).toBe(404);
  expect(errorCode(response)).toBe('not_found');
}

// Gra z jedną rzutką telefonu i zdjęciem tej lotki na serwerze.
async function photographedThrow(app: App, playerIds?: string[]) {
  const camera = await pairCamera(app);
  const players = playerIds ?? (await createPlayers(app, 2));
  const matchId = (await createGame(app, { type: 'match', playerIds: players, startingScore: 301 })).id;
  const photoId = await uploadPhoto(app, camera.camera.id, matchId);
  const throwId = await postHit(app, matchId, { source: phoneHitSource(camera.camera.id), photoId });
  return { camera, matchId, photoId, throwId, players };
}

describe('GET /matches/:id/throws/:throwId/photo', () => {
  it('sends the JPEG to the app token with a private cache header', async () => {
    const app = await start();
    const { matchId, throwId } = await photographedThrow(app);
    const response = await getPhoto(app, matchId, throwId);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('image/jpeg');
    expect(response.headers['cache-control']).toBe('private, max-age=3600');
    expect(response.rawPayload).toEqual(JPEG);
  });

  it('sends the JPEG to the camera token of the active match', async () => {
    const app = await start();
    const { camera, matchId, throwId } = await photographedThrow(app);
    const response = await getPhoto(app, matchId, throwId, bearer(camera.token));
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('image/jpeg');
    expect(response.rawPayload).toEqual(JPEG);
  });

  it('gives 403 camera_forbidden to a camera token for a match that is not the active one', async () => {
    const app = await start();
    const { camera, matchId, throwId, players } = await photographedThrow(app);
    await backdateMatch(t!.db, matchId, Date.now() - 60_000);
    await createGame(app, { type: 'match', playerIds: players, startingScore: 301 });
    const response = await getPhoto(app, matchId, throwId, bearer(camera.token));
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('camera_forbidden');
    expect((await getPhoto(app, matchId, throwId)).statusCode).toBe(200);
  });

  it('gives 404 for an unknown match and an unknown throw', async () => {
    const app = await start();
    const { matchId, throwId } = await photographedThrow(app);
    expectNotFound(await getPhoto(app, 'nie-ma', throwId));
    expectNotFound(await getPhoto(app, matchId, 'nie-ma'));
  });

  it('gives 404 for a throw without a photo id', async () => {
    const app = await start();
    const { matchId } = await photographedThrow(app);
    const keypad = await postHit(app, matchId, { sequence: 1 });
    expectNotFound(await getPhoto(app, matchId, keypad));
  });

  it('gives 404 while the photo has not arrived and 200 once it does', async () => {
    const app = await start();
    const { camera, matchId } = await photographedThrow(app);
    const photoId = randomUUID();
    const throwId = await postHit(app, matchId, { source: phoneHitSource(camera.camera.id), photoId, sequence: 1 });
    expectNotFound(await getPhoto(app, matchId, throwId));
    await uploadPhoto(app, camera.camera.id, matchId, photoId);
    expect((await getPhoto(app, matchId, throwId)).statusCode).toBe(200);
  });

  it('gives 404 for a deleted photo', async () => {
    const app = await start();
    const { matchId, photoId, throwId } = await photographedThrow(app);
    await t!.db.updateTable('camera_photos').set({ deleted_at: new Date().toISOString() }).where('id', '=', photoId).execute();
    expectNotFound(await getPhoto(app, matchId, throwId));
  });

  it('gives 404 for a photo of another match', async () => {
    const app = await start();
    const { camera, matchId, players } = await photographedThrow(app);
    const other = (await createGame(app, { type: 'match', playerIds: players, startingScore: 301 })).id;
    const foreign = await uploadPhoto(app, camera.camera.id, other);
    const throwId = await postHit(app, matchId, { photoId: foreign, sequence: 1 });
    expectNotFound(await getPhoto(app, matchId, throwId));
  });

  it('gives 404 when the file is gone from disk', async () => {
    const app = await start();
    const { camera, matchId, photoId, throwId } = await photographedThrow(app);
    await rm(join(dir, camera.camera.id, `${photoId}.jpg`));
    expectNotFound(await getPhoto(app, matchId, throwId));
  });

  it('gives 503 photos_disabled without photo storage', async () => {
    const app = await start(null);
    const matchId = (await createGame(app, { type: 'match', playerIds: await createPlayers(app, 2), startingScore: 301 })).id;
    const throwId = await postHit(app, matchId, { photoId: randomUUID() });
    const response = await getPhoto(app, matchId, throwId);
    expect(response.statusCode).toBe(503);
    expect(errorCode(response)).toBe('photos_disabled');
  });
});
