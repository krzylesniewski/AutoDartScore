import type { CameraActiveMatch, CameraCalibration } from '@autoscore/schema';
import { boardCrop, createDartWatcher, type BoardCrop, type WatchEvent } from '@autoscore/vision';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { getCameraActiveMatch, uploadCameraPhoto } from '../api/client';
import { captureBoardPhoto, sampleWatchFrame } from './board-photo';
import { createPhotoUploads, type PhotoUploads, type PhotoUploadStats } from './photo-uploads';
import { NO_PHOTO_TURN, withDart, withPoll, withRemoval } from './photo-turns';

// W trakcie gry co sekundę, bo numer serii wymaga świeżej tury z serwera sprzed każdej lotki (POLL_FRESH_MS).
export const ACTIVE_MATCH_POLL_MS = 1000;
export const IDLE_POLL_MS = 5000;
export const WATCH_SAMPLE_MS = 250;

// turn: numer tury, 'pending' przed wyjęciem lotek kończącym serię albo null dla serii bez pewnego numeru.
export interface LastPhoto {
  readonly url: string;
  readonly turn: number | 'pending' | null;
  readonly dart: number;
}

export interface PhotoCollectorOptions {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly live: boolean;
  readonly cameraId: string;
  readonly token: string;
  readonly calibration: CameraCalibration;
}

export interface PhotoCollector extends PhotoUploadStats {
  readonly match: CameraActiveMatch['match'];
  readonly sizeMismatch: boolean;
  readonly lastPhoto: LastPhoto | null;
  readonly unlabelled: number; // zdjęcia serii bez pewnego numeru tury, niewysłane
}

interface HeldPhoto {
  readonly photoId: string;
  readonly dart: number;
  readonly takenAt: string;
  readonly calibration: CameraCalibration;
  readonly image: Promise<string | null>;
}

function jpegBlob(base64: string): Blob {
  return new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: 'image/jpeg' });
}

function cropOf(calibration: CameraCalibration): BoardCrop | null {
  try {
    return boardCrop(calibration);
  } catch {
    return null;
  }
}

// Analiza 320×180 cztery razy na sekundę jest na tyle lekka, że działa w głównym wątku.
// Zdjęcia serii czekają w pamięci do wyjęcia lotek, bo dopiero wtedy wiadomo, czy seria ma pewny numer tury.
export function usePhotoCollector({ video, live, cameraId, token, calibration }: PhotoCollectorOptions): PhotoCollector {
  const [match, setMatch] = useState<CameraActiveMatch['match']>(null);
  const [sizeMismatch, setSizeMismatch] = useState(false);
  const [lastPhoto, setLastPhoto] = useState<(LastPhoto & { series: number }) | null>(null);
  const [unlabelled, setUnlabelled] = useState(0);
  const [stats, setStats] = useState<PhotoUploadStats>({ sent: 0, pending: 0, failed: 0 });
  const crop = useMemo(() => cropOf(calibration), [calibration]);
  const watcher = useMemo(() => createDartWatcher(), []);
  const turns = useRef(NO_PHOTO_TURN);
  const held = useRef(new Map<number, HeldPhoto[]>());
  const steps = useRef<Promise<void>>(Promise.resolve());
  const uploads = useRef<PhotoUploads | null>(null);
  const lastUrl = useRef<string | null>(null);

  useEffect(() => {
    const queue = createPhotoUploads({ upload: (photo) => uploadCameraPhoto(cameraId, photo, token), onChange: setStats });
    uploads.current = queue;
    return () => {
      queue.dispose();
      uploads.current = null;
    };
  }, [cameraId, token]);

  useEffect(
    () => () => {
      if (lastUrl.current !== null) {
        URL.revokeObjectURL(lastUrl.current);
        lastUrl.current = null;
      }
    },
    [],
  );

  // Seria bez numeru nie trafia na serwer, więc nie ma jej w eksporcie. Seria bez lotek to tylko wymieniona pusta tarcza.
  const settle = useRef((series: number, target: { matchId: string; turn: number } | null): void => {
    const photos = held.current.get(series) ?? [];
    held.current.delete(series);
    setLastPhoto((current) => (current?.series === series ? { ...current, turn: target?.turn ?? null } : current));
    if (target === null) {
      if (photos.some((photo) => photo.dart > 0)) {
        setUnlabelled((count) => count + photos.length);
      }
      return;
    }
    const { matchId, turn } = target;
    for (const photo of photos) {
      void photo.image.then((image) => {
        if (image !== null) {
          const { photoId, dart, takenAt, calibration: area } = photo;
          uploads.current?.enqueue({ photoId, matchId, turn, dart, takenAt, calibration: area, image });
        }
      });
    }
  });

  const applyMatch = useRef((next: CameraActiveMatch['match'], at: number): void => {
    const previous = turns.current.matchId;
    const { state, dropped } = withPoll(turns.current, next, at);
    turns.current = state;
    if (dropped !== null) {
      settle.current(dropped, null);
    }
    if (state.matchId !== previous) {
      watcher.reset();
    }
    setMatch(next);
  });

  // Błąd odpytania zostawia ostatnią znaną grę. Brak świeżej odpowiedzi i tak odbiera serii numer.
  const matchId = match?.id ?? null;
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    function poll(): void {
      getCameraActiveMatch(cameraId, token)
        .then(
          ({ match: next }) => {
            if (active) {
              applyMatch.current(next, performance.now());
            }
          },
          () => undefined,
        )
        .finally(() => {
          if (active) {
            timer = setTimeout(poll, turns.current.matchId === null ? IDLE_POLL_MS : ACTIVE_MATCH_POLL_MS);
          }
        });
    }
    poll();
    return () => {
      active = false;
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, [cameraId, token]);

  useEffect(() => {
    if (!live || matchId === null || crop === null) {
      return;
    }
    const canvas = document.createElement('canvas');

    function capture(element: HTMLVideoElement, area: BoardCrop, dart: number): HeldPhoto {
      const image = captureBoardPhoto(element, area).catch(() => null);
      return { photoId: crypto.randomUUID(), dart, takenAt: new Date().toISOString(), calibration: area.calibration, image };
    }

    function show(photo: HeldPhoto, series: number): void {
      void photo.image.then((image) => {
        if (image === null) {
          return;
        }
        const url = URL.createObjectURL(jpegBlob(image));
        if (lastUrl.current !== null) {
          URL.revokeObjectURL(lastUrl.current);
        }
        lastUrl.current = url;
        setLastPhoto({ url, turn: 'pending', dart: photo.dart, series });
      });
    }

    function hold(series: number, photo: HeldPhoto): void {
      held.current.set(series, [...(held.current.get(series) ?? []), photo]);
      show(photo, series);
    }

    async function removal(photo: HeldPhoto): Promise<void> {
      const fresh = await getCameraActiveMatch(cameraId, token).then(
        ({ match: next }) => next,
        () => undefined,
      );
      if (fresh !== undefined) {
        applyMatch.current(fresh, performance.now());
      }
      const endTurn = fresh !== undefined && fresh !== null && fresh.id === turns.current.matchId ? fresh.turn : null;
      const { state, closed, opened } = withRemoval(turns.current, endTurn);
      turns.current = state;
      if (closed !== null) {
        settle.current(closed.id, closed.turn === null ? null : { matchId: closed.matchId, turn: closed.turn });
      }
      if (opened !== null) {
        hold(opened, photo);
      }
    }

    function handle(event: WatchEvent, element: HTMLVideoElement, area: BoardCrop): void {
      const photo = capture(element, area, event.kind === 'cleared' ? 0 : event.dart);
      // Zdarzenia idą po kolei, żeby zdjęcie trafiło do serii, w której powstało, także gdy odpowiedź serwera się spóźnia.
      steps.current = steps.current.then(async () => {
        if (event.kind === 'cleared') {
          await removal(photo);
          return;
        }
        turns.current = withDart(turns.current, event.landedAfter);
        const series = turns.current.series;
        if (series !== null) {
          hold(series.id, photo);
        }
      });
    }

    function sample(): void {
      const element = video.current;
      if (!element || element.videoWidth === 0 || crop === null) {
        return;
      }
      // Inny rozmiar obrazu niż przy kalibracji przesunąłby wycinek z tarczy, więc wtedy nie zbieramy zdjęć.
      if (element.videoWidth !== calibration.imageWidth || element.videoHeight !== calibration.imageHeight) {
        setSizeMismatch(true);
        watcher.reset();
        return;
      }
      setSizeMismatch(false);
      let event: WatchEvent | null;
      try {
        event = watcher.push(sampleWatchFrame(element, crop, canvas, performance.now()));
      } catch {
        watcher.reset();
        return;
      }
      if (event !== null) {
        handle(event, element, crop);
      }
    }

    const timer = setInterval(sample, WATCH_SAMPLE_MS);
    return () => {
      clearInterval(timer);
      watcher.reset();
    };
  }, [live, matchId, crop, calibration, video, watcher, cameraId, token]);

  const shown = lastPhoto === null ? null : { url: lastPhoto.url, turn: lastPhoto.turn, dart: lastPhoto.dart };
  return { match, sizeMismatch, lastPhoto: shown, unlabelled, ...stats };
}
