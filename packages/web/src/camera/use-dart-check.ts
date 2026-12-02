import type { CameraCalibration } from '@autoscore/schema';
import { boardCrop, createDartWatcher, type BoardCrop, type Detection, type Frame, type WatchEvent } from '@autoscore/vision';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { captureBoardShot, jpegBlob, sampleWatchFrame } from './board-photo';
import type { DetectorClient } from './detector-client';
import { WATCH_SAMPLE_MS } from './use-photo-collector';
import type { ThrowPhoto } from './use-throw-photo';

// detection null to błąd albo przekroczony czas detektora. Okno pokazuje go jak lotkę bez odczytu.
export type DartCheckState =
  | { readonly status: 'waiting' }
  | { readonly status: 'read'; readonly dart: number; readonly photo: ThrowPhoto | null; readonly detection: Detection | null };

export interface DartCheckOptions {
  readonly video: RefObject<HTMLVideoElement | null>;
  readonly calibration: CameraCalibration;
  readonly detector: () => DetectorClient;
}

export interface DartCheck {
  readonly state: DartCheckState;
  readonly sizeMismatch: boolean;
  next(): void;
}

function cropOf(calibration: CameraCalibration): BoardCrop | null {
  try {
    return boardCrop(calibration);
  } catch {
    return null;
  }
}

// Próba detektora na kalibracji z tego kroku, bez wysyłania czegokolwiek na serwer. Po odczycie czeka na next(),
// a ostatnia klatka z lotką zostaje stanem „przed” dla kolejnej lotki.
export function useDartCheck({ video, calibration, detector }: DartCheckOptions): DartCheck {
  const [state, setState] = useState<DartCheckState>({ status: 'waiting' });
  const [sizeMismatch, setSizeMismatch] = useState(false);
  const crop = useMemo(() => cropOf(calibration), [calibration]);
  const waiting = useRef(true);
  const checked = useRef(0);
  const url = useRef<string | null>(null);

  const revoke = useCallback(() => {
    if (url.current !== null) {
      URL.revokeObjectURL(url.current);
      url.current = null;
    }
  }, []);

  useEffect(() => revoke, [revoke]);

  useEffect(() => {
    if (crop === null) {
      return;
    }
    const area = crop;
    const watcher = createDartWatcher();
    const canvas = document.createElement('canvas');
    let client: DetectorClient | null = null;
    let before: Frame | null = null;
    let steps = Promise.resolve();
    let active = true;

    async function detect(after: Frame | null): Promise<Detection | null> {
      if (before === null || after === null) {
        return null;
      }
      try {
        client ??= detector();
        return await client.detect({ before, after, calibration: area.calibration });
      } catch {
        return null;
      }
    }

    async function handle(event: WatchEvent, element: HTMLVideoElement): Promise<void> {
      if (!waiting.current) {
        return;
      }
      const { frame, image } = await captureBoardShot(element, area, performance.now()).catch(() => ({ frame: null, image: null }));
      if (event.kind !== 'dart') {
        before = frame;
        return;
      }
      const detection = await detect(frame);
      before = frame;
      if (!active) {
        return;
      }
      waiting.current = false;
      checked.current += 1;
      revoke();
      url.current = image === null ? null : URL.createObjectURL(jpegBlob(image));
      const photo = url.current === null ? null : { url: url.current, width: area.outputWidth, height: area.outputHeight };
      setState({ status: 'read', dart: checked.current, photo, detection });
    }

    function sample(): void {
      const element = video.current;
      if (!element || element.videoWidth === 0) {
        return;
      }
      if (element.videoWidth !== calibration.imageWidth || element.videoHeight !== calibration.imageHeight) {
        setSizeMismatch(true);
        watcher.reset();
        return;
      }
      setSizeMismatch(false);
      let event: WatchEvent | null;
      try {
        event = watcher.push(sampleWatchFrame(element, area, canvas, performance.now()));
      } catch {
        watcher.reset();
        return;
      }
      if (event !== null) {
        const next = event;
        steps = steps.then(() => handle(next, element));
      }
    }

    const timer = setInterval(sample, WATCH_SAMPLE_MS);
    return () => {
      active = false;
      clearInterval(timer);
      client?.dispose();
    };
  }, [crop, calibration, video, detector, revoke]);

  const next = useCallback(() => {
    revoke();
    waiting.current = true;
    setState({ status: 'waiting' });
  }, [revoke]);

  return { state, sizeMismatch, next };
}
