import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  ApiError,
  CameraActiveMatch,
  CameraPairingCode,
  CameraPhoto,
  CameraPhotoSummary,
  PairCameraResponse,
  type CameraCalibration,
} from '@autoscore/schema';
import { loadFixtureSessions } from '@autoscore/vision/node';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PhotoOptions } from '../camera-photo-service.js';
import { unzip } from '../camera-photos/test-unzip.js';
import { createGame, createPlayer, D, LEG_301, MISS, S, setup, T, throwDarts, undo, type Dart, type TestApp } from '../test-helpers.js';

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
  turn: number;
  dart: number;
  takenAt: string;
  calibration: CameraCalibration;
  image: string;
}

function photoBody(matchId: string, turn: number, dart: number, overrides: Partial<PhotoBody> = {}): PhotoBody {
  return {
    photoId: randomUUID(),
    matchId,
    turn,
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

async function series(app: App, cameraId: string, matchId: string, turn: number, darts: readonly number[], calibration = CROP) {
  const ids: string[] = [];
  for (const dart of darts) {
    ids.push((await uploadOk(app, cameraId, photoBody(matchId, turn, dart, { calibration }))).id);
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
    expect(CameraActiveMatch.parse(response.json())).toEqual({ match: null });
  });

  it('picks the game changed last and skips a checkout practice', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    const first = await newMatch(app);
    clock.now += 1000;
    const second = await newMatch(app);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: second, turn: 1, photographedTurn: null } });

    clock.now += 1000;
    await throwDarts(app, first, [S(1)]);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: first, turn: 1, photographedTurn: null } });

    clock.now += 1000;
    await checkoutPractice(app);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: first, turn: 1, photographedTurn: null } });
  });

  it('gives turn 2 after 4 throws in 1v1 and nothing once the match is finished', async () => {
    const app = await start();
    const { camera, token } = await pairCamera(app);
    const matchId = await newMatch(app);
    await throwDarts(app, matchId, [T(20), T(20), T(20), MISS]);
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: matchId, turn: 2, photographedTurn: null } });

    await throwDarts(app, matchId, LEG_301.slice(4));
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: null });
  });

  it('reports the highest turn with a dart photo of this camera in this match, also after the limit removed it', async () => {
    const size = jpeg(CROP.imageWidth, CROP.imageHeight).length;
    const app = await start({ maxBytes: 2 * size });
    const own = await pairCamera(app);
    const other = await pairCamera(app);
    const older = await newMatch(app);
    await uploadOk(app, own.camera.id, photoBody(older, 9, 1));
    clock.now += 1000;
    const matchId = await newMatch(app);

    await uploadOk(app, own.camera.id, photoBody(matchId, 3, 0));
    await uploadOk(app, other.camera.id, photoBody(matchId, 5, 1));
    expect((await activeMatch(app, own.camera.id, bearer(own.token))).json()).toEqual({
      match: { id: matchId, turn: 1, photographedTurn: null },
    });

    const highest = await uploadOk(app, own.camera.id, photoBody(matchId, 2, 2));
    await uploadOk(app, own.camera.id, photoBody(matchId, 1, 1));
    await uploadOk(app, own.camera.id, photoBody(matchId, 1, 0));
    expect((await photoRows()).find((row) => row.id === highest.id)?.deleted_at).not.toBeNull();
    expect((await activeMatch(app, own.camera.id, bearer(own.token))).json()).toEqual({
      match: { id: matchId, turn: 1, photographedTurn: 2 },
    });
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
      turn: 3,
      dart: 2,
      takenAt: body.takenAt,
      receivedAt: new Date(clock.now).toISOString(),
      bytes: size,
    });
    expect(await readFile(join(dir, camera.id, `${body.photoId}.jpg`))).toEqual(jpeg(400, 300));
    const [row] = await photoRows();
    expect(row).toMatchObject({
      file: join(camera.id, `${body.photoId}.jpg`),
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

  it('gives 404 for an unknown match and 409 for a checkout practice', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);

    const unknown = await upload(app, camera.id, photoBody(randomUUID(), 1, 0));
    expect(unknown.statusCode).toBe(404);
    expect(errorCode(unknown)).toBe('not_found');

    const practice = await upload(app, camera.id, photoBody(await checkoutPractice(app), 1, 0));
    expect(practice.statusCode).toBe(409);
    expect(errorCode(practice)).toBe('throws_not_allowed');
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
    expect((await activeMatch(app, camera.id, bearer(token))).json()).toEqual({ match: { id: matchId, turn: 1, photographedTurn: null } });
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

  it('round-trips through loadFixtureSessions with the entered throws as labels, also after an undo', async () => {
    const app = await start();
    const { camera } = await pairCamera(app, 'iPhone przy tarczy');
    const matchId = await newMatch(app);

    // Tura 1: trzy lotki w tarczy. Tura 2: same pudła, tylko pusta tarcza. Tura 3: pudło w środku tury.
    await series(app, camera.id, matchId, 1, [0, 1, 2, 3]);
    await throwDarts(app, matchId, [T(20), S(5), D(1)]);
    await throwDarts(app, matchId, [MISS, MISS, MISS]);
    await series(app, camera.id, matchId, 2, [0]);
    await series(app, camera.id, matchId, 3, [0, 1, 2]);
    await throwDarts(app, matchId, [T(19), MISS, S(3)]);
    // Cofnięcie i ponowny wpis ostatniej rzutki tury 3 zmienia jej etykietę.
    expect((await undo(app, matchId)).statusCode).toBe(200);
    await throwDarts(app, matchId, [S(7)]);
    // Tura 4 jest otwarta, więc zostaje bez etykiet.
    await series(app, camera.id, matchId, 4, [0, 1]);
    await throwDarts(app, matchId, [S(1)]);

    expect((await summary(app, camera.id)).json()).toEqual({ photos: 10, labelled: 5, bytes: 10 * jpeg(400, 300).length });

    const response = await exportZip(app, camera.id);
    expect(response.statusCode).toBe(200);
    const sessions = await loadFixtureSessions(await extract(response.rawPayload));
    expect(sessions.map((session) => session.name)).toEqual([`phone-${matchId}`]);
    const [session] = sessions;
    expect(session?.events.map((event) => event.id)).toEqual(['t001-d1', 't001-d2', 't001-d3', 't003-d1', 't003-d2']);
    expect(session?.events.map((event) => event.expected)).toEqual(
      expected([
        [1, T(20)],
        [1, S(5)],
        [1, D(1)],
        [3, T(19)],
        [3, S(7)],
      ]),
    );
    expect(session?.events.map((event) => [event.beforePath.slice(-11), event.afterPath.slice(-11)])).toEqual([
      ['t001-d0.jpg', 't001-d1.jpg'],
      ['t001-d1.jpg', 't001-d2.jpg'],
      ['t001-d2.jpg', 't001-d3.jpg'],
      ['t003-d0.jpg', 't003-d1.jpg'],
      ['t003-d1.jpg', 't003-d2.jpg'],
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
      ...['t001-d0', 't001-d1', 't001-d2', 't001-d3', 't003-d0', 't003-d1', 't003-d2'].map((name) => `phone-${matchId}/${name}.jpg`),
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

  it('splits a calibration change into two sessions and names the camera by id without a name', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    await series(app, camera.id, matchId, 1, [0, 1]);
    await series(app, camera.id, matchId, 2, [0, 1], OTHER_CROP);
    await throwDarts(app, matchId, [S(1), MISS, MISS, S(2), MISS, MISS]);

    const sessions = await loadFixtureSessions(await extract((await exportZip(app, camera.id)).rawPayload));
    expect(sessions.map((session) => [session.name, session.events.map((event) => event.id), session.calibration?.points[0]])).toEqual([
      [`phone-${matchId}`, ['t001-d1'], { x: 180, y: 20.3 }],
      [`phone-${matchId}-2`, ['t002-d1'], { x: 182, y: 22 }],
    ]);
    const labels = JSON.parse(await readFile(join(sessions[0]!.dir, 'labels.json'), 'utf8')) as Record<string, unknown>;
    expect(labels.camera).toBe(camera.id);
  });

  it('skips the events of a photo file that is gone from disk', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const matchId = await newMatch(app);
    const ids = await series(app, camera.id, matchId, 1, [0, 1, 2, 3]);
    await throwDarts(app, matchId, [S(1), S(2), S(3)]);
    await rm(join(dir, camera.id, `${ids[2]}.jpg`));

    const response = await exportZip(app, camera.id);
    const sessions = await loadFixtureSessions(await extract(response.rawPayload));
    expect(sessions[0]?.events.map((event) => event.id)).toEqual(['t001-d1']);
    expect(unzip(response.rawPayload).map((entry) => entry.name.split('/')[1])).toEqual([
      't001-d0.jpg',
      't001-d1.jpg',
      'labels.json',
      'calibration.json',
    ]);
  });
});
