import type { CameraCalibration } from '@autoscore/schema';
import { CALIBRATION_BOARD_POINTS, rotateCalibration, type LightingAssessment } from '@autoscore/vision';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AutoDetection, BoardDetectionRunner } from './board-detection-runner';
import { AUTO_CALIBRATION_GIVE_UP_MS, AUTO_CALIBRATION_SAMPLE_MS, useAutoCalibration } from './use-auto-calibration';

// Tarcza na wprost w kadrze 1920×1080, 2 px na mm.
const CALIBRATION: CameraCalibration = {
  imageWidth: 1920,
  imageHeight: 1080,
  points: CALIBRATION_BOARD_POINTS.map(({ x, y }) => ({ x: 960 + 2 * x, y: 540 - 2 * y })) as unknown as CameraCalibration['points'],
};
const OK: LightingAssessment = { status: 'ok', meanLuminance: 120, clippedFraction: 0 };
const DARK: LightingAssessment = { status: 'dark', meanLuminance: 30, clippedFraction: 0 };
const FOUND: AutoDetection = { detection: { status: 'found', calibration: CALIBRATION, quality: 0.9, twenty: 'sure' }, lighting: OK };
const MISSING: AutoDetection = { detection: { status: 'not_found', reason: 'no_board' }, lighting: DARK };

interface FakeRunner extends BoardDetectionRunner {
  readonly calls: number;
  resolve(outcome: AutoDetection | null): Promise<void>;
  readonly disposed: boolean;
}

function fakeRunner(): FakeRunner {
  const waiting: ((outcome: AutoDetection | null) => void)[] = [];
  let calls = 0;
  let disposed = false;
  return {
    get calls() {
      return calls;
    },
    get disposed() {
      return disposed;
    },
    detect: () => {
      calls += 1;
      return new Promise((resolve) => waiting.push(resolve));
    },
    dispose: () => {
      disposed = true;
    },
    // Rozstrzyga najstarszą próbkę i czeka, aż React przyjmie wynik.
    resolve: async (outcome) => {
      await act(async () => {
        waiting.shift()?.(outcome);
        await Promise.resolve();
      });
    },
  };
}

const element = { videoWidth: 1920, videoHeight: 1080 } as HTMLVideoElement;

function setup(runner: FakeRunner, enabled = true) {
  const factory = vi.fn(() => runner);
  const video = { current: element };
  const hook = renderHook(({ on }) => useAutoCalibration({ video, enabled: on, runner: factory }), { initialProps: { on: enabled } });
  return { ...hook, factory };
}

function tick(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useAutoCalibration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('samples every AUTO_CALIBRATION_SAMPLE_MS with at most one detection in flight', async () => {
    const runner = fakeRunner();
    const { result } = setup(runner);
    expect(result.current.status).toBe('searching');
    expect(runner.calls).toBe(0);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    expect(runner.calls).toBe(1);
    tick(3 * AUTO_CALIBRATION_SAMPLE_MS);
    expect(runner.calls).toBe(1);
    await runner.resolve(MISSING);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    expect(runner.calls).toBe(2);
  });

  it('shows the found calibration and keeps it through misses until the give-up time', async () => {
    const runner = fakeRunner();
    const { result } = setup(runner);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve(FOUND);
    expect(result.current.status).toBe('found');
    expect(result.current.result?.status === 'valid' && result.current.result.calibration).toEqual(CALIBRATION);
    expect(result.current.lighting).toEqual(OK);

    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve(MISSING);
    expect(result.current.status).toBe('found');
    expect(result.current.lighting).toEqual(DARK);

    tick(AUTO_CALIBRATION_GIVE_UP_MS - 2 * AUTO_CALIBRATION_SAMPLE_MS);
    expect(result.current.status).toBe('found');
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    expect(result.current.status).toBe('lost');
    expect(result.current.result).toBeNull();
    expect(result.current.lighting).toEqual(DARK);
  });

  it('keeps the reason of the last miss and clears it when the board is found', async () => {
    const runner = fakeRunner();
    const { result } = setup(runner);
    expect(result.current.miss).toBeNull();
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve({ detection: { status: 'not_found', reason: 'partial' }, lighting: OK });
    expect(result.current.miss).toBe('partial');
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve({ detection: { status: 'not_found', reason: 'no_board' }, lighting: OK });
    expect(result.current.miss).toBe('no_board');
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve(FOUND);
    expect(result.current.miss).toBeNull();
    expect(result.current.twenty).toBe('sure');
  });

  it('keeps the rotation of the previous result while the 20 is only guessed', async () => {
    const runner = fakeRunner();
    const { result } = setup(runner);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve({ detection: { ...FOUND.detection, twenty: 'guess' } as AutoDetection['detection'], lighting: OK });
    expect(result.current.twenty).toBe('guess');
    const first = result.current.result?.status === 'valid' ? result.current.result.calibration : null;
    expect(first).toEqual(CALIBRATION);
    // Następna próbka zgaduje drugie z dwóch możliwych 20, dwa pola dalej. Siatka zostaje przy pierwszym.
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve({
      detection: { status: 'found', calibration: rotateCalibration(CALIBRATION, 2), quality: 0.9, twenty: 'guess' },
      lighting: OK,
    });
    const second = result.current.result?.status === 'valid' ? result.current.result.calibration : null;
    second?.points.forEach((point, index) => {
      expect(point.x).toBeCloseTo(CALIBRATION.points[index]?.x ?? NaN, 3);
      expect(point.y).toBeCloseTo(CALIBRATION.points[index]?.y ?? NaN, 3);
    });
  });

  it('follows the detector when it is sure about the 20', async () => {
    const runner = fakeRunner();
    const { result } = setup(runner);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve(FOUND);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    const rotated = rotateCalibration(CALIBRATION, 2);
    await runner.resolve({ detection: { status: 'found', calibration: rotated, quality: 0.9, twenty: 'sure' }, lighting: OK });
    expect(result.current.result?.status === 'valid' && result.current.result.calibration).toEqual(rotated);
  });

  it('becomes lost after the give-up time without any board from the start', () => {
    const runner = fakeRunner();
    const { result } = setup(runner);
    tick(AUTO_CALIBRATION_GIVE_UP_MS - 1);
    expect(result.current.status).toBe('searching');
    tick(1);
    expect(result.current.status).toBe('lost');
  });

  it('applies the rotation to the current and every later result', async () => {
    const runner = fakeRunner();
    const { result } = setup(runner);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve(FOUND);
    act(() => result.current.rotate());
    expect(result.current.rotation).toBe(1);
    const once = rotateCalibration(CALIBRATION, 1);
    expect(result.current.result?.status === 'valid' && result.current.result.calibration).toEqual(once);

    tick(AUTO_CALIBRATION_SAMPLE_MS);
    await runner.resolve(FOUND);
    expect(result.current.result?.status === 'valid' && result.current.result.calibration).toEqual(once);

    for (let k = 0; k < 19; k += 1) {
      act(() => result.current.rotate());
    }
    expect(result.current.rotation).toBe(0);
  });

  it('drops results that arrive after unmount and disposes the runner', async () => {
    const runner = fakeRunner();
    const { result, unmount } = setup(runner);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    const before = result.current;
    unmount();
    expect(runner.disposed).toBe(true);
    await runner.resolve(FOUND);
    expect(result.current).toBe(before);
  });

  it('stops sampling, drops late results and disposes the runner when disabled', async () => {
    const runner = fakeRunner();
    const { result, rerender, factory } = setup(runner);
    tick(AUTO_CALIBRATION_SAMPLE_MS);
    rerender({ on: false });
    expect(runner.disposed).toBe(true);
    await runner.resolve(FOUND);
    expect(result.current.status).toBe('searching');
    tick(10 * AUTO_CALIBRATION_SAMPLE_MS);
    expect(runner.calls).toBe(1);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('does not start a runner while disabled', () => {
    const runner = fakeRunner();
    const { factory } = setup(runner, false);
    tick(10 * AUTO_CALIBRATION_SAMPLE_MS);
    expect(factory).not.toHaveBeenCalled();
  });
});
