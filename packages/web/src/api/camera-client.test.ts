import type { CameraCalibration, HitEvent, UploadCameraPhotoRequest } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiRequestError,
  disconnectCamera,
  deleteCameraPhotoExport,
  downloadCameraPhotos,
  getCameraActiveMatch,
  getCameraCalibration,
  getCameraPhotoExport,
  getCameraPhotoSummary,
  getMatchAsCamera,
  getOwnCamera,
  getThrowPhoto,
  getThrowPhotoAsCamera,
  listCameras,
  pairCamera,
  postThrowAsCamera,
  requestPairingCode,
  PHOTO_EXPORT_TIMEOUT_MS,
  saveCameraCalibration,
  updateCamera,
  uploadCameraPhoto,
  verifyThrowAsCamera,
} from './client';
import { reviewedThrow, snapshot } from '../test/snapshots';
import { UNAUTHORIZED_EVENT, clearToken, readToken, saveToken } from './session';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const camera = {
  id: '0123456789abcdef',
  name: null,
  pairedAt: '2026-11-30T18:00:00.000Z',
  lastSeenAt: '2026-11-30T18:05:00.000Z',
  liveHits: true,
};

const EXPORT_ID = '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69';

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

  it('switches live hits with a JSON PATCH and the app token', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, { ...camera, liveHits: false }));
    expect(await updateCamera('a/b', { liveHits: false })).toEqual({ ...camera, liveHits: false });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/a%2Fb');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('PATCH');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ liveHits: false }));
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('content-type')).toBe('application/json');
    expect(header(fetch)).toBe('Bearer app');
  });

  it('gets the photo of a throw as a blob with the app token', async () => {
    saveToken('app');
    const fetch = stub(
      () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { status: 200, headers: { 'content-type': 'image/jpeg' } }),
    );
    const blob = await getThrowPhoto('m 1', 't/1');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/matches/m%201/throws/t%2F1/photo');
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(header(fetch)).toBe('Bearer app');
  });

  it('maps a missing throw photo to a 404 and logs out on an app 401', async () => {
    saveToken('app');
    stub(() => json(404, { error: 'not_found', message: 'Photo not found' }));
    await expect(getThrowPhoto('m1', 't1')).rejects.toMatchObject({ status: 404, code: 'not_found' });
    stub(() => new Response('Bad gateway', { status: 502 }));
    await expect(getThrowPhoto('m1', 't1')).rejects.toMatchObject({ status: 502, code: 'http_error' });
    stub(() => json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    await expect(getThrowPhoto('m1', 't1')).rejects.toMatchObject({ status: 401 });
    expect(readToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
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

describe('phone photo requests', () => {
  const body: UploadCameraPhotoRequest = {
    photoId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
    matchId: 'm1',
    series: 2,
    dart: 1,
    takenAt: '2026-12-01T18:00:00.000Z',
    calibration: {
      imageWidth: 400,
      imageHeight: 300,
      points: [
        { x: 200, y: 20 },
        { x: 380, y: 150 },
        { x: 200, y: 280 },
        { x: 20, y: 150 },
      ],
    },
    image: '/9j/2wBDAA==',
  };
  const stored = {
    id: body.photoId,
    cameraId: '0123456789abcdef',
    matchId: 'm1',
    series: 2,
    dart: 1,
    takenAt: body.takenAt,
    receivedAt: '2026-12-01T18:00:01.000Z',
    bytes: 8,
  };

  it('gets the active match with the camera token', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, { match: { id: 'm1' }, liveHits: true }));
    expect(await getCameraActiveMatch('a/b', 'cam')).toEqual({ match: { id: 'm1' }, liveHits: true });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/a%2Fb/active-match');
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('uploads a photo with a JSON POST and the camera token', async () => {
    saveToken('app');
    const fetch = stub(() => json(201, stored));
    expect(await uploadCameraPhoto('c1', body, 'cam')).toEqual(stored);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/c1/photos');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(body));
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('content-type')).toBe('application/json');
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('rejects a camera 401 on both phone calls without logging out the app', async () => {
    saveToken('app');
    stub(() => json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    await expect(getCameraActiveMatch('c1', 'cam')).rejects.toMatchObject({ status: 401 });
    await expect(uploadCameraPhoto('c1', body, 'cam')).rejects.toMatchObject({ status: 401 });
    expect(readToken()).toBe('app');
    expect(listener).not.toHaveBeenCalled();
  });

  it('gets the photo summary with the app token', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, { photos: 4, labelled: 3, bytes: 900 }));
    expect(await getCameraPhotoSummary('c1')).toEqual({ photos: 4, labelled: 3, bytes: 900 });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/c1/photos');
    expect(header(fetch)).toBe('Bearer app');
  });

  it('downloads the ZIP with the app token and its own timeout', async () => {
    saveToken('app');
    const fetch = stub(
      () =>
        new Response(new Uint8Array([0x50, 0x4b, 5, 6]), {
          status: 200,
          headers: { 'content-type': 'application/zip', 'x-autoscore-export-id': EXPORT_ID },
        }),
    );
    const { blob, exportId } = await downloadCameraPhotos('a/b');
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([0x50, 0x4b, 5, 6]));
    expect(exportId).toBe(EXPORT_ID);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/cameras/a%2Fb/photos/export');
    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(header(fetch)).toBe('Bearer app');
    expect(PHOTO_EXPORT_TIMEOUT_MS).toBe(300_000);
  });

  it('gives no export id when the response has no export header', async () => {
    stub(() => new Response(new Uint8Array([0x50, 0x4b, 5, 6]), { status: 200 }));
    expect((await downloadCameraPhotos('c1')).exportId).toBeNull();
  });

  it('reads an export with the app token', async () => {
    saveToken('app');
    const record = { id: EXPORT_ID, cameraId: 'c1', createdAt: '2026-12-01T18:30:00.000Z', photos: 42, bytes: 4_404_019 };
    const fetch = stub(() => json(200, record));
    expect(await getCameraPhotoExport('a/b', EXPORT_ID)).toEqual(record);
    expect(fetch.mock.calls[0]?.[0]).toBe(`/api/cameras/a%2Fb/photos/exports/${EXPORT_ID}`);
    expect(header(fetch)).toBe('Bearer app');
  });

  it('deletes an export with an authenticated DELETE and parses the freed counts', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, { photos: 42, bytes: 4_404_019 }));
    expect(await deleteCameraPhotoExport('c1', EXPORT_ID)).toEqual({ photos: 42, bytes: 4_404_019 });
    expect(fetch.mock.calls[0]?.[0]).toBe(`/api/cameras/c1/photos/exports/${EXPORT_ID}`);
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('DELETE');
    expect(header(fetch)).toBe('Bearer app');
  });

  it('maps a missing export to ApiRequestError', async () => {
    saveToken('app');
    stub(() => json(404, { error: 'not_found', message: 'Photo export not found' }));
    await expect(deleteCameraPhotoExport('c1', EXPORT_ID)).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });

  it('maps a download error to ApiRequestError', async () => {
    saveToken('app');
    stub(() => json(503, { error: 'photos_disabled', message: 'Photo storage is not configured' }));
    const caught: unknown = await downloadCameraPhotos('c1').catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(ApiRequestError);
    expect(caught).toMatchObject({ status: 503, code: 'photos_disabled' });
    expect(readToken()).toBe('app');
  });

  it('maps a download error without a JSON body to http_error', async () => {
    stub(() => new Response('Bad gateway', { status: 502 }));
    await expect(downloadCameraPhotos('c1')).rejects.toMatchObject({ status: 502, code: 'http_error' });
  });

  it('logs out on an app 401 during the download', async () => {
    saveToken('app');
    stub(() => json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    await expect(downloadCameraPhotos('c1')).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(readToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('phone review requests', () => {
  const state = snapshot({ id: 'm 1', awaitingReview: true });
  const verified = reviewedThrow('t/1', {
    source: 'camera-1',
    value: { segment: 12, multiplier: 1 },
    review: {
      reason: 'low_confidence',
      flaggedBy: 'system',
      candidates: [],
      resolved: { segment: 12, multiplier: 1, by: 'player', at: '2026-11-30T18:05:00.000Z' },
    },
  });

  it('reads the match with the camera token and an encoded id', async () => {
    saveToken('app');
    const fetch = stub(() => json(200, state));
    expect(await getMatchAsCamera('m 1', 'cam')).toEqual(state);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/matches/m%201');
    expect(fetch.mock.calls[0]?.[1]?.method).toBeUndefined();
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('verifies with a JSON POST, the camera token and no expectedSeq', async () => {
    saveToken('app');
    const result = { throw: verified, events: [], state };
    const fetch = stub(() => json(200, result));
    expect(await verifyThrowAsCamera('m 1', 't/1', { segment: 12, multiplier: 1 }, 'cam')).toEqual(result);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/matches/m%201/throws/t%2F1/verify');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ segment: 12, multiplier: 1 }));
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('passes a 409 on as ApiRequestError with its code', async () => {
    stub(() => json(409, { error: 'throw_not_pending', message: 'Throw t1 is not pending' }));
    await expect(verifyThrowAsCamera('m1', 't1', { segment: 0, multiplier: 0 }, 'cam')).rejects.toMatchObject({
      status: 409,
      code: 'throw_not_pending',
    });
  });

  it('posts a hit with a JSON POST and the camera token', async () => {
    saveToken('app');
    const hit: HitEvent = {
      eventId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
      matchId: 'm 1',
      source: 'phone-0123456789abcdef',
      sequence: 1,
      segment: 20,
      multiplier: 3,
      confidence: 0.9,
      detectedAt: '2026-12-02T18:00:00.000Z',
      photoId: '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69',
    };
    const stored = reviewedThrow('t1');
    const result = {
      throw: { ...hit, id: 't1', matchId: 'm 1', receivedAt: '2026-12-02T18:00:01.000Z' },
      events: [],
      state: { ...state, lastTurnThrows: [stored] },
    };
    const fetch = stub(() => json(201, result));
    expect((await postThrowAsCamera('m 1', hit, 'cam')).throw.photoId).toBe(hit.photoId);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/matches/m%201/throws');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(fetch.mock.calls[0]?.[1]?.body).toBe(JSON.stringify(hit));
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('gets the photo of a throw with the camera token', async () => {
    saveToken('app');
    const fetch = stub(() => new Response(new Uint8Array([0xff, 0xd8]), { status: 200 }));
    expect((await getThrowPhotoAsCamera('m1', 't1', 'cam')).size).toBe(2);
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/matches/m1/throws/t1/photo');
    expect(header(fetch)).toBe('Bearer cam');
  });

  it('passes camera_hits_off on as ApiRequestError', async () => {
    stub(() => json(409, { error: 'camera_hits_off', message: 'Hits are off' }));
    const hit = { eventId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d', matchId: 'm1' } as HitEvent;
    await expect(postThrowAsCamera('m1', hit, 'cam')).rejects.toMatchObject({ status: 409, code: 'camera_hits_off' });
  });

  it('rejects a camera 401 and 403 on both calls without logging out the app', async () => {
    saveToken('app');
    stub(() => json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    await expect(getMatchAsCamera('m1', 'cam')).rejects.toMatchObject({ status: 401 });
    await expect(verifyThrowAsCamera('m1', 't1', { segment: 20, multiplier: 1 }, 'cam')).rejects.toMatchObject({ status: 401 });
    await expect(postThrowAsCamera('m1', { matchId: 'm1' } as HitEvent, 'cam')).rejects.toMatchObject({ status: 401 });
    await expect(getThrowPhotoAsCamera('m1', 't1', 'cam')).rejects.toMatchObject({ status: 401 });
    stub(() => json(403, { error: 'camera_forbidden', message: 'Camera token is not allowed here' }));
    await expect(getMatchAsCamera('m1', 'cam')).rejects.toMatchObject({ status: 403, code: 'camera_forbidden' });
    expect(readToken()).toBe('app');
    expect(listener).not.toHaveBeenCalled();
  });
});
