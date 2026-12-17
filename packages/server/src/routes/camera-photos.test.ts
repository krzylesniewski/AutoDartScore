import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  ApiError,
  CAMERA_PHOTO_EXPORT_HEADER,
  CameraActiveMatch,
  CameraPairingCode,
  CameraPhoto,
  CameraPhotoExport,
  CameraPhotoExportDeletion,
  CameraPhotoSummary,
  PairCameraResponse,
  phoneHitSource,
  ThrowResult,
  type CameraCalibration,
} from '@autoscore/schema';
import { loadFixtureSessions } from '@autoscore/vision/node';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PhotoOptions } from '../camera-photo-service.js';
import { unzip } from '../camera-photos/test-unzip.js';
import {
  abandon,
  createGame,
  createPlayer,
  D,
  endPractice,
  getMatch,
  hitEvent,
  LEG_301,
  MISS,
  S,
  setup,
  T,
  throwDarts,
  undo,
  verifyThrow,
  type Dart,
  type TestApp,
} from '../test-helpers.js';

type App = TestApp['app'];

const startMs = Date.parse('2026-12-01T18:00:00.000Z');
const clock = { now: startMs };

const CROP: CameraCalibration = {
  imageWidth: 400,
  imageHeight: 300,
  points: [
    { x: 180.04, y: 20.26 },
    { x: 370.5, y: 140.25 },
    { x: 210.75, y: 280 },
    { x: 30.125, y: 160.5 },
  ],
};
const OTHER_CROP: CameraCalibration = { ...CROP, points: [{ x: 182, y: 22 }, CROP.points[1], CROP.points[2], CROP.points[3]] };

let t: TestApp | null = null;
let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'autoscore-photos-'));
});

afterEach(async () => {
  await t?.close();
  t = null;
  await rm(dir, { recursive: true, force: true });
});

async function start(photos: Partial<PhotoOptions> | null = {}): Promise<App> {
  clock.now = startMs;
  t = await setup({ now: () => clock.now, photos: photos === null ? null : { dir, maxBytes: 1024 * 1024, ...photos } });
  return t.app;
}

function errorCode(response: { json(): unknown }): string {
  return ApiError.parse(response.json()).error;
}

function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

async function pairCamera(app: App, name?: string): Promise<PairCameraResponse> {
  const issued = await app.inject({ method: 'POST', url: '/cameras/pairing' });
  const { code } = CameraPairingCode.parse(issued.json());
  const response = await app.inject({ method: 'POST', url: '/cameras/pair', payload: { code, ...(name ? { name } : {}) } });
  expect(response.statusCode).toBe(201);
  return PairCameraResponse.parse(response.json());
}

// Najmniejszy JPEG, który czyta jpegSize: SOI, SOF0 z rozmiarem, EOI. padding wydłuża plik do testów limitu.
function jpeg(width: number, height: number, padding = 0): Buffer {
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
  return Buffer.concat([Buffer.from([0xff, 0xd8, ...sof, 0xff, 0xd9]), Buffer.alloc(padding)]);
}

interface PhotoBody {
  photoId: string;
  matchId: string;
  series: number;
  dart: number;
  takenAt: string;
  calibration: CameraCalibration;
  image: string;
}

function photoBody(matchId: string, series: number, dart: number, overrides: Partial<PhotoBody> = {}): PhotoBody {
  return {
    photoId: randomUUID(),
    matchId,
    series,
    dart,
    takenAt: new Date(clock.now).toISOString(),
    calibration: CROP,
    image: jpeg(CROP.imageWidth, CROP.imageHeight).toString('base64'),
    ...overrides,
  };
}

function upload(app: App, cameraId: string, payload: object, headers: Record<string, string> = {}) {
  return app.inject({ method: 'POST', url: `/cameras/${cameraId}/photos`, payload, headers });
}

// Każde zdjęcie przychodzi sekundę po poprzednim, więc kolejność received_at jest jednoznaczna.
async function uploadOk(app: App, cameraId: string, payload: PhotoBody): Promise<CameraPhoto> {
  clock.now += 1000;
  const response = await upload(app, cameraId, payload);
  expect(response.statusCode).toBe(201);
  return CameraPhoto.parse(response.json());
}

// Seria jak z telefonu: pusta tarcza i lotki od 1 do darts.
async function series(app: App, cameraId: string, matchId: string, number: number, darts: number, calibration = CROP) {
  const ids: string[] = [];
  for (let dart = 0; dart <= darts; dart += 1) {
    ids.push((await uploadOk(app, cameraId, photoBody(matchId, number, dart, { calibration }))).id);
  }
  return ids;
}

function activeMatch(app: App, cameraId: string, headers: Record<string, string> = {}) {
  return app.inject({ method: 'GET', url: `/cameras/${cameraId}/active-match`, headers });
}

function summary(app: App, cameraId: string, headers: Record<string, string> = {}) {
  return app.inject({ method: 'GET', url: `/cameras/${cameraId}/photos`, headers });
}

function exportZip(app: App, cameraId: string, headers: Record<string, string> = {}) {
  return app.inject({ method: 'GET', url: `/cameras/${cameraId}/photos/export`, headers });
}

let players = 0;
async function newMatch(
  app: App,
  payload: (ids: string[]) => object = (ids) => ({ type: 'match', playerIds: ids, startingScore: 301, bestOf: 1 }),
) {
  players += 1;
  const ids = [(await createPlayer(app, `Anna ${players}`)).id, (await createPlayer(app, `Bartek ${players}`)).id];
  return (await createGame(app, payload(ids))).id;
}

async function checkoutPractice(app: App): Promise<string> {
  players += 1;
  const anna = await createPlayer(app, `Celina ${players}`);
  return (await createGame(app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna.id], checkoutRange: '2-50' })).id;
}

async function sniperPractice(app: App): Promise<string> {
  players += 1;
  const ewa = await createPlayer(app, `Ewa ${players}`);
  const sniperTargets = [
    { segment: 20, multiplier: 2 },
    { segment: 25, multiplier: 2 },
  ];
  return (await createGame(app, { type: 'practice', practiceMode: 'sniper', playerIds: [ewa.id], sniperTargets })).id;
}

async function finisherPractice(app: App): Promise<string> {
  players += 1;
  const filip = await createPlayer(app, `Filip ${players}`);
  return (await createGame(app, { type: 'practice', practiceMode: 'finisher', playerIds: [filip.id], finisherTargets: [121, 40] })).id;
}

function photoRows() {
  return t!.db.selectFrom('camera_photos').selectAll().orderBy('received_at').orderBy('id').execute();
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}

describe('camera token scope', () => {
  it('lets the camera token reach only its own active match and upload', async () => {
    const app = await start();
    const own = await pairCamera(app);
    const other = await pairCamera(app);
    const matchId = await newMatch(app);

    expect((await activeMatch(app, own.camera.id, bearer(own.token))).statusCode).toBe(200);
    expect((await upload(app, own.camera.id, photoBody(matchId, 1, 0), bearer(own.token))).statusCode).toBe(201);

    for (const response of [
      await activeMatch(app, other.camera.id, bearer(own.token)),
      await upload(app, other.camera.id, photoBody(matchId, 1, 0), bearer(own.token)),
    ]) {
      expect(response.statusCode).toBe(403);
      expect(errorCode(response)).toBe('camera_forbidden');
    }
  });

  it('keeps the summary and the export app-only', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    for (const response of [await summary(app, camera.id, bearer(token)), await exportZip(app, camera.id, bearer(token))]) {
      expect(response.statusCode).toBe(403);
      expect(errorCode(response)).toBe('camera_forbidden');
    }
  });

  it('gives 404 on every route for an unknown or disconnected camera with the app token', async () => {
    const app = await start();
    const matchId = await newMatch(app);
    const { camera } = await pairCamera(app);
    expect((await app.inject({ method: 'DELETE', url: `/cameras/${camera.id}` })).statusCode).toBe(204);
    for (const cameraId of ['fedcba9876543210', camera.id]) {
      for (const response of [
        await activeMatch(app, cameraId),
        await upload(app, cameraId, photoBody(matchId, 1, 0)),
        await summary(app, cameraId),
        await exportZip(app, cameraId),
      ]) {
        expect(response.statusCode).toBe(404);
        expect(errorCode(response)).toBe('not_found');
      }
    }
    expect(await photoRows()).toEqual([]);
  });
});

describe('GET /cameras/:cameraId/active-match', () => {
  it('has no match when nothing is in progress', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    const response = await activeMatch(app, camera.id, bearer(token));
    expect(CameraActiveMatch.parse(response.json())).toEqual({ match: null, liveHits: true });
  });

  it('picks the game changed last, skips a checkout practice, Finisher and free run and offers Snajper', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    const first = await newMatch(app);
    clock.now += 1000;
    const second = await newMatch(app);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: second }, liveHits: true });

    clock.now += 1000;
    await throwDarts(app, first, [S(1)]);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: first }, liveHits: true });

    clock.now += 1000;
    await checkoutPractice(app);
    await finisherPractice(app);
    players += 1;
    const solo = await createPlayer(app, `Darek ${players}`);
    await createGame(app, { type: 'practice', practiceMode: 'free_run', playerIds: [solo.id] });
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: first }, liveHits: true });

    clock.now += 1000;
    const sniper = await sniperPractice(app);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: sniper }, liveHits: true });
  });

  it('keeps offering a 1v1 match between legs and drops it once the match is finished', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    const bestOf3 = await newMatch(app, (ids) => ({ type: 'match', playerIds: ids, startingScore: 301, bestOf: 3 }));
    await throwDarts(app, bestOf3, LEG_301);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: bestOf3 }, liveHits: true });

    clock.now += 1000;
    const bestOf1 = await newMatch(app);
    await throwDarts(app, bestOf1, LEG_301.slice(0, 4));
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: bestOf1 }, liveHits: true });
    await throwDarts(app, bestOf1, LEG_301.slice(4));
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: bestOf3 }, liveHits: true });
  });
});

describe('POST /cameras/:cameraId/photos', () => {
  it('stores the photo on disk and answers 201', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    const matchId = await newMatch(app);
    const body = photoBody(matchId, 3, 2);

    clock.now += 1000;
    const response = await upload(app, camera.id, body, bearer(token));
    expect(response.statusCode).toBe(201);
    const size = jpeg(400, 300).length;
    expect(response.json()).toEqual({
      id: body.photoId,
      cameraId: camera.id,
      matchId,
      series: 3,
      dart: 2,
      takenAt: body.takenAt,
      receivedAt: new Date(clock.now).toISOString(),
      bytes: size,
    });
    expect(await readFile(join(dir, camera.id, `${body.photoId}.jpg`))).toEqual(jpeg(400, 300));
    const [row] = await photoRows();
    expect(row).toMatchObject({
      file: join(camera.id, `${body.photoId}.jpg`),
      series: 3,
      bytes: size,
      image_width: 400,
      p1_x: 180.04,
      deleted_at: null,
    });
  });

  it('answers a repeated photo with 200 and the stored photo, keeping one file and one row', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const body = photoBody(matchId, 1, 0);
    const first = await uploadOk(app, camera.id, body);

    clock.now += 1000;
    const again = await upload(app, camera.id, body);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(first);
    expect(await readdir(join(dir, camera.id))).toEqual([`${body.photoId}.jpg`]);
    expect(await photoRows()).toHaveLength(1);
  });

  it('gives 409 photo_conflict for the same photo id from another camera', async () => {
    const app = await start();
    const own = await pairCamera(app);
    const other = await pairCamera(app);
    const matchId = await newMatch(app);
    const body = photoBody(matchId, 1, 0);
    await uploadOk(app, own.camera.id, body);

    const response = await upload(app, other.camera.id, body, bearer(other.token));
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('photo_conflict');
    expect(await photoRows()).toHaveLength(1);
  });

  it.each([
    ['a file that is not a JPEG', Buffer.from('not a jpeg at all').toString('base64')],
    ['a JPEG of another size than the calibration', jpeg(401, 300).toString('base64')],
  ])('gives 400 invalid_photo for %s and writes nothing', async (_label, image) => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);

    const response = await upload(app, camera.id, photoBody(matchId, 1, 0, { image }));
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('invalid_photo');
    expect(await photoRows()).toEqual([]);
    expect(await exists(join(dir, camera.id))).toBe(false);
  });

  it('gives 400 invalid_request for a body that breaks the schema', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const response = await upload(app, camera.id, photoBody(matchId, 1, 4));
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('invalid_request');
  });

  it('gives 404 for an unknown match and 409 for a checkout practice, Snajper and Finisher', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);

    const unknown = await upload(app, camera.id, photoBody(randomUUID(), 1, 0));
    expect(unknown.statusCode).toBe(404);
    expect(errorCode(unknown)).toBe('not_found');

    for (const matchId of [await checkoutPractice(app), await sniperPractice(app), await finisherPractice(app)]) {
      const practice = await upload(app, camera.id, photoBody(matchId, 1, 0));
      expect(practice.statusCode).toBe(409);
      expect(errorCode(practice)).toBe('throws_not_allowed');
    }
    expect(await photoRows()).toEqual([]);
  });

  it('keeps a late photo of a finished match', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    await throwDarts(app, matchId, LEG_301);
    await uploadOk(app, camera.id, photoBody(matchId, 3, 3));
    expect(await photoRows()).toHaveLength(1);
  });

  it('accepts a photo of the largest size within the body limit', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const image = jpeg(CROP.imageWidth, CROP.imageHeight, 2 * 1024 * 1024 - jpeg(1, 1).length).toString('base64');
    await uploadOk(app, camera.id, photoBody(matchId, 1, 0, { image }));
  });

  it('removes the oldest files once the photos exceed the limit', async () => {
    const size = jpeg(CROP.imageWidth, CROP.imageHeight, 1000).length;
    const app = await start({ maxBytes: 2 * size + 10 });
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const image = jpeg(CROP.imageWidth, CROP.imageHeight, 1000).toString('base64');
    const ids: string[] = [];
    for (let dart = 0; dart < 4; dart += 1) {
      ids.push((await uploadOk(app, camera.id, photoBody(matchId, 1, dart, { image }))).id);
    }

    const rows = await photoRows();
    expect(rows.map((row) => [row.id, row.deleted_at !== null])).toEqual([
      [ids[0], true],
      [ids[1], true],
      [ids[2], false],
      [ids[3], false],
    ]);
    expect(rows[0]?.deleted_at).toBe(new Date(startMs + 3000).toISOString());
    expect((await readdir(join(dir, camera.id))).sort()).toEqual([`${ids[2]}.jpg`, `${ids[3]}.jpg`].sort());
    expect(CameraPhotoSummary.parse((await summary(app, camera.id)).json())).toEqual({ photos: 2, labelled: 0, bytes: 2 * size });
  });

  it('treats a file already missing from disk as removed when it prunes', async () => {
    const size = jpeg(CROP.imageWidth, CROP.imageHeight).length;
    const app = await start({ maxBytes: size });
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const first = await uploadOk(app, camera.id, photoBody(matchId, 1, 0));
    await rm(join(dir, camera.id, `${first.id}.jpg`));
    await uploadOk(app, camera.id, photoBody(matchId, 1, 1));
    expect((await photoRows()).map((row) => row.deleted_at !== null)).toEqual([true, false]);
  });
});

describe('photos disabled', () => {
  it('answers 503 photos_disabled on upload and export but still serves the active match and the summary', async () => {
    const app = await start(null);
    const { camera, token } = await pairCamera(app);
    const matchId = await newMatch(app);

    for (const response of [await upload(app, camera.id, photoBody(matchId, 1, 0), bearer(token)), await exportZip(app, camera.id)]) {
      expect(response.statusCode).toBe(503);
      expect(errorCode(response)).toBe('photos_disabled');
    }
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: matchId }, liveHits: true });
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 0, labelled: 0, bytes: 0 });
  });
});

describe('GET /cameras/:cameraId/photos/export', () => {
  async function extract(archive: Buffer): Promise<string> {
    const out = await mkdtemp(join(dir, 'export-'));
    for (const entry of unzip(archive)) {
      const path = join(out, entry.name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, entry.data);
    }
    return out;
  }

  function expected(darts: readonly (readonly [number, Dart])[]) {
    return darts.map(([turn, [segment, multiplier]]) => ({ kind: 'dart', segment, multiplier, turn }));
  }

  it('sends a valid empty ZIP as a download when there are no photos', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const response = await exportZip(app, camera.id);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/zip');
    expect(response.headers['content-disposition']).toBe(`attachment; filename="autoscore-photos-${camera.id}.zip"`);
    expect(unzip(response.rawPayload)).toEqual([]);
  });

  // LEG_301: tura 1 to trzy lotki w tarczy, tura 2 same pudła (bez serii z lotkami), tura 3 zamyka leg.
  // Serie zdjęć idą od first przez całą grę.
  async function leg301Photos(app: App, cameraId: string, matchId: string, first = 1) {
    const one = await series(app, cameraId, matchId, first, 3);
    const two = await series(app, cameraId, matchId, first + 1, 3);
    return [one, two];
  }

  async function exportedIds(app: App, cameraId: string): Promise<string[]> {
    const sessions = await loadFixtureSessions(await extract((await exportZip(app, cameraId)).rawPayload));
    return sessions.flatMap((session) => session.events.map((event) => event.id));
  }

  const LEG_301_IDS = ['t001-d1', 't001-d2', 't001-d3', 't003-d1', 't003-d2', 't003-d3'];
  const bestOf3 = (ids: string[]) => ({ type: 'match', playerIds: ids, startingScore: 301, bestOf: 3 });

  it('round-trips a finished match through loadFixtureSessions with the entered throws as labels, also after an undo', async () => {
    const app = await start();
    const { camera } = await pairCamera(app, 'iPhone przy tarczy');
    const matchId = await newMatch(app);
    const size = jpeg(400, 300).length;

    await series(app, camera.id, matchId, 1, 3);
    await throwDarts(app, matchId, [T(20), T(20), T(20), MISS, MISS, MISS]);
    // Seria bez lotek (sama pusta tarcza) nie bierze udziału w porównaniu.
    await series(app, camera.id, matchId, 2, 0);
    await series(app, camera.id, matchId, 3, 3);
    await throwDarts(app, matchId, [T(20), T(17), S(5)]);
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 9, labelled: 0, bytes: 9 * size });
    // Pomyłka w ostatniej rzutce, cofnięta przed końcem gry, a potem lotka kończąca grę.
    expect((await undo(app, matchId)).statusCode).toBe(200);
    await throwDarts(app, matchId, [D(5)]);
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 9, labelled: 6, bytes: 9 * size });

    const response = await exportZip(app, camera.id);
    expect(response.statusCode).toBe(200);
    const sessions = await loadFixtureSessions(await extract(response.rawPayload));
    expect(sessions.map((session) => session.name)).toEqual([`phone-${matchId}`]);
    const [session] = sessions;
    expect(session?.events.map((event) => event.id)).toEqual(LEG_301_IDS);
    expect(session?.events.map((event) => event.expected)).toEqual(
      expected([
        [1, T(20)],
        [1, T(20)],
        [1, T(20)],
        [3, T(20)],
        [3, T(17)],
        [3, D(5)],
      ]),
    );
    expect(session?.events.map((event) => [event.beforePath.slice(-11), event.afterPath.slice(-11)])).toEqual([
      ['t001-d0.jpg', 't001-d1.jpg'],
      ['t001-d1.jpg', 't001-d2.jpg'],
      ['t001-d2.jpg', 't001-d3.jpg'],
      ['t003-d0.jpg', 't003-d1.jpg'],
      ['t003-d1.jpg', 't003-d2.jpg'],
      ['t003-d2.jpg', 't003-d3.jpg'],
    ]);
    expect(session?.calibration).toEqual({
      ...CROP,
      points: [
        { x: 180, y: 20.3 },
        { x: 370.5, y: 140.3 },
        { x: 210.8, y: 280 },
        { x: 30.1, y: 160.5 },
      ],
    });

    const names = unzip(response.rawPayload).map((entry) => entry.name);
    expect(names).toEqual([
      ...['t001-d0', 't001-d1', 't001-d2', 't001-d3', 't003-d0', 't003-d1', 't003-d2', 't003-d3'].map(
        (name) => `phone-${matchId}/${name}.jpg`,
      ),
      `phone-${matchId}/labels.json`,
      `phone-${matchId}/calibration.json`,
    ]);
    const labels = JSON.parse(await readFile(join(session!.dir, 'labels.json'), 'utf8')) as Record<string, unknown>;
    expect(labels).toMatchObject({
      session: `phone-${matchId}`,
      camera: 'iPhone przy tarczy',
      recordedAt: new Date(startMs).toISOString(),
    });
  });

  it('marks the source and the verification of every dart in labels.json', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    const matchId = await newMatch(app);
    const phone = phoneHitSource(camera.id);
    const postAsPhone = async (dart: Dart, confidence: number) => {
      const response = await app.inject({
        method: 'POST',
        url: `/matches/${matchId}/throws`,
        headers: bearer(token),
        payload: hitEvent(matchId, dart, { source: phone, confidence }),
      });
      expect(response.statusCode).toBe(201);
      return ThrowResult.parse(response.json()).throw.id;
    };

    await leg301Photos(app, camera.id, matchId);
    // Tura 1: klawiatura, nietknięty odczyt telefonu i odczyt telefonu poprawiony przez gracza.
    await throwDarts(app, matchId, [T(20)]);
    await postAsPhone(T(20), 0.95);
    const corrected = await postAsPhone(T(5), 0.4);
    expect((await verifyThrow(app, matchId, corrected, T(20))).statusCode).toBe(200);
    // Tura 3: odczyt telefonu potwierdzony bez zmiany, potem nietknięty, potem klawiatura.
    await throwDarts(app, matchId, [MISS, MISS, MISS]);
    const confirmed = await postAsPhone(T(20), 0.3);
    expect((await verifyThrow(app, matchId, confirmed, T(20))).statusCode).toBe(200);
    await postAsPhone(T(17), 0.9);
    await throwDarts(app, matchId, [D(5)]);

    const response = await exportZip(app, camera.id);
    const entry = unzip(response.rawPayload).find((candidate) => candidate.name === `phone-${matchId}/labels.json`);
    const labels = JSON.parse(String(entry?.data)) as { events: { id: string; source: string; verified: boolean }[] };
    expect(labels.events.map(({ id, source, verified }) => [id, source, verified])).toEqual([
      ['t001-d1', 'manual', true],
      ['t001-d2', phone, false],
      ['t001-d3', phone, true],
      ['t003-d1', phone, true],
      ['t003-d2', phone, false],
      ['t003-d3', 'manual', true],
    ]);
    const sessions = await loadFixtureSessions(await extract(response.rawPayload));
    expect(sessions[0]?.events.map((event) => [event.source, event.verified])).toEqual(
      labels.events.map(({ source, verified }) => [source, verified]),
    );
    expect(sessions[0]?.events[2]?.expected).toEqual({ kind: 'dart', segment: 20, multiplier: 3, turn: 1 });
  });

  // Trzy legi LEG_301 (startujący wygrywa, starty na przemian), więc mecz kończy się 2:1 po turze 9.
  // Turę t z lotkami wpisuje się po zdjęciach tury z lotkami, która następuje po niej, także na granicy legów.
  it.each([
    ['score entered right after each turn', 'each'],
    ['score of each turn entered after the next turn, also across leg ends', 'late'],
    ['scores entered only after all photos', 'last'],
  ])('labels a three-leg match the same way with the %s', async (_label, habit) => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app, bestOf3);
    const turnsWithDarts = [
      LEG_301.slice(0, 3),
      LEG_301.slice(6),
      LEG_301.slice(0, 3),
      LEG_301.slice(6),
      LEG_301.slice(0, 3),
      LEG_301.slice(6),
    ];
    const misses = LEG_301.slice(3, 6);
    // Rzutki w kolejności gry: tura z lotkami, potem tura pudeł albo nic, i tak przez trzy legi.
    const entries = turnsWithDarts.map((darts, index) => (index % 2 === 0 ? [...darts, ...misses] : darts));
    if (habit === 'last') {
      for (let number = 1; number <= 6; number += 1) {
        await series(app, camera.id, matchId, number, 3);
      }
      await throwDarts(app, matchId, entries.flat());
    } else {
      for (let number = 1; number <= 6; number += 1) {
        await series(app, camera.id, matchId, number, 3);
        if (habit === 'each') {
          await throwDarts(app, matchId, entries[number - 1] ?? []);
        } else if (number > 1) {
          await throwDarts(app, matchId, entries[number - 2] ?? []);
        }
      }
      if (habit === 'late') {
        await throwDarts(app, matchId, entries[5] ?? []);
      }
    }
    expect(await exportedIds(app, camera.id)).toEqual([1, 3, 4, 6, 7, 9].flatMap((turn) => [1, 2, 3].map((dart) => `t00${turn}-d${dart}`)));
  });

  it.each([
    // Fałszywe wyjęcie dzieli turę 1 na dwie serie.
    ['a false removal', [2, 1, 3], false],
    // Przeoczone wyjęcie łączy tury 1 i 3 w jedną serię.
    ['a missed removal', [3], false],
    // Druga pusta tarcza tej samej serii, na przykład po ponownym zdjęciu z nowym photoId.
    ['a doubled empty-board photo', [3, 3], true],
  ] as const)('leaves a match with %s unlabelled and labels the next match', async (_label, firstMatchSeries, doubledEmpty) => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const first = await newMatch(app);
    for (const [index, darts] of firstMatchSeries.entries()) {
      await series(app, camera.id, first, index + 1, darts);
    }
    if (doubledEmpty) {
      await uploadOk(app, camera.id, photoBody(first, 2, 0));
    }
    await throwDarts(app, first, LEG_301);

    clock.now += 1000;
    const second = await newMatch(app);
    await leg301Photos(app, camera.id, second);
    await throwDarts(app, second, LEG_301);

    const sessions = await loadFixtureSessions(await extract((await exportZip(app, camera.id)).rawPayload));
    expect(sessions.map((session) => [session.name, session.events.map((event) => event.id)])).toEqual([[`phone-${second}`, LEG_301_IDS]]);
    expect((await summary(app, camera.id)).json()).toMatchObject({ labelled: 6 });
  });

  // Telefon zaczął obserwować z lotkami w tarczy, a ich szybkie wyjęcie wyszło jako lotka 1 serii 1.
  // Seria po starcie obserwacji przychodzi bez pustej tarczy.
  it('gives no labels to the series opened at the watch start but still counts it', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    for (const dart of [1, 2, 3]) {
      await uploadOk(app, camera.id, photoBody(matchId, 1, dart));
    }
    await series(app, camera.id, matchId, 2, 3);
    await throwDarts(app, matchId, LEG_301);

    expect(await exportedIds(app, camera.id)).toEqual(LEG_301_IDS.slice(3));
    expect((await summary(app, camera.id)).json()).toMatchObject({ photos: 7, labelled: 3 });
  });

  it('leaves an abandoned match unlabelled and exports only labelled matches', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const abandoned = await newMatch(app, bestOf3);
    await leg301Photos(app, camera.id, abandoned);
    await throwDarts(app, abandoned, LEG_301);
    await series(app, camera.id, abandoned, 3, 3);
    await throwDarts(app, abandoned, [T(20), T(20), T(20)]);
    const [player] = (await getMatch(app, abandoned)).players;
    expect((await abandon(app, abandoned, { playerId: player?.id })).statusCode).toBe(200);

    clock.now += 1000;
    const finished = await newMatch(app);
    await leg301Photos(app, camera.id, finished);
    await throwDarts(app, finished, LEG_301);

    const response = await exportZip(app, camera.id);
    expect(await exportedIds(app, camera.id)).toEqual(LEG_301_IDS);
    expect([...new Set(unzip(response.rawPayload).map((entry) => entry.name.split('/')[0]))]).toEqual([`phone-${finished}`]);
  });

  it('splits a calibration change into two sessions and names the camera by id without a name', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    await series(app, camera.id, matchId, 1, 3);
    await series(app, camera.id, matchId, 2, 3, OTHER_CROP);
    await throwDarts(app, matchId, LEG_301);

    const sessions = await loadFixtureSessions(await extract((await exportZip(app, camera.id)).rawPayload));
    expect(sessions.map((session) => [session.name, session.events.map((event) => event.id), session.calibration?.points[0]])).toEqual([
      [`phone-${matchId}`, ['t001-d1', 't001-d2', 't001-d3'], { x: 180, y: 20.3 }],
      [`phone-${matchId}-2`, ['t003-d1', 't003-d2', 't003-d3'], { x: 182, y: 22 }],
    ]);
    const labels = JSON.parse(await readFile(join(sessions[0]!.dir, 'labels.json'), 'utf8')) as Record<string, unknown>;
    expect(labels.camera).toBe(camera.id);
  });

  it('skips the events of a photo file that is gone from disk', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const [first] = await leg301Photos(app, camera.id, matchId);
    await throwDarts(app, matchId, LEG_301);
    await rm(join(dir, camera.id, `${first?.[2]}.jpg`));

    const response = await exportZip(app, camera.id);
    const sessions = await loadFixtureSessions(await extract(response.rawPayload));
    expect(sessions[0]?.events.map((event) => event.id)).toEqual(['t001-d1', 't003-d1', 't003-d2', 't003-d3']);
    expect(unzip(response.rawPayload).map((entry) => entry.name.split('/')[1])).toEqual([
      't001-d0.jpg',
      't001-d1.jpg',
      't003-d0.jpg',
      't003-d1.jpg',
      't003-d2.jpg',
      't003-d3.jpg',
      'labels.json',
      'calibration.json',
    ]);
  });
});

const LOCK_MS = 5 * 60_000;
const PHOTO_SIZE = jpeg(CROP.imageWidth, CROP.imageHeight).length;

function filesExist(cameraId: string, ids: readonly string[]): Promise<boolean[]> {
  return Promise.all(ids.map((id) => exists(join(dir, cameraId, `${id}.jpg`))));
}

async function deletedIds(): Promise<string[]> {
  return (await photoRows()).filter((row) => row.deleted_at !== null).map((row) => row.id);
}

// LEG_301 z seriami do tur 1 i 3, więc gra dostaje etykiety.
async function labelledMatch(app: App, cameraId: string): Promise<string[]> {
  const matchId = await newMatch(app);
  const ids = [...(await series(app, cameraId, matchId, 1, 3)), ...(await series(app, cameraId, matchId, 2, 3))];
  await throwDarts(app, matchId, LEG_301);
  return ids;
}

describe('sweep of unpaired photos', () => {
  it('keeps the photos of an unpaired finished match until undo is locked and removes them after', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    // Przeoczone wyjęcie: jedna seria na dwie tury z lotkami, więc gra nie dostaje etykiet.
    const ids = await series(app, camera.id, matchId, 1, 3);
    await throwDarts(app, matchId, LEG_301);
    // Czas rzutki nadaje magazyn gier z własnego zegara, więc blokadę liczymy od finishedAt gry.
    const lockedAt = Date.parse((await getMatch(app, matchId)).finishedAt ?? '') + LOCK_MS;

    clock.now = lockedAt - 1;
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 4, labelled: 0, bytes: 4 * PHOTO_SIZE });
    expect(await filesExist(camera.id, ids)).toEqual([true, true, true, true]);
    expect(await deletedIds()).toEqual([]);

    clock.now = lockedAt;
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 0, labelled: 0, bytes: 0 });
    expect(await filesExist(camera.id, ids)).toEqual([false, false, false, false]);
    expect((await photoRows()).map((row) => row.deleted_at)).toEqual(ids.map(() => new Date(lockedAt).toISOString()));
  });

  it('removes the photos of an abandoned match on the next photo request and keeps a match in progress', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const abandoned = await newMatch(app);
    const abandonedIds = await series(app, camera.id, abandoned, 1, 3);
    await throwDarts(app, abandoned, [T(20), T(20), T(20)]);
    const playing = await newMatch(app);
    const playingIds = await series(app, camera.id, playing, 1, 2);
    await throwDarts(app, playing, [S(1), S(1)]);
    const [player] = (await getMatch(app, abandoned)).players;
    expect((await abandon(app, abandoned, { playerId: player?.id })).statusCode).toBe(200);
    expect(await deletedIds()).toEqual([]);

    expect((await summary(app, camera.id)).json()).toEqual({ photos: 3, labelled: 0, bytes: 3 * PHOTO_SIZE });
    expect((await deletedIds()).sort()).toEqual([...abandonedIds].sort());
    expect(await filesExist(camera.id, abandonedIds)).toEqual([false, false, false, false]);
    expect(await filesExist(camera.id, playingIds)).toEqual([true, true, true]);
  });

  it('keeps the photos of a paired finished match after the lock', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const ids = [...(await series(app, camera.id, matchId, 1, 3)), ...(await series(app, camera.id, matchId, 2, 3))];
    await throwDarts(app, matchId, LEG_301);

    clock.now = Date.parse((await getMatch(app, matchId)).finishedAt ?? '') + LOCK_MS + 60_000;
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 8, labelled: 6, bytes: 8 * PHOTO_SIZE });
    expect(await deletedIds()).toEqual([]);
    expect(await filesExist(camera.id, ids)).toEqual(ids.map(() => true));
  });

  it('removes the photos of a practice ended with end-practice', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    players += 1;
    const solo = await createPlayer(app, `Ewa ${players}`);
    const practice = (await createGame(app, { type: 'practice', practiceMode: 'solo_501', playerIds: [solo.id] })).id;
    const ids = await series(app, camera.id, practice, 1, 1);
    await throwDarts(app, practice, [S(20)]);
    expect((await summary(app, camera.id)).json()).toMatchObject({ photos: 2 });

    expect((await endPractice(app, practice)).statusCode).toBe(200);
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 0, labelled: 0, bytes: 0 });
    expect(await filesExist(camera.id, ids)).toEqual([false, false]);
  });
});

describe('photo exports', () => {
  function exportUrl(cameraId: string, exportId: string): string {
    return `/cameras/${cameraId}/photos/exports/${exportId}`;
  }

  function getExport(app: App, cameraId: string, exportId: string, headers: Record<string, string> = {}) {
    return app.inject({ method: 'GET', url: exportUrl(cameraId, exportId), headers });
  }

  function deleteExport(app: App, cameraId: string, exportId: string, headers: Record<string, string> = {}) {
    return app.inject({ method: 'DELETE', url: exportUrl(cameraId, exportId), headers });
  }

  async function exportId(app: App, cameraId: string): Promise<string> {
    const response = await exportZip(app, cameraId);
    expect(response.statusCode).toBe(200);
    return String(response.headers[CAMERA_PHOTO_EXPORT_HEADER]);
  }

  it('sends the export id and reports the exported photos still on the server', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    await labelledMatch(app, camera.id);

    clock.now += 1000;
    const id = await exportId(app, camera.id);
    const response = await getExport(app, camera.id, id);
    expect(response.statusCode).toBe(200);
    expect(CameraPhotoExport.parse(response.json())).toEqual({
      id,
      cameraId: camera.id,
      createdAt: new Date(clock.now).toISOString(),
      photos: 8,
      bytes: 8 * PHOTO_SIZE,
    });
  });

  it('records an export without labelled photos with zero items', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    await series(app, camera.id, matchId, 1, 2);

    const id = await exportId(app, camera.id);
    expect((await getExport(app, camera.id, id)).json()).toMatchObject({ photos: 0, bytes: 0 });
    expect(await t!.db.selectFrom('camera_photo_export_items').selectAll().execute()).toEqual([]);
  });

  it('records only the events whose files are both on disk', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const ids = await labelledMatch(app, camera.id);
    // Bez pliku t001-d2 wypadają zdarzenia t001-d2 i t001-d3, więc ich zdjęcia t001-d2 i t001-d3 nie trafiają do eksportu.
    await rm(join(dir, camera.id, `${ids[2]}.jpg`));

    const id = await exportId(app, camera.id);
    expect((await getExport(app, camera.id, id)).json()).toMatchObject({ photos: 6, bytes: 6 * PHOTO_SIZE });
  });

  it('deletes only the exported photos and keeps a photo taken later', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const exported = await labelledMatch(app, camera.id);
    const playing = await newMatch(app);
    const before = await series(app, camera.id, playing, 1, 1);

    const id = await exportId(app, camera.id);
    const later = (await uploadOk(app, camera.id, photoBody(playing, 1, 2))).id;

    const response = await deleteExport(app, camera.id, id);
    expect(response.statusCode).toBe(200);
    expect(CameraPhotoExportDeletion.parse(response.json())).toEqual({ photos: 8, bytes: 8 * PHOTO_SIZE });
    expect((await deletedIds()).sort()).toEqual([...exported].sort());
    expect(await filesExist(camera.id, exported)).toEqual(exported.map(() => false));
    expect(await filesExist(camera.id, [...before, later])).toEqual([true, true, true]);
    expect((await summary(app, camera.id)).json()).toEqual({ photos: 3, labelled: 0, bytes: 3 * PHOTO_SIZE });
    expect((await getExport(app, camera.id, id)).json()).toMatchObject({ photos: 0, bytes: 0 });
  });

  it('answers a repeated delete with zeros', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    await labelledMatch(app, camera.id);
    const id = await exportId(app, camera.id);

    expect((await deleteExport(app, camera.id, id)).json()).toEqual({ photos: 8, bytes: 8 * PHOTO_SIZE });
    const again = await deleteExport(app, camera.id, id);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual({ photos: 0, bytes: 0 });
  });

  it('does not count a photo the limit removed before the delete', async () => {
    const app = await start({ maxBytes: 8 * PHOTO_SIZE });
    const { camera } = await pairCamera(app);
    const exported = await labelledMatch(app, camera.id);
    const id = await exportId(app, camera.id);

    const playing = await newMatch(app);
    await uploadOk(app, camera.id, photoBody(playing, 1, 0));
    expect(await deletedIds()).toEqual([exported[0]]);

    expect((await getExport(app, camera.id, id)).json()).toMatchObject({ photos: 7, bytes: 7 * PHOTO_SIZE });
    expect((await deleteExport(app, camera.id, id)).json()).toEqual({ photos: 7, bytes: 7 * PHOTO_SIZE });
  });

  it('gives 404 for an unknown camera, an unknown or malformed export and the export of another camera', async () => {
    const app = await start();
    const own = await pairCamera(app);
    const other = await pairCamera(app);
    await labelledMatch(app, own.camera.id);
    const id = await exportId(app, own.camera.id);

    for (const [cameraId, exportIdParam] of [
      ['fedcba9876543210', id],
      [own.camera.id, randomUUID()],
      [own.camera.id, 'not-a-uuid'],
      [own.camera.id, '%E2%80%8B'],
      [other.camera.id, id],
    ] as const) {
      for (const response of [await getExport(app, cameraId, exportIdParam), await deleteExport(app, cameraId, exportIdParam)]) {
        expect(response.statusCode).toBe(404);
        expect(errorCode(response)).toBe('not_found');
      }
    }
    expect(await deletedIds()).toEqual([]);
  });

  it('keeps both export routes app-only', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    await labelledMatch(app, camera.id);
    const id = await exportId(app, camera.id);

    for (const response of [await getExport(app, camera.id, id, bearer(token)), await deleteExport(app, camera.id, id, bearer(token))]) {
      expect(response.statusCode).toBe(403);
      expect(errorCode(response)).toBe('camera_forbidden');
    }
    expect(await deletedIds()).toEqual([]);
  });

  it('answers 503 photos_disabled on both export routes', async () => {
    const app = await start(null);
    const { camera } = await pairCamera(app);
    for (const response of [await getExport(app, camera.id, randomUUID()), await deleteExport(app, camera.id, randomUUID())]) {
      expect(response.statusCode).toBe(503);
      expect(errorCode(response)).toBe('photos_disabled');
    }
  });
});
