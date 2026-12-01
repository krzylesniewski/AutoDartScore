import { describe, expect, it } from 'vitest';
import { loupeLayout, toImagePoint } from './image-point';

// Obraz 1920×1080 pokazany w skali 1/2 od (10, 20).
const size = { width: 1920, height: 1080 };
const rect = { left: 10, top: 20, width: 960, height: 540 };

describe('toImagePoint', () => {
  it('scales each axis to image pixels', () => {
    expect(toImagePoint(10, 20, rect, size)).toEqual({ x: 0, y: 0 });
    expect(toImagePoint(490, 290, rect, size)).toEqual({ x: 960, y: 540 });
    expect(toImagePoint(970, 560, rect, size)).toEqual({ x: 1920, y: 1080 });
  });

  it('scales the axes separately', () => {
    expect(toImagePoint(110, 120, { left: 10, top: 20, width: 200, height: 400 }, { width: 400, height: 400 })).toEqual({ x: 200, y: 100 });
  });

  it('rounds to 0.1 px', () => {
    expect(toImagePoint(10.123, 20.456, rect, size)).toEqual({ x: 0.2, y: 0.9 });
  });

  it('clamps to the image', () => {
    expect(toImagePoint(-50, 2000, rect, size)).toEqual({ x: 0, y: 1080 });
    expect(toImagePoint(5000, -5, rect, size)).toEqual({ x: 1920, y: 0 });
  });

  it('gives 0 for a box without size', () => {
    expect(toImagePoint(100, 100, { left: 0, top: 0, width: 0, height: 0 }, size)).toEqual({ x: 0, y: 0 });
  });
});

describe('loupeLayout', () => {
  it('scales the displayed image and puts the point at the loupe centre', () => {
    const layout = loupeLayout({ x: 960, y: 270 }, size, { width: 960, height: 540 }, 3);
    expect(layout).toEqual({ width: 2880, height: 1620, left: -1440, top: -405 });
  });

  it('uses the displayed size, not the image size', () => {
    expect(loupeLayout({ x: 1920, y: 1080 }, size, { width: 480, height: 270 }, 2)).toEqual({
      width: 960,
      height: 540,
      left: -960,
      top: -540,
    });
  });
});
