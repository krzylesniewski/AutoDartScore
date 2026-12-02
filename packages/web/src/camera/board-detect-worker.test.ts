import { BOARD_DETECT_MAX_SIDE, calibrationErrorMm, scaleCalibration } from '@autoscore/vision';
import { renderBoardScene, SYNTHETIC_SCENES, type SyntheticScene } from '@autoscore/vision/node';
import { describe, expect, it } from 'vitest';
import { analysisSize, handleBoardDetectRequest, type BoardDetectRequest } from './board-detect-worker';

function scene(name: string): SyntheticScene {
  const found = SYNTHETIC_SCENES.find((item) => item.name === name);
  if (found === undefined) {
    throw new Error(`No scene ${name}`);
  }
  return found;
}

function request(render: ReturnType<typeof renderBoardScene>, imageWidth: number, imageHeight: number): BoardDetectRequest {
  const { frame } = render;
  const data = frame.data.buffer.slice(frame.data.byteOffset, frame.data.byteOffset + frame.data.byteLength) as ArrayBuffer;
  return { id: 7, source: { kind: 'frame', width: frame.width, height: frame.height, data }, imageWidth, imageHeight };
}

describe('handleBoardDetectRequest', () => {
  it('returns the calibration scaled to the full camera frame', () => {
    // Analiza na 960×540, a kamera daje 1920×1080: kalibracja ma wrócić w pikselach kamery.
    const render = renderBoardScene(scene('clean-45-left-roll0'));
    const response = handleBoardDetectRequest(request(render, 1920, 1080));
    if ('error' in response || response.detection.status !== 'found') {
      throw new Error(`Expected a board, got ${JSON.stringify(response)}`);
    }
    expect(response.id).toBe(7);
    const { calibration } = response.detection;
    expect([calibration.imageWidth, calibration.imageHeight]).toEqual([1920, 1080]);
    expect(calibrationErrorMm(scaleCalibration(render.calibration, 1920, 1080), calibration).maxMm).toBeLessThanOrEqual(3);
    expect(response.lighting.status).toBe('ok');
  });

  it('returns not_found with the lighting of the whole frame when there is no board', () => {
    const noBoard = renderBoardScene({ ...scene('degraded-dim-left'), board: false });
    const response = handleBoardDetectRequest(request(noBoard, 1920, 1080));
    if ('error' in response) {
      throw new Error(response.error);
    }
    expect(response.detection).toEqual({ status: 'not_found', reason: 'no_board' });
    expect(response.lighting.status).toBe('dark');
  });

  it('turns a failure into an error response with the request id', () => {
    // Node nie ma OffscreenCanvas, więc ścieżka z ImageBitmap kończy się błędem.
    const bitmap = { width: 1920, height: 1080, close: () => undefined } as unknown as ImageBitmap;
    const response = handleBoardDetectRequest({ id: 3, source: { kind: 'bitmap', bitmap }, imageWidth: 1920, imageHeight: 1080 });
    expect(response).toEqual({ id: 3, error: expect.stringContaining('OffscreenCanvas') as unknown });
  });
});

describe('analysisSize', () => {
  it('fits the longer side into BOARD_DETECT_MAX_SIDE without upscaling', () => {
    expect(analysisSize(1920, 1080)).toEqual({ width: BOARD_DETECT_MAX_SIDE, height: Math.round((1080 * BOARD_DETECT_MAX_SIDE) / 1920) });
    expect(analysisSize(1080, 1920)).toEqual({ width: Math.round((1080 * BOARD_DETECT_MAX_SIDE) / 1920), height: BOARD_DETECT_MAX_SIDE });
    expect(analysisSize(640, 480)).toEqual({ width: 640, height: 480 });
  });
});
