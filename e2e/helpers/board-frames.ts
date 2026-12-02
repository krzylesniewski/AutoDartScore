import type { CameraCalibration } from '@autoscore/schema';
import { boardPoint, createScene, renderPair, segmentAngle, type DartPlacement, type ScenePair } from '@autoscore/vision/synthetic-scene';

export interface BoardFrame {
  readonly width: number;
  readonly height: number;
  readonly base64: string;
}

// Rozmiar klatki równy rozmiarowi sztucznego wideo, więc kalibracja sceny pasuje do obrazu z telefonu.
const scene = createScene({ side: 'left', width: 960, height: 540 });

// Czubki z syntetycznego testu detektora, po stronie telefonu albo na środku. T20 jest czytelna, dwie pozostałe leżą przy drucie.
const T20: DartPlacement = { tip: boardPoint(segmentAngle(20), 103) };
const NEAR_DOUBLE_11: DartPlacement = { tip: boardPoint(segmentAngle(11), 161.2) };
const NEAR_OUTER_14: DartPlacement = { tip: boardPoint(segmentAngle(14), 171) };

function toBoardFrame(frame: ScenePair['after']): BoardFrame {
  return { width: frame.width, height: frame.height, base64: Buffer.from(frame.data).toString('base64') };
}

export const calibration: CameraCalibration = scene.calibration;

export const frames = {
  empty: toBoardFrame(renderPair(scene, { seed: 1 }).before),
  dart1: toBoardFrame(renderPair(scene, { dart: T20, seed: 2 }).after),
  dart2: toBoardFrame(renderPair(scene, { earlier: [T20], dart: NEAR_DOUBLE_11, seed: 3 }).after),
  dart3: toBoardFrame(renderPair(scene, { earlier: [T20, NEAR_DOUBLE_11], dart: NEAR_OUTER_14, seed: 4 }).after),
} as const;
