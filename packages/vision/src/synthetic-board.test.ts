import { CameraCalibration } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { scorePoint } from './board.js';
import { calibrationHomography } from './calibration.js';
import { viewingAngle } from './calibration-geometry.js';
import { applyHomography } from './homography.js';
import { renderBoardScene, SYNTHETIC_SCENES, type SyntheticScene } from './synthetic-board.js';

const SMALL: SyntheticScene = {
  name: 'small',
  group: 'clean',
  width: 240,
  height: 160,
  viewingAngle: 45,
  side: 'left',
  roll: 0,
  span: 0.8,
  noise: 5,
  seed: 3,
};

function pixel(scene: ReturnType<typeof renderBoardScene>, x: number, y: number): number[] {
  const index = (Math.floor(y) * scene.frame.width + Math.floor(x)) * 4;
  return [...scene.frame.data.slice(index, index + 3)];
}

describe('renderBoardScene', () => {
  it('is deterministic, noise included', () => {
    expect(renderBoardScene(SMALL).frame.data).toEqual(renderBoardScene(SMALL).frame.data);
  });

  it('returns the ground truth calibration with the requested viewing angle', () => {
    const { calibration, frame } = renderBoardScene({ ...SMALL, noise: 0 });
    expect([frame.width, frame.height, frame.data.length]).toEqual([240, 160, 240 * 160 * 4]);
    expect(CameraCalibration.safeParse(calibration).success).toBe(true);
    expect(viewingAngle(calibration)).toBeCloseTo(45, 0);
  });

  it('draws a red double 20 and a dark single 20 where the calibration puts them', () => {
    const render = renderBoardScene({ ...SMALL, width: 480, height: 320, noise: 0 });
    const toBoard = calibrationHomography(render.calibration);
    let red = 0;
    let checked = 0;
    for (let y = 0; y < 320; y += 1) {
      for (let x = 0; x < 480; x += 1) {
        const board = applyHomography(toBoard, { x: x + 0.5, y: y + 0.5 });
        const { hit, wireDistance } = scorePoint(board);
        if (hit.segment !== 20 || wireDistance < 3) {
          continue;
        }
        const [r = 0, g = 0, b = 0] = pixel(render, x, y);
        checked += 1;
        if (hit.multiplier === 1) {
          expect(Math.max(r, g, b)).toBeLessThan(80);
        } else if (r > 150 && g < 80 && b < 80) {
          red += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(red).toBeGreaterThan(10);
  });
});

describe('SYNTHETIC_SCENES', () => {
  it('has unique names', () => {
    const names = SYNTHETIC_SCENES.map((scene) => scene.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('frames the clean boards at 50 to 70 % of the shorter side', () => {
    for (const scene of SYNTHETIC_SCENES.filter((item) => item.group === 'clean')) {
      expect(scene.span).toBeGreaterThanOrEqual(0.5);
      expect(scene.span).toBeLessThanOrEqual(0.7);
    }
  });

  it('puts part of the partial boards outside the frame', () => {
    for (const scene of SYNTHETIC_SCENES.filter((item) => item.group === 'partial')) {
      const { calibration } = renderBoardScene({ ...scene, width: 96, height: 54 });
      expect(CameraCalibration.safeParse(calibration).success, scene.name).toBe(false);
    }
  });
});
