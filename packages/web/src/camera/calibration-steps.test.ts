import { CameraCalibration } from '@autoscore/schema';
import { CALIBRATION_BOARD_POINTS, rotateCalibration, type Point } from '@autoscore/vision';
import { describe, expect, it } from 'vitest';
import {
  CALIBRATION_POINT_SEGMENTS,
  draftFromCalibration,
  EMPTY_DRAFT,
  evaluateCalibration,
  evaluateDraft,
  isEmptyDraft,
  placeActive,
  rotateDraft,
  selectPoint,
  type CalibrationDraft,
} from './calibration-steps';

const size = { width: 1000, height: 1000 };

// Tarcza na wprost, 2 px na mm, obrócona na obrazie o degrees zgodnie z ruchem wskazówek zegara.
function boardPoints(center: Point, degrees = 0): Point[] {
  const radians = (degrees * Math.PI) / 180;
  return CALIBRATION_BOARD_POINTS.map(({ x, y }) => {
    const rx = x * Math.cos(radians) + y * Math.sin(radians);
    const ry = y * Math.cos(radians) - x * Math.sin(radians);
    return { x: center.x + 2 * rx, y: center.y - 2 * ry };
  });
}

function draftWith(points: (Point | null)[], rotation = 0): CalibrationDraft {
  return { points, active: null, rotation };
}

const valid = boardPoints({ x: 500, y: 500 });

describe('calibration draft', () => {
  it('follows the CameraCalibration order', () => {
    expect(CALIBRATION_POINT_SEGMENTS).toEqual([
      [5, 20],
      [13, 6],
      [17, 3],
      [8, 11],
    ]);
    expect(EMPTY_DRAFT).toEqual({ points: [null, null, null, null], active: 0, rotation: 0 });
    expect(isEmptyDraft(EMPTY_DRAFT)).toBe(true);
  });

  it('places the points in order and ends after the fourth', () => {
    let draft = EMPTY_DRAFT;
    const visited: (number | null)[] = [];
    for (const point of valid) {
      draft = placeActive(draft, point);
      visited.push(draft.active);
    }
    expect(visited).toEqual([1, 2, 3, null]);
    expect(draft.points).toEqual(valid);
    expect(isEmptyDraft(draft)).toBe(false);
  });

  it('ignores a tap when no point is active', () => {
    const draft = draftWith(valid);
    expect(placeActive(draft, { x: 1, y: 1 })).toBe(draft);
  });

  it('wraps around to a skipped point', () => {
    let draft = selectPoint(EMPTY_DRAFT, 2);
    draft = placeActive(draft, { x: 1, y: 1 });
    expect(draft.active).toBe(3);
    draft = placeActive(draft, { x: 2, y: 2 });
    expect(draft.active).toBe(0);
  });

  it('corrects one point and moves only that point', () => {
    const corrected = placeActive(selectPoint(draftWith(valid), 1), { x: 1490.5, y: 530.2 });
    expect(corrected.points).toEqual([valid[0], { x: 1490.5, y: 530.2 }, valid[2], valid[3]]);
    expect(corrected.active).toBeNull();
  });

  it('counts the rotation modulo 20', () => {
    let draft = EMPTY_DRAFT;
    for (let i = 0; i < 21; i += 1) {
      draft = rotateDraft(draft);
    }
    expect(draft.rotation).toBe(1);
  });

  it('builds a draft from a saved calibration', () => {
    const calibration = CameraCalibration.parse({ imageWidth: 1000, imageHeight: 1000, points: valid });
    const draft = draftFromCalibration(calibration);
    expect(draft).toEqual({ points: valid, active: null, rotation: 0 });
    const result = evaluateDraft(draft, size);
    expect(result.status === 'valid' && result.calibration).toEqual(calibration);
  });
});

describe('evaluateDraft', () => {
  it('is incomplete while a point is missing', () => {
    expect(evaluateDraft(EMPTY_DRAFT, size)).toEqual({ status: 'incomplete' });
    expect(evaluateDraft(draftWith([valid[0]!, valid[1]!, valid[2]!, null]), size)).toEqual({ status: 'incomplete' });
  });

  it('reports swapped points as a shape error', () => {
    expect(evaluateDraft(draftWith([valid[0]!, valid[3]!, valid[2]!, valid[1]!]), size)).toEqual({ status: 'invalid', reason: 'shape' });
  });

  it('reports a point outside the image', () => {
    expect(evaluateDraft(draftWith(valid), { width: 800, height: 1000 })).toEqual({ status: 'invalid', reason: 'outside' });
  });

  it('reports a rotation that pushes a point outside the image', () => {
    // Punkty 9° od skrajnych punktów koła mieszczą się w kadrze, a po jednym kroku punkt 1 trafia na sam szczyt, ponad kadr.
    const tilted = boardPoints({ x: 500, y: 335 }, -9);
    expect(evaluateDraft(draftWith(tilted), size).status).toBe('valid');
    expect(evaluateDraft(draftWith(tilted, 1), size)).toEqual({ status: 'invalid', reason: 'outside' });
  });

  it('returns the rotated calibration with the overlay, angle and frame share', () => {
    const result = evaluateDraft(draftWith(valid, 1), size);
    expect(result.status).toBe('valid');
    if (result.status !== 'valid') {
      return;
    }
    const expected = rotateCalibration({ imageWidth: 1000, imageHeight: 1000, points: [valid[0]!, valid[1]!, valid[2]!, valid[3]!] }, 1);
    result.calibration.points.forEach((point, index) => {
      expect(point.x).toBeCloseTo(expected.points[index]!.x, 6);
      expect(point.y).toBeCloseTo(expected.points[index]!.y, 6);
    });
    expect(result.overlay.rings).toHaveLength(6);
    expect(result.angle).toBeCloseTo(90, 3);
    expect(result.framePercent).toBeCloseTo(((Math.PI * 340 ** 2) / 1e6) * 100, 0);
    expect(result.precision).toBeCloseTo(0.5, 3);
  });
});

describe('evaluateCalibration', () => {
  const calibration = CameraCalibration.parse({ imageWidth: 1000, imageHeight: 1000, points: valid });

  it('gives the same result as a draft with the same points and rotation', () => {
    expect(evaluateCalibration(calibration, 3)).toEqual(evaluateDraft(draftWith(valid, 3), size));
  });

  it('keeps the points without a rotation and adds the reading precision', () => {
    const result = evaluateCalibration(calibration, 0);
    expect(result.status === 'valid' && result.calibration).toEqual(calibration);
    expect(result.status === 'valid' && result.precision).toBeCloseTo(0.5, 3);
  });

  it('reports a rotation that pushes a point outside the image', () => {
    const tilted = CameraCalibration.parse({ imageWidth: 1000, imageHeight: 1000, points: boardPoints({ x: 500, y: 335 }, -9) });
    expect(evaluateCalibration(tilted, 0).status).toBe('valid');
    expect(evaluateCalibration(tilted, 1)).toEqual({ status: 'invalid', reason: 'outside' });
  });

  it('reports points out of order as a shape error', () => {
    const [a, b, c, d] = calibration.points;
    expect(evaluateCalibration({ ...calibration, points: [a, d, c, b] }, 0)).toEqual({ status: 'invalid', reason: 'shape' });
  });
});
