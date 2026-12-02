import { describe, expect, it } from 'vitest';
import { assessLighting, MAX_CLIPPED_FRACTION, MIN_MEAN_LUMINANCE } from './lighting.js';
import { renderBoardScene, SYNTHETIC_SCENES, type SyntheticScene } from './synthetic-board.js';

function scene(name: string): SyntheticScene {
  const found = SYNTHETIC_SCENES.find((item) => item.name === name);
  if (found === undefined) {
    throw new Error(`No scene ${name}`);
  }
  return found;
}

describe('assessLighting', () => {
  it('is ok on the default render', () => {
    const { frame, calibration } = renderBoardScene(scene('clean-45-left-roll0'));
    const lighting = assessLighting(frame, calibration);
    expect(lighting.status).toBe('ok');
    expect(lighting.meanLuminance).toBeGreaterThan(MIN_MEAN_LUMINANCE);
    expect(lighting.clippedFraction).toBeLessThanOrEqual(MAX_CLIPPED_FRACTION);
  });

  it('is dark on the dim render', () => {
    const { frame, calibration } = renderBoardScene(scene('degraded-dim-left'));
    expect(assessLighting(frame, calibration).status).toBe('dark');
  });

  it('is overexposed on the bright render', () => {
    const { frame, calibration } = renderBoardScene(scene('degraded-bright-left'));
    const lighting = assessLighting(frame, calibration);
    expect(lighting.status).toBe('overexposed');
    expect(lighting.clippedFraction).toBeGreaterThan(MAX_CLIPPED_FRACTION);
  });

  it('measures only the board with a calibration and the whole frame without one', () => {
    const { frame, calibration } = renderBoardScene(scene('degraded-bright-left'));
    // Ściana prześwietla się bardziej niż tarcza, więc cały kadr ma więcej obciętych pikseli.
    expect(assessLighting(frame, null).clippedFraction).toBeGreaterThan(assessLighting(frame, calibration).clippedFraction);
  });

  it('accepts a calibration in another size of the same image', () => {
    const { frame, calibration } = renderBoardScene(scene('clean-45-left-roll0'));
    const scaled = {
      imageWidth: calibration.imageWidth * 2,
      imageHeight: calibration.imageHeight * 2,
      points: calibration.points.map(({ x, y }) => ({ x: x * 2, y: y * 2 })) as typeof calibration.points,
    };
    expect(assessLighting(frame, scaled).meanLuminance).toBeCloseTo(assessLighting(frame, calibration).meanLuminance, 6);
  });
});
