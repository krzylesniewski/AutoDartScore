import { CameraCalibration } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { scorePoint } from './board.js';
import type { Point } from './board.js';
import { BOARD_CROP_RADIUS_MM, boardCrop } from './board-crop.js';
import { CALIBRATION_BOARD_POINTS, calibrationHomography } from './calibration.js';
import { applyHomography } from './homography.js';
import type { Homography } from './homography.js';

// Tarcza (mm, y w górę) → obraz (px, y w dół): środek w (cx, cy), scale px na mm.
function flat(cx: number, cy: number, scale: number): Homography {
  return [scale, 0, cx, 0, -scale, cy, 0, 0, 1];
}

function calibrationOf(boardToImage: Homography, imageWidth: number, imageHeight: number): CameraCalibration {
  const [a, b, c, d] = CALIBRATION_BOARD_POINTS.map((p) => applyHomography(boardToImage, p));
  return { imageWidth, imageHeight, points: [a!, b!, c!, d!] };
}

function moved(crop: ReturnType<typeof boardCrop>, p: Point): Point {
  return { x: ((p.x - crop.x) * crop.outputWidth) / crop.width, y: ((p.y - crop.y) * crop.outputHeight) / crop.height };
}

describe('boardCrop', () => {
  it('uses a radius of 170 mm plus 10 %', () => {
    expect(BOARD_CROP_RADIUS_MM).toBe(187);
  });

  it('frames a centred board with a margin around all four calibration points', () => {
    const calibration = calibrationOf(flat(960, 540, 2), 1920, 1080);
    const crop = boardCrop(calibration);
    expect(crop).toMatchObject({ x: 586, y: 166, width: 748, height: 748, outputWidth: 748, outputHeight: 748 });
    for (const p of calibration.points) {
      expect(p.x - crop.x).toBeGreaterThan(30);
      expect(crop.x + crop.width - p.x).toBeGreaterThan(30);
      expect(p.y - crop.y).toBeGreaterThan(30);
      expect(crop.y + crop.height - p.y).toBeGreaterThan(30);
    }
    expect(CameraCalibration.parse(crop.calibration)).toEqual(crop.calibration);
    expect(crop.calibration.points[0].x).toBeCloseTo(calibration.points[0].x - 586, 9);
  });

  it('clips a board near the image edge', () => {
    const calibration = calibrationOf(flat(345, 540, 2), 1920, 1080);
    expect(CameraCalibration.safeParse(calibration).success).toBe(true);
    const crop = boardCrop(calibration);
    expect(crop.x).toBe(0);
    expect(crop.width).toBe(345 + 374);
    expect(crop.height).toBe(748);
    expect(CameraCalibration.safeParse(crop.calibration).success).toBe(true);
  });

  it('clips at the right and bottom edges too', () => {
    const crop = boardCrop(calibrationOf(flat(1580, 740, 2), 1920, 1080));
    expect(crop.x + crop.width).toBe(1920);
    expect(crop.y + crop.height).toBe(1080);
  });

  it('scales a large board down to a 1024 px long side', () => {
    const crop = boardCrop(calibrationOf(flat(1920, 1080, 4), 3840, 2160));
    expect(crop.width).toBe(1496);
    expect(crop.outputWidth).toBe(1024);
    expect(crop.outputHeight).toBe(1024);
    expect(crop.calibration).toMatchObject({ imageWidth: 1024, imageHeight: 1024 });
    expect(CameraCalibration.safeParse(crop.calibration).success).toBe(true);
  });

  it('does not upscale a small board', () => {
    const crop = boardCrop(calibrationOf(flat(320, 240, 1), 640, 480));
    expect(crop).toMatchObject({ width: 374, height: 374, outputWidth: 374, outputHeight: 374 });
  });

  it('takes a smaller long side from the options', () => {
    const crop = boardCrop(calibrationOf(flat(960, 540, 2), 1920, 1080), { maxSide: 320 });
    expect(crop.outputWidth).toBe(320);
    expect(crop.outputHeight).toBe(320);
  });

  it('keeps the hits of the bull and T20 under perspective and scaling', () => {
    const perspective: Homography = [3.2, 0.4, 1900, -0.2, -2.1, 1100, 0.0004, -0.0006, 1];
    const calibration = CameraCalibration.parse(calibrationOf(perspective, 3840, 2160));
    const crop = boardCrop(calibration);
    expect(Math.max(crop.outputWidth, crop.outputHeight)).toBe(1024);
    const original = calibrationHomography(calibration);
    const cropped = calibrationHomography(crop.calibration);
    for (const board of [
      { x: 0, y: 0 },
      { x: 0, y: 103 },
    ]) {
      const p = applyHomography(perspective, board);
      const expected = scorePoint(applyHomography(original, p)).hit;
      expect(scorePoint(applyHomography(cropped, moved(crop, p))).hit).toEqual(expected);
    }
    expect(scorePoint({ x: 0, y: 0 }).hit).toEqual({ segment: 25, multiplier: 2 });
    expect(scorePoint({ x: 0, y: 103 }).hit).toEqual({ segment: 20, multiplier: 3 });
  });

  it('throws for a board outside the image', () => {
    const calibration = calibrationOf(flat(-1000, -1000, 2), 1920, 1080);
    expect(() => boardCrop(calibration)).toThrow('The board crop lies outside the image');
  });
});
