import type { CameraCalibration, HitEvent, ThrowResult } from '@autoscore/schema';
import { createDartWatcher, type Detection, type WatchEvent } from '@autoscore/vision';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, getCameraActiveMatch, postThrowAsCamera, uploadCameraPhoto } from '../api/client';
import { fakeDetectorWorker, rgbaFrame, stubDetector } from '../test/fake-detector';
import { captureBoardShot } from './board-photo';
import { createDetectorClient, type DetectorClient } from './detector-client';
import { HIT_RETRY_MS } from './hit-uploads';
import { usePhotoCollector } from './use-photo-collector';

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  getCameraActiveMatch: vi.fn(),
  uploadCameraPhoto: vi.fn(),
  postThrowAsCamera: vi.fn(),
}));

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

let events: WatchEvent[];
let shots: number;
let liveHits: boolean;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  events = [];
  shots = 0;
  liveHits = false;
  vi.mocked(createDartWatcher).mockReturnValue({ push: () => events.shift() ?? null, reset: () => undefined });
  vi.mocked(getCameraActiveMatch).mockImplementation(() => Promise.resolve({ match: { id: 'm1' }, liveHits }));
  vi.mocked(uploadCameraPhoto).mockImplementation((cameraId, body) =>
    Promise.resolve({ ...body, id: body.photoId, cameraId, receivedAt: body.takenAt, bytes: 4 }),
  );
  vi.mocked(captureBoardShot).mockImplementation(() => {
    shots += 1;
    return Promise.resolve({ frame: rgbaFrame(2, 2, shots), image: '/9j/2Q==' });
  });
  vi.mocked(postThrowAsCamera).mockImplementation((_matchId, hit) => Promise.resolve({ throw: hit } as unknown as ThrowResult));
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:photo') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(uploadCameraPhoto).mockReset();
  vi.mocked(postThrowAsCamera).mockReset();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

const noDetector = () => {
  throw new Error('The detector must not run');
};

function renderCollector(detector: () => DetectorClient = noDetector) {
  const video = { current: { videoWidth: 1920, videoHeight: 1080 } as HTMLVideoElement };
  return renderHook(() => usePhotoCollector({ video, live: true, cameraId: 'c1', token: 'cam', calibration, detector }));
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

// Wysłane zdjęcia jako [kamera, token, gra, seria, lotka].
function sent() {
  return vi.mocked(uploadCameraPhoto).mock.calls.map(([cameraId, body, token]) => [cameraId, token, body.matchId, body.series, body.dart]);
}

describe('usePhotoCollector', () => {
  it('sends each photo with its series, the empty board together with the first dart', async () => {
    const { result } = renderCollector();
    await step(0);
    expect(result.current.match).toEqual({ id: 'm1' });
    await removal();
    expect(sent()).toEqual([]);
    await dart(1);
    await dart(2);
    await dart(3);
    await removal();
    await dart(1);
    expect(sent()).toEqual([
      ['c1', 'cam', 'm1', 1, 0],
      ['c1', 'cam', 'm1', 1, 1],
      ['c1', 'cam', 'm1', 1, 2],
      ['c1', 'cam', 'm1', 1, 3],
      ['c1', 'cam', 'm1', 2, 0],
      ['c1', 'cam', 'm1', 2, 1],
    ]);
    expect(result.current.sent).toBe(6);
    expect(result.current.lastPhoto).toEqual({ url: 'blob:photo', series: 2, dart: 1 });
  });

  it('sends the series opened at the watch start without the empty board, because darts may still be in the board', async () => {
    renderCollector();
    await step(0);
    events.push({ kind: 'start', frame });
    await step(1000);
    await dart(1);
    await dart(2);
    await removal();
    await dart(1);
    expect(sent()).toEqual([
      ['c1', 'cam', 'm1', 1, 1],
      ['c1', 'cam', 'm1', 1, 2],
      ['c1', 'cam', 'm1', 2, 0],
      ['c1', 'cam', 'm1', 2, 1],
    ]);
  });

  it('does not send a series without darts', async () => {
    renderCollector();
    await step(0);
    await removal();
    await removal();
    await dart(1);
    expect(sent()).toEqual([
      ['c1', 'cam', 'm1', 1, 0],
      ['c1', 'cam', 'm1', 1, 1],
    ]);
  });

  it('numbers series through the whole match without asking the server at each dart', async () => {
    renderCollector();
    await step(0);
    for (let turn = 0; turn < 4; turn += 1) {
      await removal();
      await dart(1);
    }
    expect(
      sent()
        .filter(([, , , , number]) => number === 1)
        .map(([, , , series]) => series),
    ).toEqual([1, 2, 3, 4]);
    // Tylko odpytanie na starcie i po 5 s, bez zapytań przy lotkach.
    expect(vi.mocked(getCameraActiveMatch)).toHaveBeenCalledTimes(2);
  });

  it('drops the empty board of an open series when the match ends', async () => {
    const { result } = renderCollector();
    await step(0);
    await removal();
    vi.mocked(getCameraActiveMatch).mockImplementation(() => Promise.resolve({ match: null, liveHits: false }));
    await step(5000);
    expect(result.current.match).toBeNull();
    await dart(1);
    expect(sent()).toEqual([]);
  });
});

describe('usePhotoCollector with live hits', () => {
  const READ: Detection = {
    kind: 'dart',
    hit: { segment: 20, multiplier: 3 },
    confidence: 0.87,
    candidates: [
      { segment: 20, multiplier: 3, probability: 0.87 },
      { segment: 5, multiplier: 3, probability: 0.1 },
    ],
    tip: { x: 212.5, y: 140 },
  };

  function detectorOf(results: Parameters<typeof stubDetector>[0]) {
    const stub = stubDetector(results);
    const factory = vi.fn((): DetectorClient => createDetectorClient(fakeDetectorWorker(stub)));
    return { stub, factory };
  }

  function hits(): HitEvent[] {
    return vi.mocked(postThrowAsCamera).mock.calls.map(([matchId, hit, token]) => {
      expect([matchId, token]).toEqual([hit.matchId, 'cam']);
      return hit;
    });
  }

  function photoIds(): string[] {
    return vi.mocked(uploadCameraPhoto).mock.calls.map(([, body]) => body.photoId);
  }

  it('sends one hit per dart with the phone source, the photo id, the sequence and the review with the tip', async () => {
    liveHits = true;
    const { stub, factory } = detectorOf([READ]);
    const { result } = renderCollector(factory);
    await step(0);
    expect(result.current.liveHits).toBe(true);
    await removal();
    await dart(1);

    const [hit] = hits();
    expect(hits()).toHaveLength(1);
    expect(hit).toMatchObject({
      matchId: 'm1',
      source: 'phone-c1',
      sequence: 1,
      segment: 20,
      multiplier: 3,
      confidence: 0.87,
      photoId: photoIds()[1],
      review: { reason: 'low_confidence', candidates: READ.kind === 'dart' ? READ.candidates : [], tip: { x: 212.5, y: 140 } },
    });
    expect(hit?.detectedAt).toBe(vi.mocked(uploadCameraPhoto).mock.calls[1]?.[1].takenAt);
    // Klatka „przed” to ujęcie z wyjęcia lotek, „po” to ujęcie lotki, oba w pikselach wycinka.
    expect(stub.inputs.map(({ before, after }) => [before.data[0], after.data[0]])).toEqual([[1, 2]]);
    expect(stub.inputs[0]?.calibration).toEqual(vi.mocked(uploadCameraPhoto).mock.calls[1]?.[1].calibration);
    expect(result.current.lastRead).toEqual({ hit: { segment: 20, multiplier: 3 }, confidence: 0.87 });
    expect(result.current.hits).toEqual({ sent: 1, pending: 0, failed: 0 });
  });

  it('numbers hits across series and uses the last dart as the next before frame', async () => {
    liveHits = true;
    const { stub, factory } = detectorOf([READ, READ, READ]);
    renderCollector(factory);
    await step(0);
    await removal();
    await dart(1);
    await dart(2);
    await removal();
    await dart(1);
    expect(hits().map((hit) => hit.sequence)).toEqual([1, 2, 4]);
    expect(stub.inputs.map(({ before, after }) => [before.data[0], after.data[0]])).toEqual([
      [1, 2],
      [2, 3],
      [4, 5],
    ]);
  });

  it('sends a dart without a read field as a pending miss with no candidates', async () => {
    liveHits = true;
    const { factory } = detectorOf([{ kind: 'dart', hit: null, confidence: 0.3, candidates: [], reason: 'occlusion' }]);
    const { result } = renderCollector(factory);
    await step(0);
    await removal();
    await dart(1);
    expect(hits()).toEqual([
      expect.objectContaining({ segment: 0, multiplier: 0, confidence: 0, review: { reason: 'occlusion', candidates: [] } }),
    ]);
    expect(result.current.lastRead).toEqual({ hit: null, confidence: 0 });
  });

  it('sends a detector error as a pending miss so the dart order stays right', async () => {
    liveHits = true;
    const { factory } = detectorOf([() => Promise.reject(new Error('zepsuty detektor')), READ]);
    renderCollector(factory);
    await step(0);
    await removal();
    await dart(1);
    await dart(2);
    expect(hits().map((hit) => [hit.sequence, hit.segment, hit.confidence])).toEqual([
      [1, 0, 0],
      [2, 20, 0.87],
    ]);
  });

  it('sends nothing when the detector sees no dart or a removal', async () => {
    liveHits = true;
    const { stub, factory } = detectorOf([{ kind: 'none' }, { kind: 'removal' }]);
    const { result } = renderCollector(factory);
    await step(0);
    await removal();
    await dart(1);
    await dart(2);
    expect(stub.inputs).toHaveLength(2);
    expect(hits()).toEqual([]);
    expect(result.current.lastRead).toBeNull();
  });

  it('does not run the detector while the switch is off and collects photos as before', async () => {
    const { factory } = detectorOf([READ]);
    const { result } = renderCollector(factory);
    await step(0);
    expect(result.current.liveHits).toBe(false);
    await removal();
    await dart(1);
    expect(sent()).toEqual([
      ['c1', 'cam', 'm1', 1, 0],
      ['c1', 'cam', 'm1', 1, 1],
    ]);
    expect(factory).not.toHaveBeenCalled();
    expect(hits()).toEqual([]);
  });

  it('follows the switch from the next poll', async () => {
    const { factory } = detectorOf([READ]);
    const { result } = renderCollector(factory);
    await step(0);
    liveHits = true;
    await step(5000);
    expect(result.current.liveHits).toBe(true);
    await removal();
    await dart(1);
    expect(hits()).toHaveLength(1);
  });

  it('sends hits in dart order even when the first detection is slower', async () => {
    liveHits = true;
    const slow = () =>
      new Promise<Detection>((resolve) => {
        setTimeout(() => resolve({ ...READ, hit: { segment: 1, multiplier: 1 } }), 3000);
      });
    const { factory } = detectorOf([slow, READ]);
    renderCollector(factory);
    await step(0);
    await removal();
    events.push({ kind: 'dart', dart: 1, frame }, { kind: 'dart', dart: 2, frame });
    await step(4000);
    expect(hits().map((hit) => [hit.sequence, hit.segment])).toEqual([
      [1, 1],
      [2, 20],
    ]);
  });

  it('retries a hit with the same event id after a 5xx and drops it after 409 camera_hits_off', async () => {
    liveHits = true;
    vi.mocked(postThrowAsCamera)
      .mockRejectedValueOnce(new ApiRequestError(503, 'http_error', 'HTTP 503'))
      .mockRejectedValueOnce(new ApiRequestError(409, 'camera_hits_off', 'off'));
    const { factory } = detectorOf([READ, READ]);
    const { result } = renderCollector(factory);
    await step(0);
    await removal();
    await dart(1);
    await step(HIT_RETRY_MS);
    // Pierwsza próba dostała 503, powtórka tego samego trafienia 409, więc trafienie odpada.
    const [first, retried] = hits();
    expect(retried).toEqual(first);
    await dart(2);
    expect(hits().map((hit) => hit.sequence)).toEqual([1, 1, 2]);
    expect(result.current.hits).toEqual({ sent: 1, pending: 0, failed: 1 });
  });

  it('leaves the photo id out when the photo could not be encoded', async () => {
    liveHits = true;
    vi.mocked(captureBoardShot).mockImplementation(() => {
      shots += 1;
      return Promise.resolve({ frame: rgbaFrame(2, 2, shots), image: null });
    });
    const { factory } = detectorOf([READ]);
    renderCollector(factory);
    await step(0);
    await removal();
    await dart(1);
    expect(sent()).toEqual([]);
    expect(hits()[0]).not.toHaveProperty('photoId');
    expect(hits()[0]?.segment).toBe(20);
  });

  it('keeps going without a detector when the worker cannot start', async () => {
    liveHits = true;
    const factory = vi.fn((): DetectorClient => {
      throw new Error('Worker is not supported');
    });
    renderCollector(factory);
    await step(0);
    await removal();
    await dart(1);
    await dart(2);
    expect(hits().map((hit) => [hit.sequence, hit.confidence])).toEqual([
      [1, 0],
      [2, 0],
    ]);
    expect(sent()).toHaveLength(3);
  });
});
