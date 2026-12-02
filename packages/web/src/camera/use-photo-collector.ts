import type { CameraActiveMatch, CameraCalibration } from '@autoscore/schema';
import { boardCrop, createDartWatcher, type BoardCrop, type Frame, type WatchEvent } from '@autoscore/vision';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { getCameraActiveMatch, uploadCameraPhoto } from '../api/client';
import { captureBoardShot, sampleWatchFrame, type BoardShot } from './board-photo';
import type { DetectorClient } from './detector-client';
import type { HitUploadStats } from './hit-uploads';
import { createPhotoUploads, type PhotoUploads, type PhotoUploadStats } from './photo-uploads';
import { NO_SERIES, withDart, withMatch, withRemoval, type SeriesTarget } from './photo-series';
import { useLiveHits, type LastRead } from './use-live-hits';

export const ACTIVE_MATCH_POLL_MS = 5000;
export const WATCH_SAMPLE_MS = 250;

export interface LastPhoto {
  readonly url: string;
  readonly series: number;
  readonly dart: number;
}

export interface PhotoCollectorOptions {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly live: boolean;
  readonly cameraId: string;
  readonly token: string;
  readonly calibration: CameraCalibration;
  // Tworzy klienta detektora przy pierwszej lotce z włączonym przełącznikiem „Rzuty z kamery”.
  readonly detector: () => DetectorClient;
}

export interface PhotoCollector extends PhotoUploadStats {
  readonly match: CameraActiveMatch['match'];
  readonly liveHits: boolean; // przełącznik z ostatniego odpytania serwera
  readonly sizeMismatch: boolean;
  readonly lastPhoto: LastPhoto | null;
  readonly hits: HitUploadStats;
  readonly lastRead: LastRead | null;
}

interface Capture {
  readonly photoId: string;
  readonly takenAt: string;
  readonly calibration: CameraCalibration;
  readonly shot: Promise<BoardShot>;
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
// Zdjęcie pustej tarczy czeka do pierwszej lotki serii, bo dopiero wtedy seria dostaje numer.
// Seria bez lotek nie trafia na serwer. Przy włączonym przełączniku każda lotka serii idzie też jako trafienie.
export function usePhotoCollector({ video, live, cameraId, token, calibration, detector }: PhotoCollectorOptions): PhotoCollector {
  const [match, setMatch] = useState<CameraActiveMatch['match']>(null);
  const [liveHits, setLiveHits] = useState(false);
  const [sizeMismatch, setSizeMismatch] = useState(false);
  const [lastPhoto, setLastPhoto] = useState<LastPhoto | null>(null);
  const [stats, setStats] = useState<PhotoUploadStats>({ sent: 0, pending: 0, failed: 0 });
  const crop = useMemo(() => cropOf(calibration), [calibration]);
  const watcher = useMemo(() => createDartWatcher(), []);
  const series = useRef(NO_SERIES);
  const emptyBoard = useRef<Capture | null>(null);
  // Pełna klatka ostatniego zdarzenia obserwacji tej gry, czyli stan tarczy przed następną lotką. Tylko jedna.
  const before = useRef<Frame | null>(null);
  const liveHitsOn = useRef(false);
  const steps = useRef<Promise<void>>(Promise.resolve());
  const uploads = useRef<PhotoUploads | null>(null);
  const lastUrl = useRef<string | null>(null);
  const { stats: hits, lastRead, send: sendHit } = useLiveHits({ cameraId, token });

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
      before.current = null;
    }
    setMatch(next);
  });

  // Błąd odpytania zostawia ostatnią znaną grę.
  useEffect(() => {
    let active = true;
    function poll(): void {
      getCameraActiveMatch(cameraId, token).then(
        ({ match: next, liveHits: on }) => {
          if (active) {
            applyMatch.current(next);
            liveHitsOn.current = on;
            setLiveHits(on);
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
    let client: DetectorClient | null = null;

    function resetWatch(): void {
      watcher.reset();
      before.current = null;
    }

    // Np. przeglądarka bez Web Workera. Wtedy lotki idą jako brak odczytu, a łańcuch zdarzeń dalej działa.
    function detectorClient(): DetectorClient | null {
      if (client === null) {
        try {
          client = detector();
        } catch {
          return null;
        }
      }
      return client;
    }

    function capture(element: HTMLVideoElement, area: BoardCrop): Capture {
      const shot = captureBoardShot(element, area, performance.now()).catch((): BoardShot => ({ frame: null, image: null }));
      return { photoId: crypto.randomUUID(), takenAt: new Date().toISOString(), calibration: area.calibration, shot };
    }

    async function send(photo: Capture, target: SeriesTarget, dart: number): Promise<void> {
      const { image } = await photo.shot;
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
      setLastPhoto({ url, series: target.series, dart });
    }

    async function dart(photo: Capture, number: number, previous: Frame | null): Promise<void> {
      const { state, target } = withDart(series.current);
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
      // Przy wyłączonym przełączniku detektor nie rusza, a telefon tylko zbiera zdjęcia.
      if (!liveHitsOn.current) {
        return;
      }
      const { frame, image } = await photo.shot;
      await sendHit(
        {
          before: previous,
          after: frame,
          calibration: photo.calibration,
          target,
          dart: number,
          takenAt: photo.takenAt,
          photoId: image === null ? null : photo.photoId,
        },
        detectorClient(),
      );
    }

    function handle(event: WatchEvent, element: HTMLVideoElement, area: BoardCrop): void {
      const photo = capture(element, area);
      // Zdarzenia idą po kolei, żeby zdjęcia trafiły do serii, w której powstały, także gdy odpowiedź serwera się spóźnia.
      // Trafienia też, więc wychodzą w kolejności lotek.
      steps.current = steps.current.then(async () => {
        const previous = before.current;
        before.current = (await photo.shot).frame;
        // Po starcie obserwacji w tarczy mogą tkwić lotki, których wyjęcie wyglądałoby jak lotka 1. Seria idzie bez
        // zdjęcia pustej tarczy, więc serwer liczy ją do porównania, ale nie daje jej etykiet.
        if (event.kind === 'start') {
          series.current = withRemoval(series.current);
          emptyBoard.current = null;
          return;
        }
        if (event.kind === 'cleared') {
          series.current = withRemoval(series.current);
          emptyBoard.current = photo;
          return;
        }
        return dart(photo, event.dart, previous);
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
        resetWatch();
        return;
      }
      setSizeMismatch(false);
      let event: WatchEvent | null;
      try {
        event = watcher.push(sampleWatchFrame(element, crop, canvas, performance.now()));
      } catch {
        resetWatch();
        return;
      }
      if (event !== null) {
        handle(event, element, crop);
      }
    }

    const timer = setInterval(sample, WATCH_SAMPLE_MS);
    return () => {
      clearInterval(timer);
      resetWatch();
      client?.dispose();
    };
  }, [live, matchId, crop, calibration, video, watcher, cameraId, token, detector, sendHit]);

  return { match, liveHits, sizeMismatch, lastPhoto, hits, lastRead, ...stats };
}
