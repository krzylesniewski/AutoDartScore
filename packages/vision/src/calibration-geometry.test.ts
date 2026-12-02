import type { CameraCalibration } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { scorePoint } from './board.js';
import type { Point } from './board.js';
import { CALIBRATION_BOARD_POINTS, calibrationHomography } from './calibration.js';
import {
  boardFramePercent,
  calibrationErrorMm,
  calibrationPointsInOrder,
  readingPrecision,
  rotateCalibration,
  viewingAngle,
} from './calibration-geometry.js';
import { applyHomography, invertHomography } from './homography.js';

interface Affine {
  cx: number;
  cy: number;
  scale: number;
  squashX?: number;
  rotateDegrees?: number;
}

// Tarcza (mm, y w górę) na obraz (px, y w dół): ściśnięcie w x, potem obrót wokół środka.
function toImage({ cx, cy, scale, squashX = 1, rotateDegrees = 0 }: Affine, point: Point): Point {
  const x = scale * squashX * point.x;
  const y = -scale * point.y;
  const radians = (rotateDegrees * Math.PI) / 180;
  return {
    x: cx + x * Math.cos(radians) - y * Math.sin(radians),
    y: cy + x * Math.sin(radians) + y * Math.cos(radians),
  };
}

function calibration(affine: Affine, width = 1000, height = 1000): CameraCalibration {
  const [p1, p2, p3, p4] = CALIBRATION_BOARD_POINTS.map((point) => toImage(affine, point));
  if (!p1 || !p2 || !p3 || !p4) {
    throw new Error('missing point');
  }
  return { imageWidth: width, imageHeight: height, points: [p1, p2, p3, p4] };
}

const FRONT: Affine = { cx: 500, cy: 500, scale: 1 };

function expectSamePoints(actual: CameraCalibration, expected: CameraCalibration): void {
  expect(actual.imageWidth).toBe(expected.imageWidth);
  expect(actual.imageHeight).toBe(expected.imageHeight);
  actual.points.forEach((point, index) => {
    const other = expected.points[index];
    expect(Math.abs(point.x - (other?.x ?? NaN))).toBeLessThan(1e-6);
    expect(Math.abs(point.y - (other?.y ?? NaN))).toBeLessThan(1e-6);
  });
}

describe('calibrationPointsInOrder', () => {
  const [p1, p2, p3, p4] = calibration({ cx: 500, cy: 400, scale: 2, squashX: 0.6, rotateDegrees: 20 }).points;

  it('accepts the reference order', () => {
    expect(calibrationPointsInOrder([p1, p2, p3, p4])).toBe(true);
  });

  it('rejects points 2 and 4 swapped', () => {
    expect(calibrationPointsInOrder([p1, p4, p3, p2])).toBe(false);
  });

  it('rejects a non-convex quad', () => {
    // Punkt 2 wciśnięty za przekątną 1–3, w stronę punktu 4.
    const dent = { x: (p1.x + p3.x) / 2 - 0.1 * (p2.x - p4.x), y: (p1.y + p3.y) / 2 - 0.1 * (p2.y - p4.y) };
    expect(calibrationPointsInOrder([p1, dent, p3, p4])).toBe(false);
  });

  it('rejects three collinear points', () => {
    expect(calibrationPointsInOrder([p1, { x: (p1.x + p3.x) / 2, y: (p1.y + p3.y) / 2 }, p3, p4])).toBe(false);
  });
});

describe('rotateCalibration', () => {
  const tilted = calibration({ cx: 520, cy: 480, scale: 1.8, squashX: 0.7, rotateDegrees: 10 });

  it('gives the same calibration after 20 segments', () => {
    expectSamePoints(rotateCalibration(tilted, 20), tilted);
  });

  it('undoes one step with minus one', () => {
    expectSamePoints(rotateCalibration(rotateCalibration(tilted, 1), -1), tilted);
  });

  it('moves the 20 label one segment clockwise', () => {
    const p = applyHomography(invertHomography(calibrationHomography(tilted)), { x: 0, y: 140 });
    expect(scorePoint(applyHomography(calibrationHomography(tilted), p)).hit).toEqual({ segment: 20, multiplier: 1 });
    expect(scorePoint(applyHomography(calibrationHomography(rotateCalibration(tilted, 1)), p)).hit).toEqual({ segment: 5, multiplier: 1 });
  });

  it('keeps the image size and does not clamp', () => {
    const edge = calibration({ cx: 170, cy: 500, scale: 1, squashX: 0.5 }, 340, 1000);
    const rotated = rotateCalibration(edge, 3);
    expect(rotated.imageWidth).toBe(340);
    expect(rotated.imageHeight).toBe(1000);
  });
});

describe('viewingAngle', () => {
  it('is 90 degrees head-on', () => {
    expect(viewingAngle(calibration(FRONT))).toBeCloseTo(90, 0);
    expect(Math.abs(viewingAngle(calibration(FRONT)) - 90)).toBeLessThan(0.5);
  });

  it('is 30 degrees with x squashed by half', () => {
    expect(Math.abs(viewingAngle(calibration({ ...FRONT, squashX: 0.5 })) - 30)).toBeLessThan(0.5);
  });

  it('is 45 degrees with x squashed by 1/sqrt(2)', () => {
    expect(Math.abs(viewingAngle(calibration({ ...FRONT, squashX: Math.SQRT1_2 })) - 45)).toBeLessThan(0.5);
  });

  it('does not depend on the image rotation', () => {
    const flat = viewingAngle(calibration({ ...FRONT, squashX: 0.5 }));
    expect(Math.abs(viewingAngle(calibration({ ...FRONT, squashX: 0.5, rotateDegrees: 30 })) - flat)).toBeLessThan(1e-6);
  });

  it('throws when the ring does not map to an ellipse', () => {
    // Horyzont odcina łuk koła między punktami 1 i 2, ale nie cięciwę. Czworokąt zostaje wypukły, a koło staje się hiperbolą.
    const u = { x: Math.sin(Math.PI / 5), y: Math.cos(Math.PI / 5) };
    const [p1, p2, p3, p4] = CALIBRATION_BOARD_POINTS.map((point) => {
      const w = 1 - (point.x * u.x + point.y * u.y) / 150;
      return { x: 500 + point.x / w, y: 500 - point.y / w };
    });
    if (!p1 || !p2 || !p3 || !p4) {
      throw new Error('missing point');
    }
    expect(calibrationPointsInOrder([p1, p2, p3, p4])).toBe(true);
    expect(() => viewingAngle({ imageWidth: 1000, imageHeight: 1000, points: [p1, p2, p3, p4] })).toThrow(Error);
  });
});

describe('boardFramePercent', () => {
  const fullCircle = ((Math.PI * 170 ** 2) / 1e6) * 100;

  it('is the circle area share head-on', () => {
    expect(fullCircle).toBeCloseTo(9.08, 2);
    expect(Math.abs(boardFramePercent(calibration(FRONT)) - fullCircle)).toBeLessThan(0.1);
  });

  it('counts only the part inside the image', () => {
    const half = boardFramePercent(calibration({ cx: 0, cy: 500, scale: 1 }));
    expect(Math.abs(half - fullCircle / 2)).toBeLessThan(0.1);
  });

  it('never exceeds 100', () => {
    const percent = boardFramePercent(calibration({ cx: 50, cy: 50, scale: 3 }, 100, 100));
    expect(percent).toBeLessThanOrEqual(100);
    expect(percent).toBeGreaterThan(99.9);
  });
});

describe('readingPrecision', () => {
  it('is 0.5 mm per pixel head-on with the r = 170 mm circle at a 340 px radius', () => {
    expect(readingPrecision(calibration({ cx: 500, cy: 500, scale: 2 }))).toBeCloseTo(0.5, 2);
  });

  it('takes the direction in which one pixel covers the most board', () => {
    // Ściśnięcie w x o połowę: piksel w poziomie obejmuje dwa razy więcej tarczy niż w pionie.
    expect(readingPrecision(calibration({ cx: 500, cy: 500, scale: 2, squashX: 0.5 }))).toBeCloseTo(1, 2);
  });
});

describe('calibrationErrorMm', () => {
  const reference = calibration({ cx: 500, cy: 500, scale: 1.5, squashX: 0.7, rotateDegrees: 4 });

  it('is zero for identical calibrations', () => {
    const error = calibrationErrorMm(reference, reference);
    expect(error.meanMm).toBeLessThan(1e-9);
    expect(error.maxMm).toBeLessThan(1e-9);
  });

  it('measures a shift in mm on the board', () => {
    const shifted = { ...reference, points: reference.points.map(({ x, y }) => ({ x: x + 1.5, y })) } as CameraCalibration;
    const error = calibrationErrorMm(reference, shifted);
    // 1,5 px w x przy 1,5 · 0,7 px na mm to około 1,43 mm wszędzie.
    expect(error.meanMm).toBeCloseTo(1.5 / 1.05, 1);
    expect(error.maxMm).toBeCloseTo(1.5 / 1.05, 1);
  });

  it('gives a large error for a candidate rotated by one segment', () => {
    const error = calibrationErrorMm(reference, rotateCalibration(reference, 1));
    expect(error.maxMm).toBeGreaterThan(40);
    expect(error.meanMm).toBeGreaterThan(20);
  });

  it('throws when the image sizes differ', () => {
    expect(() => calibrationErrorMm(reference, { ...reference, imageWidth: 999 })).toThrow('Calibration sizes differ');
  });
});
