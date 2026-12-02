import { CameraCalibration } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import type { Frame } from './frame.js';
import { resizeFrame, scaleCalibration } from './frame-resize.js';

function frameOf(width: number, height: number, pixel: (x: number, y: number) => readonly [number, number, number]): Frame {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = pixel(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data, timestamp: 7 };
}

function at(frame: Frame, x: number, y: number): number[] {
  const index = (y * frame.width + x) * 4;
  return [...frame.data.slice(index, index + 4)];
}

describe('resizeFrame', () => {
  it('scales the longer side to maxSide and keeps the aspect ratio', () => {
    const resized = resizeFrame(
      frameOf(1920, 1080, () => [10, 20, 30]),
      1024,
    );
    expect([resized.width, resized.height]).toEqual([1024, 576]);
    expect(resized.data.length).toBe(1024 * 576 * 4);
    expect(resized.timestamp).toBe(7);
    expect(at(resized, 500, 300)).toEqual([10, 20, 30, 255]);
  });

  it('handles portrait frames', () => {
    const resized = resizeFrame(
      frameOf(540, 960, () => [0, 0, 0]),
      480,
    );
    expect([resized.width, resized.height]).toEqual([270, 480]);
  });

  it('averages the covered pixels', () => {
    // Pionowe pasy 0 i 200: każdy piksel wyniku 2:1 obejmuje po jednym z każdego.
    const resized = resizeFrame(
      frameOf(8, 4, (x) => (x % 2 === 0 ? [0, 0, 0] : [200, 100, 50])),
      4,
    );
    expect([resized.width, resized.height]).toEqual([4, 2]);
    for (let x = 0; x < 4; x += 1) {
      expect(at(resized, x, 1)).toEqual([100, 50, 25, 255]);
    }
  });

  it('weighs pixels covered in part by a fractional step', () => {
    // 3 → 2: pierwszy piksel wyniku to cały piksel 0 i połowa piksela 1.
    const resized = resizeFrame(
      frameOf(3, 1, (x) => [[0, 0, 0] as const, [90, 90, 90] as const, [180, 180, 180] as const][x] ?? [0, 0, 0]),
      2,
    );
    expect(at(resized, 0, 0).slice(0, 3)).toEqual([30, 30, 30]);
    expect(at(resized, 1, 0).slice(0, 3)).toEqual([150, 150, 150]);
  });

  it('never upscales', () => {
    const frame = frameOf(320, 180, () => [1, 2, 3]);
    expect(resizeFrame(frame, 1024)).toBe(frame);
  });
});

describe('scaleCalibration', () => {
  const calibration: CameraCalibration = {
    imageWidth: 1024,
    imageHeight: 576,
    points: [
      { x: 512, y: 100.25 },
      { x: 700.5, y: 288 },
      { x: 512, y: 475.75 },
      { x: 0, y: 576 },
    ],
  };

  it('scales x and y separately', () => {
    const full = scaleCalibration(calibration, 1920, 1080);
    expect(full.imageWidth).toBe(1920);
    expect(full.imageHeight).toBe(1080);
    expect(full.points[1].x).toBeCloseTo(700.5 * 1.875, 9);
    expect(full.points[1].y).toBeCloseTo(288 * 1.875, 9);
    expect(full.points[3]).toEqual({ x: 0, y: 1080 });
    expect(CameraCalibration.safeParse(full).success).toBe(true);
  });

  it('round-trips to the original size', () => {
    const back = scaleCalibration(scaleCalibration(calibration, 1919, 1081), 1024, 576);
    back.points.forEach((point, index) => {
      expect(point.x).toBeCloseTo(calibration.points[index]?.x ?? NaN, 9);
      expect(point.y).toBeCloseTo(calibration.points[index]?.y ?? NaN, 9);
    });
  });
});
