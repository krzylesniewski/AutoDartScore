import type { Detection } from '@autoscore/vision';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDetectorWorker, rgbaFrame, stubDetector } from '../test/fake-detector';
import { createDetectorClient, DETECT_TIMEOUT_MS } from './detector-client';

const before = rgbaFrame(4, 4, 10);
const after = rgbaFrame(4, 4, 200);

const READ: Detection = { kind: 'dart', hit: { segment: 20, multiplier: 3 }, confidence: 0.9, candidates: [] };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createDetectorClient', () => {
  it('posts each request with its own id and resolves each answer by id, also out of order', async () => {
    let releaseFirst: (detection: Detection) => void = () => undefined;
    const detector = stubDetector([
      () =>
        new Promise<Detection>((resolve) => {
          releaseFirst = resolve;
        }),
      { kind: 'removal' },
    ]);
    const worker = fakeDetectorWorker(detector);
    const client = createDetectorClient(worker);

    const first = client.detect({ before, after, calibration: null });
    const second = client.detect({ before: after, after: before, calibration: null });
    await expect(second).resolves.toEqual({ kind: 'removal' });
    releaseFirst(READ);
    await expect(first).resolves.toEqual(READ);
    expect(worker.requests.map((request) => request.id)).toEqual([1, 2]);
    expect(worker.requests[0]).toMatchObject({ before, after, calibration: null });
  });

  it('rejects with the error the worker sends back', async () => {
    const client = createDetectorClient(fakeDetectorWorker(stubDetector([() => Promise.reject(new Error('zła klatka'))])));
    await expect(client.detect({ before, after, calibration: null })).rejects.toThrow('zła klatka');
  });

  it('rejects a frame with the wrong data size through the protocol', async () => {
    const client = createDetectorClient(fakeDetectorWorker(stubDetector([READ])));
    await expect(client.detect({ before: { ...before, data: new Uint8Array(3) }, after, calibration: null })).rejects.toThrow(
      'Frame before 4x4 needs 64 bytes',
    );
  });

  it('resolves an answer that comes just before the timeout', async () => {
    let release: (detection: Detection) => void = () => undefined;
    const pending = new Promise<Detection>((resolve) => {
      release = resolve;
    });
    const client = createDetectorClient(fakeDetectorWorker(stubDetector([() => pending])));
    const result = client.detect({ before, after, calibration: null });
    await vi.advanceTimersByTimeAsync(DETECT_TIMEOUT_MS - 1);
    release(READ);
    await expect(result).resolves.toEqual(READ);
    expect(DETECT_TIMEOUT_MS).toBe(10_000);
  });

  it('rejects after the timeout and ignores a late answer', async () => {
    let release: (detection: Detection) => void = () => undefined;
    const pending = new Promise<Detection>((resolve) => {
      release = resolve;
    });
    const worker = fakeDetectorWorker(stubDetector([() => pending]));
    const client = createDetectorClient(worker);
    const result = client.detect({ before, after, calibration: null }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(DETECT_TIMEOUT_MS);
    const error = await result;
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).toContain('timed out');
    release(READ);
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.requests).toHaveLength(1);
  });

  it('terminates the worker on dispose and rejects open and later requests', async () => {
    const worker = fakeDetectorWorker(stubDetector([() => new Promise<Detection>(() => undefined)]));
    const client = createDetectorClient(worker);
    const open = client.detect({ before, after, calibration: null });
    client.dispose();
    expect(worker.terminated).toBe(true);
    await expect(open).rejects.toThrow('disposed');
    await expect(client.detect({ before, after, calibration: null })).rejects.toThrow('disposed');
  });
});
