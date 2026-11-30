import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError, CameraCalibration, CameraPairingCode, PairCameraResponse } from '@autoscore/schema';
import { afterEach, describe, expect, it } from 'vitest';
import { TOKEN_TTL_MS, createToken } from '../auth/credentials.js';
import { setup, type TestApp } from '../test-helpers.js';

const auth = { password: 'tajne', tokenSecret: 's'.repeat(32) };
const startMs = Date.parse('2026-11-30T18:00:00.000Z');
const clock = { now: startMs };
const appToken = createToken(auth, startMs + TOKEN_TTL_MS);
const asApp = { authorization: `Bearer ${appToken}` };

type App = TestApp['app'];

const calibration: CameraCalibration = {
  imageWidth: 1280,
  imageHeight: 720,
  points: [
    { x: 640.25, y: 80.5 },
    { x: 1001.75, y: 360.125 },
    { x: 639.5, y: 655.875 },
    { x: 278.0625, y: 359.75 },
  ],
};

const otherCalibration: CameraCalibration = {
  imageWidth: 1920,
  imageHeight: 1080,
  points: [
    { x: 960, y: 120 },
    { x: 1500, y: 540 },
    { x: 960, y: 980 },
    { x: 420, y: 540 },
  ],
};

let t: TestApp | null = null;
afterEach(async () => {
  await t?.close();
  t = null;
});

async function start(options: Parameters<typeof setup>[0] = {}): Promise<App> {
  clock.now = startMs;
  t = await setup({ auth, now: () => clock.now, ...options });
  return t.app;
}

function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

function errorCode(response: { json(): unknown }): string {
  return ApiError.parse(response.json()).error;
}

async function pairCamera(app: App, headers: Record<string, string> = asApp): Promise<PairCameraResponse> {
  const issued = await app.inject({ method: 'POST', url: '/cameras/pairing', headers });
  expect(issued.statusCode).toBe(201);
  const { code } = CameraPairingCode.parse(issued.json());
  const response = await app.inject({ method: 'POST', url: '/cameras/pair', payload: { code } });
  expect(response.statusCode).toBe(201);
  return PairCameraResponse.parse(response.json());
}

function disconnect(app: App, cameraId: string, headers: Record<string, string> = asApp) {
  return app.inject({ method: 'DELETE', url: `/cameras/${cameraId}`, headers });
}

function getCalibration(app: App, cameraId: string, headers: Record<string, string> = asApp) {
  return app.inject({ method: 'GET', url: `/cameras/${cameraId}/calibration`, headers });
}

function putCalibration(app: App, cameraId: string, payload: object | undefined, headers: Record<string, string> = asApp) {
  return app.inject({ method: 'PUT', url: `/cameras/${cameraId}/calibration`, headers, ...(payload === undefined ? {} : { payload }) });
}

function calibrationRows(cameraId?: string) {
  let query = t!.db.selectFrom('camera_calibrations').selectAll().orderBy('camera_id').orderBy('seq');
  if (cameraId !== undefined) {
    query = query.where('camera_id', '=', cameraId);
  }
  return query.execute();
}

describe('with the app token', () => {
  it('returns exactly the saved calibration, fractional coordinates included', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);

    const saved = await putCalibration(app, camera.id, calibration);
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual(calibration);

    const response = await getCalibration(app, camera.id);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(calibration);
  });

  it('accepts points exactly on the image border', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const border: CameraCalibration = {
      imageWidth: 640,
      imageHeight: 480,
      points: [
        { x: 320, y: 0 },
        { x: 640, y: 240 },
        { x: 320, y: 480 },
        { x: 0, y: 240 },
      ],
    };

    expect((await putCalibration(app, camera.id, border)).statusCode).toBe(200);
    expect((await getCalibration(app, camera.id)).json()).toEqual(border);
  });

  it('appends a row per save and returns the latest one', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);

    expect((await putCalibration(app, camera.id, calibration)).statusCode).toBe(200);
    clock.now += 60_000;
    expect((await putCalibration(app, camera.id, otherCalibration)).statusCode).toBe(200);

    const response = await getCalibration(app, camera.id);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(otherCalibration);
    const rows = await calibrationRows(camera.id);
    expect(rows.map((row) => row.seq)).toEqual([1, 2]);
    expect(rows.map((row) => row.created_at)).toEqual([new Date(startMs).toISOString(), new Date(startMs + 60_000).toISOString()]);
  });

  it('gives 404 before the first save', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);

    const response = await getCalibration(app, camera.id);
    expect(response.statusCode).toBe(404);
    expect(errorCode(response)).toBe('not_found');
  });

  it.each([
    ['an unknown id', 'fedcba9876543210'],
    ['a malformed id', 'kamera-1'],
  ])('gives 404 on both routes for %s and writes nothing', async (_label, cameraId) => {
    const app = await start();
    await pairCamera(app);

    const put = await putCalibration(app, cameraId, calibration);
    expect(put.statusCode).toBe(404);
    expect(errorCode(put)).toBe('not_found');
    const get = await getCalibration(app, cameraId);
    expect(get.statusCode).toBe(404);
    expect(errorCode(get)).toBe('not_found');
    expect(await calibrationRows()).toEqual([]);
  });

  it('gives 404 on both routes for a disconnected camera and writes nothing', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    expect((await disconnect(app, camera.id)).statusCode).toBe(204);

    const put = await putCalibration(app, camera.id, calibration);
    expect(put.statusCode).toBe(404);
    expect(errorCode(put)).toBe('not_found');
    const get = await getCalibration(app, camera.id);
    expect(get.statusCode).toBe(404);
    expect(errorCode(get)).toBe('not_found');
    expect(await calibrationRows()).toEqual([]);
  });

  it('hides the calibration of a camera disconnected later but keeps its rows', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    expect((await putCalibration(app, camera.id, calibration)).statusCode).toBe(200);
    expect((await disconnect(app, camera.id)).statusCode).toBe(204);

    const response = await getCalibration(app, camera.id);
    expect(response.statusCode).toBe(404);
    expect(errorCode(response)).toBe('not_found');
    expect((await calibrationRows(camera.id)).map((row) => row.seq)).toEqual([1]);
  });

  it.each([
    ['a point outside the image', { ...calibration, points: [{ x: 1281, y: 80 }, ...calibration.points.slice(1)] }],
    ['3 points', { ...calibration, points: calibration.points.slice(0, 3) }],
    ['5 points', { ...calibration, points: [...calibration.points, { x: 10, y: 10 }] }],
    ['a zero width', { ...calibration, imageWidth: 0 }],
    ['no body', undefined],
  ])('gives 400 for %s', async (_label, payload) => {
    const app = await start();
    const { camera } = await pairCamera(app);

    const response = await putCalibration(app, camera.id, payload);
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('invalid_request');
    expect(await calibrationRows()).toEqual([]);
  });
});

describe('with a camera token', () => {
  it('saves and reads its own calibration', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);

    const put = await putCalibration(app, camera.id, calibration, bearer(token));
    expect(put.statusCode).toBe(200);
    expect(put.json()).toEqual(calibration);
    const get = await getCalibration(app, camera.id, bearer(token));
    expect(get.statusCode).toBe(200);
    expect(get.json()).toEqual(calibration);
  });

  it('gives 403 on both routes for another camera and writes nothing', async () => {
    const app = await start();
    const { token } = await pairCamera(app);
    const { camera: other } = await pairCamera(app);

    const put = await putCalibration(app, other.id, calibration, bearer(token));
    expect(put.statusCode).toBe(403);
    expect(errorCode(put)).toBe('camera_forbidden');
    const get = await getCalibration(app, other.id, bearer(token));
    expect(get.statusCode).toBe(403);
    expect(errorCode(get)).toBe('camera_forbidden');
    expect(await calibrationRows()).toEqual([]);
  });
});

describe('with a password', () => {
  it('gives 401 without a token', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);

    for (const response of [await putCalibration(app, camera.id, calibration, {}), await getCalibration(app, camera.id, {})]) {
      expect(response.statusCode).toBe(401);
      expect(errorCode(response)).toBe('unauthorized');
    }
    expect(await calibrationRows()).toEqual([]);
  });

  it('gives 401 to the token of a disconnected camera', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    expect((await disconnect(app, camera.id)).statusCode).toBe(204);

    for (const response of [
      await putCalibration(app, camera.id, calibration, bearer(token)),
      await getCalibration(app, camera.id, bearer(token)),
    ]) {
      expect(response.statusCode).toBe(401);
      expect(errorCode(response)).toBe('unauthorized');
    }
  });
});

describe('without a password', () => {
  it('saves and reads a calibration without a token', async () => {
    const app = await start({ auth: null });
    const { camera } = await pairCamera(app, {});

    expect((await putCalibration(app, camera.id, calibration, {})).statusCode).toBe(200);
    const response = await getCalibration(app, camera.id, {});
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(calibration);
  });
});

describe('restart', () => {
  it('returns the calibration after a restart on the same file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'autoscore-'));
    try {
      const path = join(dir, 'games.sqlite');
      const app = await start({ path });
      const { token, camera } = await pairCamera(app);
      expect((await putCalibration(app, camera.id, calibration, bearer(token))).statusCode).toBe(200);
      await t!.close();
      t = null;

      const reopened = await start({ path });
      const response = await getCalibration(reopened, camera.id, bearer(token));
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(calibration);
      await t!.close();
      t = null;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
