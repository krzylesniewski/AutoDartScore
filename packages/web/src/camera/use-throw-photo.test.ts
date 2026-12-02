import type { ReviewedThrow } from '@autoscore/schema';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../api/client';
import { reviewedThrow } from '../test/snapshots';
import { THROW_PHOTO_RETRIES, THROW_PHOTO_RETRY_MS, useThrowPhoto, type LoadThrowPhoto } from './use-throw-photo';

const PHOTO_ID = '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69';
const notFound = () => Promise.reject(new ApiRequestError(404, 'not_found', 'Photo not found'));

let urls: number;

// jsdom nie dekoduje obrazów, więc atrapa Image podaje rozmiar od razu po ustawieniu src.
class FakeImage {
  naturalWidth = 748;
  naturalHeight = 600;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  urls = 0;
  vi.stubGlobal('Image', FakeImage);
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => {
      urls += 1;
      return `blob:photo/${urls}`;
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

function entry(id: string, photoId: string | null = PHOTO_ID): ReviewedThrow {
  return reviewedThrow(id, photoId === null ? {} : { photoId });
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function renderPhoto(load: LoadThrowPhoto, initial: ReviewedThrow | null = entry('t1')) {
  return renderHook(({ target }: { target: ReviewedThrow | null }) => useThrowPhoto('m1', target, load), {
    initialProps: { target: initial },
  });
}

describe('useThrowPhoto', () => {
  it('loads the photo of the throw and reads its size', async () => {
    const load = vi.fn<LoadThrowPhoto>(() => Promise.resolve(new Blob([new Uint8Array([0xff, 0xd8])])));
    const { result } = renderPhoto(load);
    await flush();
    expect(load).toHaveBeenCalledWith('m1', 't1');
    expect(result.current).toEqual({ url: 'blob:photo/1', width: 748, height: 600 });
  });

  it('loads nothing for a throw without a photo id or without a throw', async () => {
    const load = vi.fn<LoadThrowPhoto>(() => Promise.resolve(new Blob()));
    const { result, rerender } = renderPhoto(load, entry('t1', null));
    await flush();
    rerender({ target: null });
    await flush();
    expect(load).not.toHaveBeenCalled();
    expect(result.current).toBeNull();
  });

  it('retries a 404 every 2 s at most 3 times and then gives up', async () => {
    const load = vi.fn<LoadThrowPhoto>(notFound);
    const { result } = renderPhoto(load);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    await flush(THROW_PHOTO_RETRY_MS - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await flush(1);
    expect(load).toHaveBeenCalledTimes(2);
    await flush(THROW_PHOTO_RETRY_MS * 5);
    expect(load).toHaveBeenCalledTimes(1 + THROW_PHOTO_RETRIES);
    expect(THROW_PHOTO_RETRIES).toBe(3);
    expect(result.current).toBeNull();
  });

  it('shows the photo that arrives on a retry', async () => {
    const load = vi.fn<LoadThrowPhoto>().mockImplementationOnce(notFound).mockResolvedValue(new Blob());
    const { result } = renderPhoto(load);
    await flush(THROW_PHOTO_RETRY_MS);
    expect(result.current?.url).toBe('blob:photo/1');
  });

  it('does not retry other errors', async () => {
    const load = vi.fn<LoadThrowPhoto>(() => Promise.reject(new ApiRequestError(403, 'camera_forbidden', 'Forbidden')));
    renderPhoto(load);
    await flush(THROW_PHOTO_RETRY_MS * 4);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('revokes the object URL when the throw changes and on unmount', async () => {
    const load = vi.fn<LoadThrowPhoto>(() => Promise.resolve(new Blob()));
    const { result, rerender, unmount } = renderPhoto(load);
    await flush();
    rerender({ target: entry('t2') });
    expect(result.current).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo/1');
    await flush();
    expect(result.current?.url).toBe('blob:photo/2');
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo/2');
  });
});
