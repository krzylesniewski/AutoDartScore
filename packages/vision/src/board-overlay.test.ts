import type { CameraCalibration } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { BOARD_RADII } from './board.js';
import { boardOverlay } from './board-overlay.js';
import { CALIBRATION_BOARD_POINTS } from './calibration.js';

// Na wprost, 2 px na mm, środek tarczy w (600, 500).
const CENTER = { x: 600, y: 500 };
const SCALE = 2;

function frontOn(): CameraCalibration {
  const [p1, p2, p3, p4] = CALIBRATION_BOARD_POINTS.map((point) => ({ x: CENTER.x + SCALE * point.x, y: CENTER.y - SCALE * point.y }));
  if (!p1 || !p2 || !p3 || !p4) {
    throw new Error('missing point');
  }
  return { imageWidth: 1200, imageHeight: 1000, points: [p1, p2, p3, p4] };
}

function radius(point: { x: number; y: number }): number {
  return Math.hypot(point.x - CENTER.x, point.y - CENTER.y) / SCALE;
}

describe('boardOverlay', () => {
  const overlay = boardOverlay(frontOn());

  it('has six closed rings and twenty wires', () => {
    expect(overlay.rings).toHaveLength(6);
    expect(overlay.wires).toHaveLength(20);
    for (const ring of overlay.rings) {
      expect(ring.length).toBeGreaterThanOrEqual(96);
    }
  });

  it('draws each ring at its radius', () => {
    Object.values(BOARD_RADII).forEach((expected, index) => {
      for (const point of overlay.rings[index] ?? []) {
        expect(radius(point)).toBeCloseTo(expected, 6);
      }
    });
  });

  it('runs the wires from the outer bull to the outer double edge', () => {
    for (const [from, to] of overlay.wires) {
      expect(radius(from)).toBeCloseTo(BOARD_RADII.outerBull, 6);
      expect(radius(to)).toBeCloseTo(BOARD_RADII.doubleOuter, 6);
    }
  });

  it('puts 20 straight above the centre and 6 straight to the right', () => {
    expect(overlay.labels.map((label) => label.segment)).toEqual([20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]);
    const twenty = overlay.labels[0]?.at;
    const six = overlay.labels[5]?.at;
    expect(twenty?.x).toBeCloseTo(CENTER.x, 6);
    expect(twenty?.y).toBeCloseTo(CENTER.y - 185 * SCALE, 6);
    expect(six?.x).toBeCloseTo(CENTER.x + 185 * SCALE, 6);
    expect(six?.y).toBeCloseTo(CENTER.y, 6);
  });

  it('throws for collinear points', () => {
    const calibration = frontOn();
    const [p1, , p3, p4] = calibration.points;
    expect(() => boardOverlay({ ...calibration, points: [p1, { x: (p1.x + p3.x) / 2, y: (p1.y + p3.y) / 2 }, p3, p4] })).toThrow(Error);
  });
});
