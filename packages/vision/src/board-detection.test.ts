import { CameraCalibration } from '@autoscore/schema';
import { beforeAll, describe, expect, it } from 'vitest';
import { BOARD_DETECT_MAX_SIDE, detectBoard, type BoardDetection } from './board-detection.js';
import { calibrationErrorMm, rotateCalibration } from './calibration-geometry.js';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';
import { renderBoardScene, SYNTHETIC_SCENES, type SyntheticGroup, type SyntheticRender, type SyntheticScene } from './synthetic-board.js';

interface Outcome {
  readonly scene: SyntheticScene;
  readonly render: SyntheticRender;
  readonly detection: BoardDetection;
}

// Każda scena renderuje się i analizuje raz na cały plik.
let outcomes: Outcome[] = [];

beforeAll(() => {
  outcomes = SYNTHETIC_SCENES.map((scene) => {
    const render = renderBoardScene(scene);
    return { scene, render, detection: detectBoard(render.frame) };
  });
}, 240_000);

function group(name: SyntheticGroup): Outcome[] {
  return outcomes.filter((outcome) => outcome.scene.group === name);
}

// Kandydat obrócony o całe pola pasuje lepiej niż bez obrotu, czyli 20 jest gdzie indziej.
function wrongTwenty(reference: CameraCalibration, candidate: CameraCalibration): boolean {
  const own = calibrationErrorMm(reference, candidate).meanMm;
  for (let segments = 1; segments < 20; segments += 1) {
    if (calibrationErrorMm(reference, rotateCalibration(candidate, segments)).meanMm < own) {
      return true;
    }
  }
  return false;
}

function found(outcome: Outcome): CameraCalibration {
  if (outcome.detection.status !== 'found') {
    throw new Error(`${outcome.scene.name}: ${outcome.detection.status} ${outcome.detection.reason}`);
  }
  return outcome.detection.calibration;
}

describe('detectBoard on SYNTHETIC_SCENES', () => {
  it('has the scene groups the thresholds are about', () => {
    expect(group('clean')).toHaveLength(32);
    expect(group('degraded')).toHaveLength(10);
    expect(group('no_board')).toHaveLength(3);
    expect(group('partial').length).toBeGreaterThanOrEqual(2);
  });

  it('finds every clean board with the right 20, mean ≤ 1.5 mm and max ≤ 3 mm', () => {
    for (const outcome of group('clean')) {
      const calibration = found(outcome);
      const error = calibrationErrorMm(outcome.render.calibration, calibration);
      expect({ scene: outcome.scene.name, wrongTwenty: wrongTwenty(outcome.render.calibration, calibration) }).toEqual({
        scene: outcome.scene.name,
        wrongTwenty: false,
      });
      expect(error.meanMm, outcome.scene.name).toBeLessThanOrEqual(1.5);
      expect(error.maxMm, outcome.scene.name).toBeLessThanOrEqual(3);
      expect(calibration.imageWidth).toBe(outcome.scene.width);
      expect(calibration.imageHeight).toBe(outcome.scene.height);
    }
  });

  it('is sure about the 20 on every clean board', () => {
    for (const outcome of group('clean')) {
      expect(outcome.detection.status === 'found' && outcome.detection.twenty, outcome.scene.name).toBe('sure');
    }
  });

  it('finds the board with a guessed 20 when the camera is rolled so two red 20s are equally high', () => {
    for (const side of ['left', 'right'] as const) {
      const render = renderBoardScene({
        name: `rolled-15-${side}`,
        group: 'clean',
        width: 960,
        height: 540,
        viewingAngle: 45,
        side,
        roll: 15,
        span: 0.65,
      });
      const detection = detectBoard(render.frame);
      if (detection.status !== 'found') {
        throw new Error(`rolled-15-${side}: ${detection.reason}`);
      }
      expect(detection.twenty, side).toBe('guess');
      // Geometria jest pewna: jeden z obrotów o całe pola pokrywa się ze wzorcem.
      const best = Math.min(
        ...Array.from(
          { length: 20 },
          (_, segments) =>
            calibrationErrorMm(
              render.calibration,
              segments === 0 ? detection.calibration : rotateCalibration(detection.calibration, segments),
            ).maxMm,
        ),
      );
      expect(best, side).toBeLessThanOrEqual(3);
    }
  });

  it('finds at least 9 of 10 degraded boards, each with the right 20 and max ≤ 5 mm', () => {
    const degraded = group('degraded');
    const hits = degraded.filter((outcome) => outcome.detection.status === 'found');
    expect(hits.length).toBeGreaterThanOrEqual(9);
    for (const outcome of hits) {
      const calibration = found(outcome);
      expect(wrongTwenty(outcome.render.calibration, calibration), outcome.scene.name).toBe(false);
      expect(calibrationErrorMm(outcome.render.calibration, calibration).maxMm, outcome.scene.name).toBeLessThanOrEqual(5);
    }
  });

  it('finds no board where there is none', () => {
    for (const outcome of group('no_board')) {
      expect(outcome.detection, outcome.scene.name).toEqual({ status: 'not_found', reason: 'no_board' });
    }
  });

  it('either gives up on a board cut by the frame or returns a valid calibration with the right 20', () => {
    for (const outcome of group('partial')) {
      if (outcome.detection.status === 'not_found') {
        expect(outcome.detection.reason, outcome.scene.name).toBe('partial');
        continue;
      }
      expect(CameraCalibration.safeParse(outcome.detection.calibration).success).toBe(true);
      expect(wrongTwenty(outcome.render.calibration, outcome.detection.calibration), outcome.scene.name).toBe(false);
    }
  });

  it('reports quality from 0 to 1', () => {
    for (const outcome of outcomes) {
      if (outcome.detection.status === 'found') {
        expect(outcome.detection.quality).toBeGreaterThan(0);
        expect(outcome.detection.quality).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('detectBoard', () => {
  it('is deterministic', () => {
    const outcome = outcomes[0];
    if (outcome === undefined) {
      throw new Error('No scenes');
    }
    expect(detectBoard(outcome.render.frame)).toEqual(outcome.detection);
  });

  it('downscales large frames itself and returns points in the input pixels', () => {
    expect(BOARD_DETECT_MAX_SIDE).toBeGreaterThanOrEqual(640);
    expect(BOARD_DETECT_MAX_SIDE).toBeLessThanOrEqual(1024);
    const outcome = outcomes.find((item) => item.scene.name === 'clean-45-right-roll0');
    if (outcome === undefined) {
      throw new Error('No scene');
    }
    const detection = detectBoard(outcome.render.frame, { maxSide: 640 });
    expect(detection.status).toBe('found');
    if (detection.status === 'found') {
      expect([detection.calibration.imageWidth, detection.calibration.imageHeight]).toEqual([960, 540]);
      expect(calibrationErrorMm(outcome.render.calibration, detection.calibration).maxMm).toBeLessThanOrEqual(3);
    }
  });

  it('rejects a frame with too low quality for the caller', () => {
    const outcome = outcomes[0];
    if (outcome === undefined) {
      throw new Error('No scenes');
    }
    expect(detectBoard(outcome.render.frame, { minQuality: 1.01 })).toEqual({ status: 'not_found', reason: 'no_board' });
  });

  it('finds nothing on a flat frame', () => {
    const frame: Frame = { width: 64, height: 48, data: new Uint8Array(64 * 48 * FRAME_BYTES_PER_PIXEL).fill(128), timestamp: 0 };
    expect(detectBoard(frame)).toEqual({ status: 'not_found', reason: 'no_board' });
  });
});
