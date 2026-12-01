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

let leg: number;
let events: WatchEvent[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  leg = 0;
  events = [];
  vi.mocked(createDartWatcher).mockReturnValue({ push: () => events.shift() ?? null, reset: () => undefined });
  vi.mocked(getCameraActiveMatch).mockImplementation(() => Promise.resolve({ match: { id: 'm1', legIndex: leg } }));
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
  events.push({ kind: 'dart', dart: n, frame });
  await step(1000);
}

// Wysłane zdjęcia jako [kamera, token, gra, leg, seria, lotka].
function sent() {
  return vi
    .mocked(uploadCameraPhoto)
    .mock.calls.map(([cameraId, body, token]) => [cameraId, token, body.matchId, body.legIndex, body.series, body.dart]);
}

describe('usePhotoCollector', () => {
  it('sends each photo with its leg and series, the empty board together with the first dart', async () => {
    const { result } = renderCollector();
    await step(0);
    expect(result.current.match).toEqual({ id: 'm1', legIndex: 0 });
    await removal();
    expect(sent()).toEqual([]);
    await dart(1);
    await dart(2);
    await dart(3);
    await removal();
    await dart(1);
    expect(sent()).toEqual([
      ['c1', 'cam', 'm1', 0, 1, 0],
      ['c1', 'cam', 'm1', 0, 1, 1],
      ['c1', 'cam', 'm1', 0, 1, 2],
      ['c1', 'cam', 'm1', 0, 1, 3],
      ['c1', 'cam', 'm1', 0, 2, 0],
      ['c1', 'cam', 'm1', 0, 2, 1],
    ]);
    expect(result.current.sent).toBe(6);
    expect(result.current.lastPhoto).toEqual({ url: 'blob:photo', legIndex: 0, series: 2, dart: 1 });
  });

  it('does not send a series without darts', async () => {
    renderCollector();
    await step(0);
    await removal();
    await removal();
    await dart(1);
    expect(sent()).toEqual([
      ['c1', 'cam', 'm1', 0, 1, 0],
      ['c1', 'cam', 'm1', 0, 1, 1],
    ]);
  });

  it('takes the leg of a series from the server answer at its first dart', async () => {
    renderCollector();
    await step(0);
    await removal();
    await dart(1);
    await removal();
    // Wynik kończący leg 0 trafia na serwer po wyjęciu lotek, ale przed pierwszą lotką następnego lega.
    leg = 1;
    await dart(1);
    expect(sent().map(([, , , legIndex, series, number]) => [legIndex, series, number])).toEqual([
      [0, 1, 0],
      [0, 1, 1],
      [1, 1, 0],
      [1, 1, 1],
    ]);
  });

  it('drops the empty board of an open series when the match ends', async () => {
    const { result } = renderCollector();
    await step(0);
    await removal();
    vi.mocked(getCameraActiveMatch).mockImplementation(() => Promise.resolve({ match: null }));
    await step(5000);
    expect(result.current.match).toBeNull();
    await dart(1);
    expect(sent()).toEqual([]);
  });
});
