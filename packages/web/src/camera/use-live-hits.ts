import type { CameraCalibration, Hit } from '@autoscore/schema';
import type { Detection, Frame } from '@autoscore/vision';
import { useCallback, useEffect, useRef, useState } from 'react';
import { postThrowAsCamera } from '../api/client';
import { newEventId } from '../api/event-id';
import type { DetectorClient } from './detector-client';
import { createHitUploads, type HitUploads, type HitUploadStats } from './hit-uploads';
import { liveHitEvent } from './live-hit-event';
import type { SeriesTarget } from './photo-series';

// Ostatni odczyt telefonu. hit null to lotka bez odczytanego pola.
export interface LastRead {
  readonly hit: Hit | null;
  readonly confidence: number;
}

// Lotka do odczytu. Klatki to pełne wycinki tarczy, a calibration jest w ich pikselach.
export interface LiveDart {
  readonly before: Frame | null;
  readonly after: Frame | null;
  readonly calibration: CameraCalibration;
  readonly target: SeriesTarget;
  readonly dart: number;
  readonly takenAt: string;
  readonly photoId: string | null;
}

export interface LiveHitsOptions {
  readonly cameraId: string;
  readonly token: string;
}

export interface LiveHits {
  readonly stats: HitUploadStats;
  readonly lastRead: LastRead | null;
  // Kończy się po dodaniu trafienia do kolejki, więc kolejne wywołania po await zachowują kolejność lotek.
  // Bez detektora lotka idzie jak brak odczytu.
  send(dart: LiveDart, detector: DetectorClient | null): Promise<void>;
}

async function detect(dart: LiveDart, detector: DetectorClient | null): Promise<Detection | null> {
  if (detector === null || dart.before === null || dart.after === null) {
    return null;
  }
  try {
    return await detector.detect({ before: dart.before, after: dart.after, calibration: dart.calibration });
  } catch {
    return null;
  }
}

export function useLiveHits({ cameraId, token }: LiveHitsOptions): LiveHits {
  const [stats, setStats] = useState<HitUploadStats>({ sent: 0, pending: 0, failed: 0 });
  const [lastRead, setLastRead] = useState<LastRead | null>(null);
  const hits = useRef<HitUploads | null>(null);

  useEffect(() => {
    const queue = createHitUploads({ send: (hit) => postThrowAsCamera(hit.matchId, hit, token), onChange: setStats });
    hits.current = queue;
    return () => {
      queue.dispose();
      hits.current = null;
    };
  }, [cameraId, token]);

  const send = useCallback(
    async (dart: LiveDart, detector: DetectorClient | null): Promise<void> => {
      const detection = await detect(dart, detector);
      const hit = liveHitEvent(detection, {
        eventId: newEventId(),
        cameraId,
        matchId: dart.target.matchId,
        series: dart.target.series,
        dart: dart.dart,
        takenAt: dart.takenAt,
        photoId: dart.photoId,
      });
      if (hit === null) {
        return;
      }
      hits.current?.enqueue(hit);
      setLastRead({ hit: detection?.kind === 'dart' ? detection.hit : null, confidence: hit.confidence });
    },
    [cameraId],
  );

  return { stats, lastRead, send };
}
