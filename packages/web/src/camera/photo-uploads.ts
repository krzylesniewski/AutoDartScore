import type { UploadCameraPhotoRequest } from '@autoscore/schema';
import { ApiRequestError } from '../api/client';

export const PHOTO_RETRY_MS = 5000;
export const MAX_PENDING_PHOTOS = 30;

export interface PhotoUploadStats {
  readonly sent: number;
  readonly pending: number;
  readonly failed: number;
}

export interface UploadQueue<T> {
  enqueue(item: T): void;
  stats(): PhotoUploadStats;
  dispose(): void;
}

export interface UploadQueueOptions<T> {
  readonly upload: (item: T) => Promise<unknown>;
  readonly onChange?: (stats: PhotoUploadStats) => void;
  readonly retryMs?: number;
  readonly maxPending?: number;
}

export type PhotoUploads = UploadQueue<UploadCameraPhotoRequest>;
export type PhotoUploadOptions = UploadQueueOptions<UploadCameraPhotoRequest>;

// Błąd sieci i 5xx mogą minąć, więc to samo zdjęcie (ten sam photoId) albo trafienie (ten sam eventId) idzie ponownie.
// Serwer odpowiada na powtórkę 200 bez drugiego zapisu. Inne 4xx się nie poprawią, także 401, o którym telefon dowie
// się z kontroli połączenia.
function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiRequestError) || error.status >= 500;
}

// Zdjęcia idą po jednym, w kolejności zrobienia.
export function createPhotoUploads(options: PhotoUploadOptions): PhotoUploads {
  return createUploadQueue(options);
}

// Wysyłki po jednej, w kolejności dodania.
export function createUploadQueue<T>({
  upload,
  onChange,
  retryMs = PHOTO_RETRY_MS,
  maxPending = MAX_PENDING_PHOTOS,
}: UploadQueueOptions<T>): UploadQueue<T> {
  const queue: T[] = [];
  let sending: T | null = null;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let sent = 0;
  let failed = 0;
  let disposed = false;

  function stats(): PhotoUploadStats {
    return { sent, pending: queue.length, failed };
  }

  function changed(): void {
    onChange?.(stats());
  }

  function next(): void {
    if (disposed || sending !== null || retry !== null) {
      return;
    }
    const item = queue[0];
    if (item === undefined) {
      return;
    }
    sending = item;
    upload(item).then(
      () => finish(item, 'sent'),
      (error: unknown) => finish(item, isRetryable(error) ? 'retry' : 'failed'),
    );
  }

  function finish(item: T, outcome: 'sent' | 'retry' | 'failed'): void {
    sending = null;
    if (disposed) {
      return;
    }
    if (outcome === 'retry') {
      retry = setTimeout(() => {
        retry = null;
        next();
      }, retryMs);
      return;
    }
    const index = queue.indexOf(item);
    if (index !== -1) {
      queue.splice(index, 1);
    }
    if (outcome === 'sent') {
      sent += 1;
    } else {
      failed += 1;
    }
    changed();
    next();
  }

  return {
    enqueue(item) {
      if (disposed) {
        return;
      }
      queue.push(item);
      // Najstarsze czekające odpada. Wysyłanego właśnie nie da się już cofnąć.
      while (queue.length > maxPending) {
        const index = queue[0] === sending ? 1 : 0;
        queue.splice(index, 1);
        failed += 1;
      }
      changed();
      next();
    },
    stats,
    dispose() {
      disposed = true;
      if (retry !== null) {
        clearTimeout(retry);
        retry = null;
      }
    },
  };
}
