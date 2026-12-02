import type { CameraCalibration, Hit, ReviewReason } from '@autoscore/schema';
import type { Point } from './board.js';
import type { Frame } from './frame.js';

// Robocza wartość z planu, taka sama jak domyślne AUTOSCORE_PENDING_CONFIDENCE serwera.
export const DEFAULT_PENDING_CONFIDENCE = 0.8;

// Ten sam płaski kształt co review.candidates w kontrakcie projektu.
export type DetectionCandidate = Hit & { readonly probability: number };

// Powody, które detektor może podać sam. manual i detector_disagreement zostają dla gracza i dla kilku detektorów.
export type DetectorReviewReason = Extract<ReviewReason, 'near_wire' | 'low_confidence' | 'occlusion'>;

// hit: null to brak odczytu segmentu. Taka lotka zawsze trafia do potwierdzenia.
// reason i tip mają postać review z kontraktu. tip jest w pikselach klatek wejściowych.
export type Detection =
  | {
      readonly kind: 'dart';
      readonly hit: Hit | null;
      readonly confidence: number;
      readonly candidates: readonly DetectionCandidate[];
      readonly reason?: DetectorReviewReason;
      readonly tip?: Point;
    }
  | { readonly kind: 'removal' }
  | { readonly kind: 'none' };

export interface DetectorInput {
  readonly before: Frame;
  readonly after: Frame;
  readonly calibration: CameraCalibration | null;
}

export interface Detector {
  readonly name: string;
  detect(input: DetectorInput): Promise<Detection>;
}
