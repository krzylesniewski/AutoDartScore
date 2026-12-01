import type { CameraActiveMatch, CameraCalibration } from '@autoscore/schema';
import { boardCrop, createDartWatcher, type BoardCrop, type WatchEvent } from '@autoscore/vision';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { getCameraActiveMatch, uploadCameraPhoto } from '../api/client';
import { captureBoardPhoto, sampleWatchFrame } from './board-photo';
import { createPhotoUploads, type PhotoUploads, type PhotoUploadStats } from './photo-uploads';
import { NO_PHOTO_TURN, photoTurnStep, withActiveMatch, type PhotoTarget } from './photo-turns';

export const ACTIVE_MATCH_POLL_MS = 5000;
export const WATCH_SAMPLE_MS = 250;

export interface LastPhoto {
  readonly url: string;
  readonly turn: number;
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
export function usePhotoCollector({ video, live, cameraId, token, calibration }: PhotoCollectorOptions): PhotoCollector {
  const [match, setMatch] = useState<CameraActiveMatch['match']>(null);
  const [sizeMismatch, setSizeMismatch] = useState(false);
  const [lastPhoto, setLastPhoto] = useState<LastPhoto | null>(null);
  const [stats, setStats] = useState<PhotoUploadStats>({ sent: 0, pending: 0, failed: 0 });
  const crop = useMemo(() => cropOf(calibration), [calibration]);
  const watcher = useMemo(() => createDartWatcher(), []);
  const turns = useRef(NO_PHOTO_TURN);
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

  // Błąd odpytania zostawia ostatnią znaną grę, żeby chwilowy brak sieci nie zerował numeracji tur.
  useEffect(() => {
    let active = true;
    function poll(): void {
      getCameraActiveMatch(cameraId, token).then(
        ({ match: next }) => {
          if (!active) {
            return;
          }
          const previous = turns.current.matchId;
          turns.current = withActiveMatch(turns.current, next);
          if (turns.current.matchId !== previous) {
            watcher.reset();
          }
          setMatch(next);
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
  }, [cameraId, token, watcher]);

  const matchId = match?.id ?? null;
  useEffect(() => {
    if (!live || matchId === null || crop === null) {
      return;
    }
    const canvas = document.createElement('canvas');

    function send(target: PhotoTarget, element: HTMLVideoElement, area: BoardCrop): void {
      const takenAt = new Date().toISOString();
      captureBoardPhoto(element, area).then(
        (image) => {
          uploads.current?.enqueue({ photoId: crypto.randomUUID(), ...target, takenAt, calibration: area.calibration, image });
          const url = URL.createObjectURL(jpegBlob(image));
          if (lastUrl.current !== null) {
            URL.revokeObjectURL(lastUrl.current);
          }
          lastUrl.current = url;
          setLastPhoto({ url, turn: target.turn, dart: target.dart });
        },
        () => undefined,
      );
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
      if (event === null) {
        return;
      }
      const step = photoTurnStep(turns.current, event.kind === 'cleared' ? { kind: 'cleared' } : { kind: 'dart', dart: event.dart });
      turns.current = step.state;
      if (step.target !== null) {
        send(step.target, element, crop);
      }
    }

    const timer = setInterval(sample, WATCH_SAMPLE_MS);
    return () => {
      clearInterval(timer);
      watcher.reset();
    };
  }, [live, matchId, crop, calibration, video, watcher]);

  return { match, sizeMismatch, lastPhoto, ...stats };
}
