import type { ReviewedThrow } from '@autoscore/schema';
import { useEffect, useState } from 'react';
import { ApiRequestError } from '../api/client';

// Telefon wysyła trafienie przed zdjęciem, więc zdjęcie może dojść chwilę później.
export const THROW_PHOTO_RETRY_MS = 2000;
export const THROW_PHOTO_RETRIES = 3;

export interface ThrowPhoto {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

export type LoadThrowPhoto = (matchId: string, throwId: string) => Promise<Blob>;

function imageSize(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('The photo could not be decoded'));
    image.src = url;
  });
}

// Zdjęcie lotki z okna niepewnej rzutki. null bez photoId, w trakcie ładowania i po nieudanych próbach.
// load to pobranie z tokenem laptopa albo telefonu.
export function useThrowPhoto(matchId: string | null, entry: ReviewedThrow | null, load: LoadThrowPhoto): ThrowPhoto | null {
  const [photo, setPhoto] = useState<{ key: string; photo: ThrowPhoto } | null>(null);
  const throwId = entry?.id ?? null;
  const key = matchId !== null && throwId !== null && entry?.photoId !== undefined ? `${matchId}/${throwId}/${entry.photoId}` : null;

  useEffect(() => {
    if (key === null || matchId === null || throwId === null) {
      return;
    }
    const match = matchId;
    const target = throwId;
    const photoKey = key;
    let active = true;
    let url: string | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;

    function attempt(retriesLeft: number): void {
      load(match, target)
        .then(async (blob) => {
          if (!active) {
            return;
          }
          const created = URL.createObjectURL(blob);
          url = created;
          const size = await imageSize(created);
          if (active) {
            setPhoto({ key: photoKey, photo: { url: created, ...size } });
          }
        })
        .catch((error: unknown) => {
          if (active && retriesLeft > 0 && error instanceof ApiRequestError && error.status === 404) {
            retry = setTimeout(() => attempt(retriesLeft - 1), THROW_PHOTO_RETRY_MS);
          }
        });
    }

    attempt(THROW_PHOTO_RETRIES);
    return () => {
      active = false;
      if (retry !== null) {
        clearTimeout(retry);
      }
      if (url !== null) {
        URL.revokeObjectURL(url);
      }
    };
  }, [key, matchId, throwId, load]);

  return photo !== null && photo.key === key ? photo.photo : null;
}
