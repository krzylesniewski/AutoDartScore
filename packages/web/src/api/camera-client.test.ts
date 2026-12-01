import type { CameraCalibration } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiRequestError,
  disconnectCamera,
  getCameraCalibration,
  getOwnCamera,
  listCameras,
  pairCamera,
  requestPairingCode,
  saveCameraCalibration,
} from './client';
import { UNAUTHORIZED_EVENT, clearToken, readToken, saveToken } from './session';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const camera = {
  id: '0123456789abcdef',
  name: null,
  pairedAt: '2026-11-30T18:00:00.000Z',
  lastSeenAt: '2026-11-30T18:05:00.000Z',
};

let listener: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  // Testy .ts działają w node bez window. Wystarcza cel zdarzeń, żeby sprawdzić, czy poszło zdarzenie 401.
  const target = new EventTarget();
  vi.stubGlobal('window', target);
  listener = vi.fn<() => void>();
  target.addEventListener(UNAUTHORIZED_EVENT, listener);
});

afterEach(() => {
  clearToken();
  vi.unstubAllGlobals();
});

function stub(reply: () => Response) {
  const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(reply()));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function header(fetch: ReturnType<typeof stub>, index = 0): string | null {
  return new Headers(fetch.mock.calls[index]?.[1]?.headers).get('authorization');
}

describe('laptop camera requests', () => {
  it('asks for a pairing code with an authenticated POST', async () => {
    saveToken('app');
    const fetch = stub(() => json(201, { code: 'abc', expiresAt: '2026-11-30T18:05:00.000Z' }));
    expect(await requestPairingCode()).toEqual({ code: 'abc', expiresAt: '2026-11-30T18:05:00.000Z' });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/pairing');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(header(fetch)).toBe('Bearer app');
  });

  it('lists the cameras with the app token', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, [camera]));
    expect(await listCameras()).toEqual([camera]);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras');
    expect(fetch.mock.calls[0]?.[1]?.method).toBeUndefined();
    expect(header(fetch)).toBe('Bearer app');
  });

  it('disconnects a camera by its encoded id and accepts the empty 204', async () => {
    saveToken('app');
    const fetch = stub(() => new Response(null, { status: 204 }));
    await expect(disconnectCamera('a/b c')).resolves.toBeUndefined();
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/a%2Fb%20c');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('DELETE');
    expect(header(fetch)).toBe('Bearer app');
  });

  it('rejects a 404 on disconnect with the not_found code', async () => {
    stub(() => json(404, { error: 'not_found', message: 'Camera not found' }));
    const caught: unknown = await disconnectCamera('c1').catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(ApiRequestError);
    expect(caught).toMatchObject({ status: 404, code: 'not_found' });
  });

  it('still treats an app 401 as a logout', async () => {
    saveToken('app');
    stub(() => json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    await listCameras().catch(() => undefined);
    expect(readToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('phone camera requests', () => {
  it('pairs with a JSON POST without any token', async () => {
    saveToken('app');
    const fetch = stub(() => json(201, { token: 'cam', camera }));
    expect(await pairCamera({ code: 'abc' })).toEqual({ token: 'cam', camera });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/pair');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ code: 'abc' }));
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('content-type')).toBe('application/json');
    expect(header(fetch)).toBeNull();
  });

  it('rejects an invalid code without logging out the app', async () => {
    saveToken('app');
    stub(() => json(401, { error: 'invalid_pairing_code', message: 'Invalid pairing code' }));
    const caught: unknown = await pairCamera({ code: 'old' }).catch((error: unknown) => error);
    expect(caught).toMatchObject({ status: 401, code: 'invalid_pairing_code' });
    expect(readToken()).toBe('app');
    expect(listener).not.toHaveBeenCalled();
  });

  it('gets its own camera with the camera token, not the app token', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, camera));
    expect(await getOwnCamera('cam')).toEqual(camera);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/me');
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('rejects a camera 401 but keeps the app token and fires no unauthorized event', async () => {
    saveToken('app');
    stub(() => json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    const caught: unknown = await getOwnCamera('cam').catch((error: unknown) => error);
    expect(caught).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(readToken()).toBe('app');
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('phone calibration requests', () => {
  const calibration: CameraCalibration = {
    imageWidth: 1920,
    imageHeight: 1080,
    points: [
      { x: 960, y: 200.5 },
      { x: 1500, y: 540 },
      { x: 960, y: 900 },
      { x: 420, y: 540 },
    ],
  };

  it('gets the saved calibration with the camera token and an encoded id', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, calibration));
    expect(await getCameraCalibration('a/b', 'cam')).toEqual(calibration);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/a%2Fb/calibration');
    expect(fetch.mock.calls[0]?.[1]?.method).toBeUndefined();
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('turns a 404 into null', async () => {
    stub(() => json(404, { error: 'not_found', message: 'Not found' }));
    expect(await getCameraCalibration('c1', 'cam')).toBeNull();
  });

  it('passes other errors on', async () => {
    stub(() => json(403, { error: 'camera_forbidden', message: 'Forbidden' }));
    await expect(getCameraCalibration('c1', 'cam')).rejects.toMatchObject({ status: 403, code: 'camera_forbidden' });
  });

  it('saves with a JSON PUT and the camera token', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, calibration));
    expect(await saveCameraCalibration('c1', calibration, 'cam')).toEqual(calibration);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/c1/calibration');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('PUT');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(calibration));
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('content-type')).toBe('application/json');
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('rejects a camera 401 on both calls without logging out the app', async () => {
    saveToken('app');
    stub(() => json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    await expect(getCameraCalibration('c1', 'cam')).rejects.toMatchObject({ status: 401 });
    await expect(saveCameraCalibration('c1', calibration, 'cam')).rejects.toMatchObject({ status: 401 });
    expect(readToken()).toBe('app');
    expect(listener).not.toHaveBeenCalled();
  });
});
