import type { UploadCameraPhotoRequest } from '@autoscore/schema';
import { ApiRequestError } from '../api/client';

export const PHOTO_RETRY_MS = 5000;
export const MAX_PENDING_PHOTOS = 30;

export interface PhotoUploadStats {
  readonly sent: number;
  readonly pending: number;
  readonly failed: number;
}

export interface PhotoUploads {
  enqueue(photo: UploadCameraPhotoRequest): void;
  stats(): PhotoUploadStats;
  dispose(): void;
}

export interface PhotoUploadOptions {
  readonly upload: (photo: UploadCameraPhotoRequest) => Promise<unknown>;
  readonly onChange?: (stats: PhotoUploadStats) => void;
  readonly retryMs?: number;
  readonly maxPending?: number;
}

// Błąd sieci i 5xx mogą minąć, więc to samo zdjęcie (ten sam photoId) idzie ponownie. Serwer odpowiada na powtórkę 200
// bez drugiego zapisu. Inne 4xx się nie poprawią, także 401, o którym telefon dowie się z kontroli połączenia.
function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiRequestError) || error.status >= 500;
}

// Zdjęcia idą po jednym, w kolejności zrobienia.
export function createPhotoUploads({
  upload,
  onChange,
  retryMs = PHOTO_RETRY_MS,
  maxPending = MAX_PENDING_PHOTOS,
}: PhotoUploadOptions): PhotoUploads {
  const queue: UploadCameraPhotoRequest[] = [];
  let sending: UploadCameraPhotoRequest | null = null;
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
    const photo = queue[0];
    if (photo === undefined) {
      return;
    }
    sending = photo;
    upload(photo).then(
      () => finish(photo, 'sent'),
      (error: unknown) => finish(photo, isRetryable(error) ? 'retry' : 'failed'),
    );
  }

  function finish(photo: UploadCameraPhotoRequest, outcome: 'sent' | 'retry' | 'failed'): void {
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
    const index = queue.indexOf(photo);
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
    enqueue(photo) {
      if (disposed) {
        return;
      }
      queue.push(photo);
      // Najstarsze czekające odpada. Wysyłanego właśnie zdjęcia nie da się już cofnąć.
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
