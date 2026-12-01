import type { CameraActiveMatch, CameraCalibration } from '@autoscore/schema';
import { boardCrop, createDartWatcher, type BoardCrop, type WatchEvent } from '@autoscore/vision';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { getCameraActiveMatch, uploadCameraPhoto } from '../api/client';
import { captureBoardPhoto, sampleWatchFrame } from './board-photo';
import { createPhotoUploads, type PhotoUploads, type PhotoUploadStats } from './photo-uploads';
import { NO_SERIES, withDart, withMatch, withRemoval, type SeriesTarget } from './photo-series';

export const ACTIVE_MATCH_POLL_MS = 5000;
export const WATCH_SAMPLE_MS = 250;

export interface LastPhoto {
  readonly url: string;
  readonly legIndex: number;
  readonly series: number;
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
}

interface Capture {
  readonly photoId: string;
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
// Zdjęcie pustej tarczy czeka do pierwszej lotki serii, bo dopiero wtedy seria dostaje leg i numer.
// Seria bez lotek nie trafia na serwer.
export function usePhotoCollector({ video, live, cameraId, token, calibration }: PhotoCollectorOptions): PhotoCollector {
  const [match, setMatch] = useState<CameraActiveMatch['match']>(null);
  const [sizeMismatch, setSizeMismatch] = useState(false);
  const [lastPhoto, setLastPhoto] = useState<LastPhoto | null>(null);
  const [stats, setStats] = useState<PhotoUploadStats>({ sent: 0, pending: 0, failed: 0 });
  const crop = useMemo(() => cropOf(calibration), [calibration]);
  const watcher = useMemo(() => createDartWatcher(), []);
  const series = useRef(NO_SERIES);
  const emptyBoard = useRef<Capture | null>(null);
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

  const applyMatch = useRef((next: CameraActiveMatch['match']): void => {
    const previous = series.current.matchId;
    series.current = withMatch(series.current, next);
    if (series.current.matchId !== previous) {
      watcher.reset();
      emptyBoard.current = null;
    }
    setMatch(next);
  });

  // Błąd odpytania zostawia ostatnią znaną grę.
  useEffect(() => {
    let active = true;
    function poll(): void {
      getCameraActiveMatch(cameraId, token).then(
        ({ match: next }) => {
          if (active) {
            applyMatch.current(next);
          }
        },
        () => undefined,
      );
    }
    poll();
    const timer = setInterval(poll, ACTIVE_MATCH_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [cameraId, token]);

  const matchId = match?.id ?? null;
  useEffect(() => {
    if (!live || matchId === null || crop === null) {
      return;
    }
    const canvas = document.createElement('canvas');

    function capture(element: HTMLVideoElement, area: BoardCrop): Capture {
      const image = captureBoardPhoto(element, area).catch(() => null);
      return { photoId: crypto.randomUUID(), takenAt: new Date().toISOString(), calibration: area.calibration, image };
    }

    async function send(photo: Capture, target: SeriesTarget, dart: number): Promise<void> {
      const image = await photo.image;
      if (image === null) {
        return;
      }
      const { photoId, takenAt, calibration: area } = photo;
      uploads.current?.enqueue({ photoId, ...target, dart, takenAt, calibration: area, image });
      if (dart === 0) {
        return;
      }
      const url = URL.createObjectURL(jpegBlob(image));
      if (lastUrl.current !== null) {
        URL.revokeObjectURL(lastUrl.current);
      }
      lastUrl.current = url;
      setLastPhoto({ url, legIndex: target.legIndex, series: target.series, dart });
    }

    // Leg serii pochodzi ze świeżej odpowiedzi przy jej pierwszej lotce, a nie z odpytania co 5 s.
    async function dart(photo: Capture, number: number): Promise<void> {
      let legIndex: number | null = null;
      if (series.current.open === 'waiting') {
        const fresh = await getCameraActiveMatch(cameraId, token).then(
          ({ match: next }) => next,
          () => undefined,
        );
        if (fresh !== undefined) {
          applyMatch.current(fresh);
          legIndex = fresh?.legIndex ?? null;
        }
      }
      const { state, target } = withDart(series.current, legIndex);
      series.current = state;
      if (target === null) {
        return;
      }
      const empty = emptyBoard.current;
      emptyBoard.current = null;
      if (empty !== null) {
        await send(empty, target, 0);
      }
      await send(photo, target, number);
    }

    function handle(event: WatchEvent, element: HTMLVideoElement, area: BoardCrop): void {
      const photo = capture(element, area);
      // Zdarzenia idą po kolei, żeby zdjęcia trafiły do serii, w której powstały, także gdy odpowiedź serwera się spóźnia.
      steps.current = steps.current.then(() => {
        if (event.kind === 'cleared') {
          series.current = withRemoval(series.current);
          emptyBoard.current = photo;
          return;
        }
        return dart(photo, event.dart);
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

  return { match, sizeMismatch, lastPhoto, ...stats };
}
