import type { HitEvent } from '@autoscore/schema';
import { createUploadQueue, MAX_PENDING_PHOTOS, PHOTO_RETRY_MS, type PhotoUploadStats, type UploadQueue } from './photo-uploads';

export const HIT_RETRY_MS = PHOTO_RETRY_MS;
export const MAX_PENDING_HITS = MAX_PENDING_PHOTOS;

export type HitUploadStats = PhotoUploadStats;
export type HitUploads = UploadQueue<HitEvent>;

export interface HitUploadOptions {
  readonly send: (hit: HitEvent) => Promise<unknown>;
  readonly onChange?: (stats: HitUploadStats) => void;
  readonly retryMs?: number;
  readonly maxPending?: number;
}

// Trafienia idą po jednym, w kolejności lotek. Błąd sieci i 5xx powtarzają to samo trafienie, a serwer rozpoznaje je
// po eventId. 409 camera_hits_off i każde inne 4xx odrzucają trafienie jako nieudane.
export function createHitUploads({ send, onChange, retryMs = HIT_RETRY_MS, maxPending = MAX_PENDING_HITS }: HitUploadOptions): HitUploads {
  return createUploadQueue<HitEvent>({ upload: send, retryMs, maxPending, ...(onChange === undefined ? {} : { onChange }) });
}
