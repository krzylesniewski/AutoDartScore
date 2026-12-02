import { CameraCalibration } from '@autoscore/schema';
import {
  boardFramePercent,
  boardOverlay,
  calibrationPointsInOrder,
  readingPrecision,
  rotateCalibration,
  viewingAngle,
  type BoardOverlay,
  type Point,
} from '@autoscore/vision';
import type { Size } from './image-point';

// Granice segmentów w kolejności punktów CameraCalibration.
export const CALIBRATION_POINT_SEGMENTS: readonly (readonly [number, number])[] = [
  [5, 20],
  [13, 6],
  [17, 3],
  [8, 11],
];

const SEGMENT_COUNT = 20;

// Zawsze cztery pozycje, null to punkt jeszcze nieustawiony. rotation to liczba naciśnięć „20 nie tutaj”.
export interface CalibrationDraft {
  readonly points: readonly (Point | null)[];
  readonly active: number | null;
  readonly rotation: number;
}

export type CalibrationResult =
  | { status: 'incomplete' }
  | { status: 'invalid'; reason: 'shape' | 'outside' }
  | {
      status: 'valid';
      calibration: CameraCalibration;
      overlay: BoardOverlay;
      angle: number;
      framePercent: number;
      // mm tarczy na piksel obrazu z readingPrecision.
      precision: number;
    };

export const EMPTY_DRAFT: CalibrationDraft = { points: [null, null, null, null], active: 0, rotation: 0 };

// Następny aktywny to pierwszy pusty po ustawionym, z zawinięciem, więc wcześniej pominięty punkt też wróci.
export function placeActive(draft: CalibrationDraft, point: Point): CalibrationDraft {
  const placed = draft.active;
  if (placed === null) {
    return draft;
  }
  const points = draft.points.map((current, index) => (index === placed ? point : current));
  let active: number | null = null;
  for (let offset = 1; offset <= points.length; offset += 1) {
    const index = (placed + offset) % points.length;
    if (points[index] === null) {
      active = index;
      break;
    }
  }
  return { ...draft, points, active };
}

export function selectPoint(draft: CalibrationDraft, index: number): CalibrationDraft {
  return { ...draft, active: index };
}

export function rotateDraft(draft: CalibrationDraft): CalibrationDraft {
  return { ...draft, rotation: (draft.rotation + 1) % SEGMENT_COUNT };
}

export function draftFromCalibration(calibration: CameraCalibration): CalibrationDraft {
  return { points: [...calibration.points], active: null, rotation: 0 };
}

export function isEmptyDraft(draft: CalibrationDraft): boolean {
  return draft.points.every((point) => point === null);
}

export function evaluateDraft(draft: CalibrationDraft, size: Size): CalibrationResult {
  const [p1, p2, p3, p4] = draft.points;
  if (!p1 || !p2 || !p3 || !p4) {
    return { status: 'incomplete' };
  }
  const points: [Point, Point, Point, Point] = [p1, p2, p3, p4];
  return evaluateCalibration({ imageWidth: size.width, imageHeight: size.height, points }, draft.rotation);
}

// Cztery znane punkty i liczba naciśnięć „20 nie tutaj”. Wspólne dla wskazania palcem i wyniku automatu, więc oba wyglądają tak samo.
export function evaluateCalibration(calibration: CameraCalibration, rotation: number): CalibrationResult {
  if (!calibrationPointsInOrder(calibration.points)) {
    return { status: 'invalid', reason: 'shape' };
  }
  let rotated: CameraCalibration;
  try {
    // Bez obrotu punkty zostają dokładnie takie, jak je wskazano, bez szumu z homografii.
    rotated = rotation === 0 ? calibration : rotateCalibration(calibration, rotation);
  } catch {
    return { status: 'invalid', reason: 'shape' };
  }
  const parsed = CameraCalibration.safeParse(rotated);
  if (!parsed.success) {
    return { status: 'invalid', reason: 'outside' };
  }
  // Czworokąt w dobrej kolejności może dalej dać obraz koła, który nie jest elipsą.
  try {
    const valid = parsed.data;
    return {
      status: 'valid',
      calibration: valid,
      overlay: boardOverlay(valid),
      angle: viewingAngle(valid),
      framePercent: boardFramePercent(valid),
      precision: readingPrecision(valid),
    };
  } catch {
    return { status: 'invalid', reason: 'shape' };
  }
}
