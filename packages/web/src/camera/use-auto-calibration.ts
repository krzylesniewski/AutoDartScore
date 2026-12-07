import type { CameraCalibration } from '@autoscore/schema';
import type { BoardDetection, LightingAssessment, TwentyCertainty } from '@autoscore/vision';
import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { createBoardDetectionRunner, type BoardDetectionRunner } from './board-detection-runner';
import { keepRotation } from './calibration-shift';
import { evaluateCalibration, type CalibrationResult } from './calibration-steps';

export const AUTO_CALIBRATION_SAMPLE_MS = 500;
export const AUTO_CALIBRATION_GIVE_UP_MS = 5000;

const SEGMENT_COUNT = 20;

export type AutoCalibrationStatus = 'searching' | 'found' | 'lost';

// Powód, dla którego ostatnia próbka nie znalazła tarczy. null przed pierwszą próbką i po znalezieniu.
export type BoardMissReason = Extract<BoardDetection, { status: 'not_found' }>['reason'];

export interface AutoCalibrationOptions {
  video: RefObject<HTMLVideoElement | null>;
  enabled: boolean;
  // Fabryka, bo efekt tworzy i zamyka własny runner przy każdym uruchomieniu, także w podwójnym montażu StrictMode.
  runner?: () => BoardDetectionRunner;
}

export interface AutoCalibration {
  status: AutoCalibrationStatus;
  // Ostatnia znaleziona kalibracja z obrotem. null przed pierwszym wynikiem i po poddaniu się.
  result: CalibrationResult | null;
  lighting: LightingAssessment | null;
  miss: BoardMissReason | null;
  // Czy automat jest pewny położenia 20 w ostatnim wyniku. null bez wyniku.
  twenty: TwentyCertainty | null;
  rotation: number;
  rotate(): void;
}

export function useAutoCalibration({ video, enabled, runner = createBoardDetectionRunner }: AutoCalibrationOptions): AutoCalibration {
  const [found, setFound] = useState<CameraCalibration | null>(null);
  const [lost, setLost] = useState(false);
  const [lighting, setLighting] = useState<LightingAssessment | null>(null);
  const [miss, setMiss] = useState<BoardMissReason | null>(null);
  const [twenty, setTwenty] = useState<TwentyCertainty | null>(null);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const active = runner();
    let cancelled = false;
    let inFlight = false;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    // Ostatni wynik tego uruchomienia, do utrzymania obrotu przy zgadniętym 20.
    let previous: CameraCalibration | null = null;
    // Czas bez wyniku liczy się od startu albo od ostatniej znalezionej tarczy.
    const armGiveUp = () => {
      clearTimeout(giveUp);
      giveUp = setTimeout(() => {
        previous = null;
        setLost(true);
        setFound(null);
        setTwenty(null);
      }, AUTO_CALIBRATION_GIVE_UP_MS);
    };
    armGiveUp();
    const sample = () => {
      const element = video.current;
      if (inFlight || !element) {
        return;
      }
      inFlight = true;
      active.detect(element).then(
        (outcome) => {
          inFlight = false;
          if (cancelled || outcome === null) {
            return;
          }
          setLighting(outcome.lighting);
          if (outcome.detection.status === 'found') {
            const { calibration, twenty: certainty } = outcome.detection;
            const next = certainty === 'guess' ? keepRotation(calibration, previous) : calibration;
            previous = next;
            setFound(next);
            setTwenty(certainty);
            setLost(false);
            setMiss(null);
            armGiveUp();
          } else {
            setMiss(outcome.detection.reason);
          }
        },
        () => {
          inFlight = false;
        },
      );
    };
    const interval = setInterval(sample, AUTO_CALIBRATION_SAMPLE_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
      clearTimeout(giveUp);
      active.dispose();
    };
  }, [enabled, runner, video]);

  const result = useMemo(() => (found === null ? null : evaluateCalibration(found, rotation)), [found, rotation]);
  const rotate = useCallback(() => setRotation((current) => (current + 1) % SEGMENT_COUNT), []);
  const status: AutoCalibrationStatus = found !== null ? 'found' : lost ? 'lost' : 'searching';
  return { status, result, lighting, miss, twenty, rotation, rotate };
}
