import type { HitEvent } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../api/client';
import { createHitUploads, HIT_RETRY_MS, MAX_PENDING_HITS, type HitUploadStats } from './hit-uploads';

function hit(n: number): HitEvent {
  return {
    eventId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    matchId: 'm1',
    source: 'phone-0123456789abcdef',
    sequence: n,
    segment: 20,
    multiplier: 1,
    confidence: 0.9,
    detectedAt: '2026-12-02T18:00:00.000Z',
  };
}

function fakeServer() {
  const calls: HitEvent[] = [];
  const replies: (() => Promise<unknown>)[] = [];
  const send = vi.fn((body: HitEvent) => {
    calls.push(body);
    return (replies.shift() ?? (() => Promise.resolve({})))();
  });
  return { send, calls, replies };
}

const reject = (error: unknown) => () => Promise.reject(error instanceof Error ? error : new Error(String(error)));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createHitUploads', () => {
  it('sends hits one at a time in order', async () => {
    const server = fakeServer();
    let release: () => void = () => undefined;
    server.replies.push(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        }),
    );
    const stats: HitUploadStats[] = [];
    const queue = createHitUploads({ send: server.send, onChange: (next) => stats.push(next) });
    queue.enqueue(hit(1));
    queue.enqueue(hit(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(server.calls.map((body) => body.sequence)).toEqual([1]);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.calls.map((body) => body.sequence)).toEqual([1, 2]);
    expect(queue.stats()).toEqual({ sent: 2, pending: 0, failed: 0 });
    expect(stats.at(-1)).toEqual({ sent: 2, pending: 0, failed: 0 });
  });

  it.each([
    ['a network error', new TypeError('Failed to fetch')],
    ['a 503', new ApiRequestError(503, 'http_error', 'HTTP 503')],
  ])('retries the same body with the same event id after %s', async (_name, error) => {
    const server = fakeServer();
    server.replies.push(reject(error));
    const queue = createHitUploads({ send: server.send });
    queue.enqueue(hit(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(server.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(HIT_RETRY_MS - 1);
    expect(server.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.calls).toEqual([hit(1), hit(1)]);
    expect(queue.stats()).toEqual({ sent: 1, pending: 0, failed: 0 });
  });

  it.each([
    ['409 camera_hits_off', new ApiRequestError(409, 'camera_hits_off', 'off')],
    ['400 source_mismatch', new ApiRequestError(400, 'source_mismatch', 'source')],
    ['403 camera_forbidden', new ApiRequestError(403, 'camera_forbidden', 'forbidden')],
  ])('drops a hit after %s, counts it as failed and sends the next one', async (_name, error) => {
    const server = fakeServer();
    server.replies.push(reject(error));
    const queue = createHitUploads({ send: server.send });
    queue.enqueue(hit(1));
    queue.enqueue(hit(2));
    await vi.advanceTimersByTimeAsync(HIT_RETRY_MS * 2);
    expect(server.calls.map((body) => body.sequence)).toEqual([1, 2]);
    expect(queue.stats()).toEqual({ sent: 1, pending: 0, failed: 1 });
  });

  it('caps the waiting hits and drops the oldest one waiting', async () => {
    const server = fakeServer();
    server.replies.push(() => new Promise(() => undefined));
    const queue = createHitUploads({ send: server.send });
    for (let n = 1; n <= MAX_PENDING_HITS + 2; n += 1) {
      queue.enqueue(hit(n));
    }
    expect(MAX_PENDING_HITS).toBe(30);
    expect(queue.stats()).toEqual({ sent: 0, pending: MAX_PENDING_HITS, failed: 2 });
  });
});
