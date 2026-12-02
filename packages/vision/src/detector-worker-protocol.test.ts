import { describe, expect, it } from 'vitest';
import type { Detector } from './detector.js';
import { attachDetectorWorker, handleDetectorRequest } from './detector-worker-protocol.js';
import type { DetectorRequest, DetectorResponse, DetectorWorkerScope } from './detector-worker-protocol.js';
import type { Frame } from './frame.js';
import { boardPoint, createScene, renderPair, segmentAngle } from './synthetic-scene.js';

function fakeScope(): { scope: DetectorWorkerScope; send(request: DetectorRequest): void; next(): Promise<DetectorResponse> } {
  let listener: ((event: { readonly data: DetectorRequest }) => void) | null = null;
  const waiting: ((response: DetectorResponse) => void)[] = [];
  const posted: DetectorResponse[] = [];
  const scope: DetectorWorkerScope = {
    addEventListener(type, handler) {
      expect(type).toBe('message');
      listener = handler;
    },
    postMessage(message) {
      const resolve = waiting.shift();
      if (resolve === undefined) {
        posted.push(message);
      } else {
        resolve(message);
      }
    },
  };
  return {
    scope,
    send(request) {
      if (listener === null) {
        throw new Error('No message listener');
      }
      listener({ data: request });
    },
    next() {
      const message = posted.shift();
      return message === undefined ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve(message);
    },
  };
}

function frame(width: number, height: number, length = width * height * 4): Frame {
  return { width, height, data: new Uint8Array(length), timestamp: 0 };
}

describe('detector worker protocol', () => {
  it('answers a request with the detection and the same id', async () => {
    const scene = createScene({ side: 'left' });
    const pair = renderPair(scene, { dart: { tip: boardPoint(segmentAngle(11), 60) }, seed: 1 });
    const { scope, send, next } = fakeScope();
    attachDetectorWorker(scope);
    send({ id: 7, before: pair.before, after: pair.after, calibration: scene.calibration });
    const response = await next();
    expect(response.id).toBe(7);
    expect(response).toMatchObject({ detection: { kind: 'dart', hit: { segment: 11, multiplier: 1 } } });
  });

  it('turns a detector error into { id, error }', async () => {
    const broken: Detector = { name: 'broken', detect: () => Promise.reject(new Error('model missing')) };
    const { scope, send, next } = fakeScope();
    attachDetectorWorker(scope, broken);
    send({ id: 3, before: frame(320, 180), after: frame(320, 180), calibration: null });
    expect(await next()).toEqual({ id: 3, error: 'model missing' });
  });

  it('turns a thrown detector error into { id, error }', async () => {
    const throwing: Detector = {
      name: 'throwing',
      detect: () => {
        throw new Error('sync failure');
      },
    };
    await expect(
      handleDetectorRequest({ id: 4, before: frame(320, 180), after: frame(320, 180), calibration: null }, throwing),
    ).resolves.toEqual({
      id: 4,
      error: 'sync failure',
    });
  });

  it('rejects a frame whose data length does not match its size', async () => {
    const { scope, send, next } = fakeScope();
    attachDetectorWorker(scope);
    send({ id: 9, before: frame(320, 180), after: frame(320, 180, 100), calibration: null });
    expect(await next()).toEqual({ id: 9, error: 'Frame after 320x180 needs 230400 bytes of RGBA data' });
  });

  it('answers each request with its own id', async () => {
    const { scope, send, next } = fakeScope();
    attachDetectorWorker(scope);
    send({ id: 1, before: frame(320, 180), after: frame(320, 180), calibration: null });
    send({ id: 2, before: frame(320, 180), after: frame(321, 180), calibration: null });
    const responses = [await next(), await next()].sort((a, b) => a.id - b.id);
    expect(responses).toEqual([
      { id: 1, detection: { kind: 'none' } },
      { id: 2, error: 'Frame sizes differ: 320x180 and 321x180' },
    ]);
  });
});
