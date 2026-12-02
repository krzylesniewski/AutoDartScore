import type { CameraCalibration } from '@autoscore/schema';
import { createDartWatcher, type Detection, type WatchEvent } from '@autoscore/vision';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDetectorWorker, rgbaFrame, stubDetector } from '../test/fake-detector';
import { captureBoardShot } from './board-photo';
import { createDetectorClient, type DetectorClient } from './detector-client';
import { useDartCheck } from './use-dart-check';
import { WATCH_SAMPLE_MS } from './use-photo-collector';

// jsdom nie ma kanwy, więc zdjęcie i klatkę analizy podaje atrapa. Każde ujęcie ma inną klatkę, po wartości pikseli.
vi.mock('./board-photo', () => ({
  captureBoardShot: vi.fn(),
  jpegBlob: vi.fn(() => new Blob()),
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
const T20: Detection = { kind: 'dart', hit: { segment: 20, multiplier: 3 }, confidence: 0.93, candidates: [], tip: { x: 100, y: 80 } };
const S5: Detection = { kind: 'dart', hit: { segment: 5, multiplier: 1 }, confidence: 0.6, candidates: [], reason: 'near_wire' };

let events: WatchEvent[];
let shots: number;
let urls: number;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  events = [];
  shots = 0;
  urls = 0;
  vi.mocked(createDartWatcher).mockReturnValue({ push: () => events.shift() ?? null, reset: () => undefined });
  vi.mocked(captureBoardShot).mockImplementation(() => {
    shots += 1;
    return Promise.resolve({ frame: rgbaFrame(2, 2, shots), image: '/9j/2Q==' });
  });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => {
      urls += 1;
      return `blob:check/${urls}`;
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

function detectorOf(results: Parameters<typeof stubDetector>[0]) {
  const detector = stubDetector(results);
  const clients: DetectorClient[] = [];
  const factory = vi.fn(() => {
    const client = createDetectorClient(fakeDetectorWorker(detector), 1000);
    vi.spyOn(client, 'dispose');
    clients.push(client);
    return client;
  });
  return { detector, factory, clients };
}

function renderCheck(detector: () => DetectorClient, size = { videoWidth: 1920, videoHeight: 1080 }) {
  const video = { current: size as HTMLVideoElement };
  return renderHook(() => useDartCheck({ video, calibration, detector }));
}

async function step(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function emit(event: WatchEvent): Promise<void> {
  events.push(event);
  await step(WATCH_SAMPLE_MS * 4);
}

const cleared = (): WatchEvent => ({ kind: 'cleared', frame });
const dart = (n: 1 | 2 | 3): WatchEvent => ({ kind: 'dart', dart: n, frame });

describe('useDartCheck', () => {
  it('waits for a dart, then shows the photo and the read of the frame against the empty board', async () => {
    const { detector, factory } = detectorOf([T20]);
    const { result } = renderCheck(factory);
    expect(result.current.state).toEqual({ status: 'waiting' });

    await emit(cleared());
    expect(factory).not.toHaveBeenCalled();
    await emit(dart(1));

    expect(detector.inputs).toHaveLength(1);
    expect(detector.inputs[0]?.before.data[0]).toBe(1);
    expect(detector.inputs[0]?.after.data[0]).toBe(2);
    expect(result.current.state).toEqual({
      status: 'read',
      dart: 1,
      photo: expect.objectContaining({ url: 'blob:check/1' }) as unknown,
      detection: T20,
    });
    expect(result.current.sizeMismatch).toBe(false);
  });

  it('ignores darts while a read is shown and compares the next dart with the last dart frame', async () => {
    const { detector, factory } = detectorOf([T20, S5]);
    const { result } = renderCheck(factory);
    await emit(cleared());
    await emit(dart(1));
    await emit(dart(2));
    expect(detector.inputs).toHaveLength(1);
    expect(result.current.state).toMatchObject({ dart: 1, detection: T20 });

    act(() => result.current.next());
    expect(result.current.state).toEqual({ status: 'waiting' });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:check/1');

    await emit(dart(2));
    expect(detector.inputs).toHaveLength(2);
    expect(detector.inputs[1]?.before.data[0]).toBe(2);
    expect(result.current.state).toMatchObject({ status: 'read', dart: 2, detection: S5, photo: { url: 'blob:check/2' } });
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('shows a dart without an empty board frame as a dart without a read and does not start the detector', async () => {
    const { factory } = detectorOf([T20]);
    const { result } = renderCheck(factory);
    await emit(dart(1));
    expect(factory).not.toHaveBeenCalled();
    expect(result.current.state).toMatchObject({ status: 'read', dart: 1, detection: null });
  });

  it('shows a detector error as a dart without a read', async () => {
    const { factory } = detectorOf([() => Promise.reject(new Error('boom'))]);
    const { result } = renderCheck(factory);
    await emit(cleared());
    await emit(dart(1));
    expect(result.current.state).toMatchObject({ status: 'read', detection: null });
  });

  it('shows a dart without a read when the detector cannot start', async () => {
    const { result } = renderCheck(() => {
      throw new Error('no worker');
    });
    await emit(cleared());
    await emit(dart(1));
    expect(result.current.state).toMatchObject({ status: 'read', detection: null });
  });

  it('reports a camera size other than the calibration and does not take photos', async () => {
    const { factory } = detectorOf([T20]);
    const { result } = renderCheck(factory, { videoWidth: 1280, videoHeight: 720 });
    await emit(cleared());
    await emit(dart(1));
    expect(result.current.sizeMismatch).toBe(true);
    expect(captureBoardShot).not.toHaveBeenCalled();
    expect(result.current.state).toEqual({ status: 'waiting' });
  });

  it('closes the detector and frees the photo on unmount', async () => {
    const { factory, clients } = detectorOf([T20]);
    const { unmount } = renderCheck(factory);
    await emit(cleared());
    await emit(dart(1));
    unmount();
    expect(clients[0]?.dispose).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:check/1');
  });
});
