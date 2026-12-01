import type { UploadCameraPhotoRequest } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../api/client';
import { createPhotoUploads, MAX_PENDING_PHOTOS, PHOTO_RETRY_MS, type PhotoUploadStats } from './photo-uploads';

function photo(n: number): UploadCameraPhotoRequest {
  return {
    photoId: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    matchId: 'm1',
    legIndex: 0,
    series: 1,
    dart: 0,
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
    image: '/9j/2Q==',
  };
}

// Klient, któremu test podaje wynik każdego wysłania po kolei.
function fakeClient() {
  const calls: string[] = [];
  const replies: (() => Promise<unknown>)[] = [];
  const upload = vi.fn((body: UploadCameraPhotoRequest) => {
    calls.push(body.photoId.slice(-2));
    return (replies.shift() ?? (() => Promise.resolve({})))();
  });
  return { upload, calls, replies };
}

const networkError = () => Promise.reject(new TypeError('Failed to fetch'));
const status = (code: number, error: string) => () => Promise.reject(new ApiRequestError(code, error, error));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createPhotoUploads', () => {
  it('sends the photos one at a time in order and counts them', async () => {
    const client = fakeClient();
    const changes: PhotoUploadStats[] = [];
    const uploads = createPhotoUploads({ upload: client.upload, onChange: (stats) => changes.push(stats) });
    uploads.enqueue(photo(1));
    uploads.enqueue(photo(2));
    expect(client.calls).toEqual(['01']);
    expect(uploads.stats()).toEqual({ sent: 0, pending: 2, failed: 0 });
    await vi.runAllTimersAsync();
    expect(client.calls).toEqual(['01', '02']);
    expect(uploads.stats()).toEqual({ sent: 2, pending: 0, failed: 0 });
    expect(changes.at(-1)).toEqual({ sent: 2, pending: 0, failed: 0 });
  });

  it.each([
    ['a network error', networkError],
    ['a 5xx', status(503, 'photos_disabled')],
  ])('retries the same photo every 5 s after %s', async (_label, reply) => {
    const client = fakeClient();
    client.replies.push(reply, reply);
    const uploads = createPhotoUploads({ upload: client.upload });
    uploads.enqueue(photo(1));
    await vi.advanceTimersByTimeAsync(0);
    expect(uploads.stats()).toEqual({ sent: 0, pending: 1, failed: 0 });

    await vi.advanceTimersByTimeAsync(PHOTO_RETRY_MS - 1);
    expect(client.calls).toEqual(['01']);
    await vi.advanceTimersByTimeAsync(1);
    expect(client.calls).toEqual(['01', '01']);
    await vi.advanceTimersByTimeAsync(PHOTO_RETRY_MS);
    expect(client.calls).toEqual(['01', '01', '01']);
    expect(uploads.stats()).toEqual({ sent: 1, pending: 0, failed: 0 });
    expect(PHOTO_RETRY_MS).toBe(5000);
  });

  it('keeps the next photos waiting behind a retry', async () => {
    const client = fakeClient();
    client.replies.push(networkError);
    const uploads = createPhotoUploads({ upload: client.upload });
    uploads.enqueue(photo(1));
    await vi.advanceTimersByTimeAsync(0);
    uploads.enqueue(photo(2));
    expect(client.calls).toEqual(['01']);
    await vi.advanceTimersByTimeAsync(PHOTO_RETRY_MS);
    expect(client.calls).toEqual(['01', '01', '02']);
  });

  it.each([
    ['400', status(400, 'invalid_photo')],
    ['401', status(401, 'unauthorized')],
    ['404', status(404, 'not_found')],
    ['409', status(409, 'photo_conflict')],
  ])('drops a photo rejected with %s and counts it as failed', async (_label, reply) => {
    const client = fakeClient();
    client.replies.push(reply);
    const uploads = createPhotoUploads({ upload: client.upload });
    uploads.enqueue(photo(1));
    uploads.enqueue(photo(2));
    await vi.runAllTimersAsync();
    expect(client.calls).toEqual(['01', '02']);
    expect(uploads.stats()).toEqual({ sent: 1, pending: 0, failed: 1 });
  });

  it(`keeps at most ${MAX_PENDING_PHOTOS} pending and drops the oldest waiting ones`, async () => {
    const client = fakeClient();
    client.replies.push(networkError);
    const uploads = createPhotoUploads({ upload: client.upload });
    for (let n = 1; n <= MAX_PENDING_PHOTOS + 2; n += 1) {
      uploads.enqueue(photo(n));
    }
    expect(uploads.stats()).toEqual({ sent: 0, pending: MAX_PENDING_PHOTOS, failed: 2 });
    await vi.runAllTimersAsync();
    expect(client.calls.slice(0, 3)).toEqual(['01', '01', '04']);
    expect(uploads.stats()).toEqual({ sent: MAX_PENDING_PHOTOS, pending: 0, failed: 2 });
  });

  it('drops the oldest photo while it waits for a retry', async () => {
    const client = fakeClient();
    client.replies.push(networkError);
    const uploads = createPhotoUploads({ upload: client.upload, maxPending: 2 });
    uploads.enqueue(photo(1));
    await vi.advanceTimersByTimeAsync(0);
    uploads.enqueue(photo(2));
    uploads.enqueue(photo(3));
    expect(uploads.stats()).toEqual({ sent: 0, pending: 2, failed: 1 });
    await vi.runAllTimersAsync();
    expect(client.calls).toEqual(['01', '02', '03']);
  });

  it('stops retrying after dispose', async () => {
    const client = fakeClient();
    client.replies.push(networkError);
    const uploads = createPhotoUploads({ upload: client.upload });
    uploads.enqueue(photo(1));
    await vi.advanceTimersByTimeAsync(0);
    uploads.dispose();
    await vi.advanceTimersByTimeAsync(PHOTO_RETRY_MS * 3);
    uploads.enqueue(photo(2));
    expect(client.calls).toEqual(['01']);
  });
});
