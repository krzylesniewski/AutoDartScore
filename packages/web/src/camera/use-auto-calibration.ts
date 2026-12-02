import type { CameraCalibration } from '@autoscore/schema';
import type { LightingAssessment } from '@autoscore/vision';
import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import { createBoardDetectionRunner, type BoardDetectionRunner } from './board-detection-runner';
import { evaluateCalibration, type CalibrationResult } from './calibration-steps';

export const AUTO_CALIBRATION_SAMPLE_MS = 500;
export const AUTO_CALIBRATION_GIVE_UP_MS = 5000;

const SEGMENT_COUNT = 20;

export type AutoCalibrationStatus = 'searching' | 'found' | 'lost';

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
  rotation: number;
  rotate(): void;
}

export function useAutoCalibration({ video, enabled, runner = createBoardDetectionRunner }: AutoCalibrationOptions): AutoCalibration {
  const [found, setFound] = useState<CameraCalibration | null>(null);
  const [lost, setLost] = useState(false);
  const [lighting, setLighting] = useState<LightingAssessment | null>(null);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const active = runner();
    let cancelled = false;
    let inFlight = false;
    let giveUp: ReturnType<typeof setTimeout> | undefined;
    // Czas bez wyniku liczy się od startu albo od ostatniej znalezionej tarczy.
    const armGiveUp = () => {
      clearTimeout(giveUp);
      giveUp = setTimeout(() => {
        setLost(true);
        setFound(null);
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
            setFound(outcome.detection.calibration);
            setLost(false);
            armGiveUp();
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
  return { status, result, lighting, rotation, rotate };
}
