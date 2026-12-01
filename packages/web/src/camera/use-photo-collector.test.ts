import type { CameraCalibration } from '@autoscore/schema';
import { createDartWatcher, type WatchEvent } from '@autoscore/vision';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCameraActiveMatch, uploadCameraPhoto } from '../api/client';
import { usePhotoCollector } from './use-photo-collector';

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  getCameraActiveMatch: vi.fn(),
  uploadCameraPhoto: vi.fn(),
}));

// jsdom nie ma kanwy, więc zdjęcie i klatkę analizy podaje atrapa.
vi.mock('./board-photo', () => ({
  captureBoardPhoto: vi.fn(() => Promise.resolve('/9j/2Q==')),
  sampleWatchFrame: vi.fn((_video: unknown, _crop: unknown, _canvas: unknown, timestamp: number) => ({
    width: 320,
    height: 180,
    data: new Uint8Array(320 * 180 * 4),
    timestamp,
  })),
}));

vi.mock('@autoscore/vision', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@autoscore/vision')>()),
  createDartWatcher: vi.fn(),
}));

const calibration: CameraCalibration = {
  imageWidth: 1920,
  imageHeight: 1080,
  points: [
    { x: 960, y: 200 },
    { x: 1300, y: 540 },
    { x: 960, y: 880 },
    { x: 620, y: 540 },
  ],
};

const frame = { width: 320, height: 180, data: new Uint8Array(0), timestamp: 0 };

let server: number;
let events: WatchEvent[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  server = 1;
  events = [];
  vi.mocked(createDartWatcher).mockReturnValue({ push: () => events.shift() ?? null, reset: () => undefined });
  vi.mocked(getCameraActiveMatch).mockImplementation(() => Promise.resolve({ match: { id: 'm1', turn: server, photographedTurn: null } }));
  vi.mocked(uploadCameraPhoto).mockImplementation((cameraId, body) =>
    Promise.resolve({ ...body, id: body.photoId, cameraId, receivedAt: body.takenAt, bytes: 4 }),
  );
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:photo') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(uploadCameraPhoto).mockReset();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

function renderCollector() {
  const video = { current: { videoWidth: 1920, videoHeight: 1080 } as HTMLVideoElement };
  return renderHook(() => usePhotoCollector({ video, live: true, cameraId: 'c1', token: 'cam', calibration }));
}

async function step(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function removal(): Promise<void> {
  events.push({ kind: 'cleared', frame });
  await step(1000);
}

async function dart(n: 1 | 2 | 3): Promise<void> {
  events.push({ kind: 'dart', dart: n, frame, landedAfter: performance.now() });
  await step(3000);
}

async function turn(): Promise<void> {
  await dart(1);
  await dart(2);
  await dart(3);
}

describe('usePhotoCollector', () => {
  it('holds a series until the removal and sends it with the turn from the server, the first series stays unsent', async () => {
    const { result } = renderCollector();
    await step(1000);
    expect(result.current.match).toEqual({ id: 'm1', turn: 1, photographedTurn: null });
    await removal();

    await turn();
    expect(result.current.lastPhoto).toEqual({ url: 'blob:photo', turn: 'pending', dart: 3 });
    server = 2;
    await removal();
    expect(uploadCameraPhoto).not.toHaveBeenCalled();
    expect(result.current.unlabelled).toBe(4);

    await turn();
    await removal();
    await step(0);
    const sent = vi
      .mocked(uploadCameraPhoto)
      .mock.calls.map(([cameraId, body, token]) => [cameraId, token, body.matchId, body.turn, body.dart]);
    expect(sent).toEqual([
      ['c1', 'cam', 'm1', 2, 0],
      ['c1', 'cam', 'm1', 2, 1],
      ['c1', 'cam', 'm1', 2, 2],
      ['c1', 'cam', 'm1', 2, 3],
    ]);
    expect(result.current.sent).toBe(4);
    expect(result.current.lastPhoto).toEqual({ url: 'blob:photo', turn: 'pending', dart: 0 });
  });

  it('keeps a series unsent without a server answer after its removal and counts its photos', async () => {
    const { result } = renderCollector();
    await step(1000);
    await removal();
    await turn();
    server = 2;
    await removal();
    await dart(1);
    vi.mocked(getCameraActiveMatch).mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    await removal();
    expect(result.current.unlabelled).toBe(6);
    expect(uploadCameraPhoto).not.toHaveBeenCalled();
  });

  it('drops the open series when the match ends', async () => {
    const { result } = renderCollector();
    await step(1000);
    await removal();
    await turn();
    vi.mocked(getCameraActiveMatch).mockImplementation(() => Promise.resolve({ match: null }));
    await step(1000);
    expect(result.current.match).toBeNull();
    expect(result.current.unlabelled).toBe(4);
  });
});
