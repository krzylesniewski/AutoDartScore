import { HitReview } from '@autoscore/schema';
import type { CameraCalibration, Hit } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { baselineDetector } from './baseline-detector.js';
import { scorePoint } from './board.js';
import type { Point } from './board.js';
import { viewingAngle } from './calibration-geometry.js';
import type { Detection, Detector } from './detector.js';
import type { Frame } from './frame.js';
import { boardPoint, createScene, renderPair, segmentAngle } from './synthetic-scene.js';
import type { PairOptions, PhoneSide, Scene, ScenePair } from './synthetic-scene.js';
import { NEAR_WIRE_MM, createTipDetector, tipDetector } from './tip-detector.js';

type DartDetection = Extract<Detection, { kind: 'dart' }>;

const detections: Detection[] = [];

async function detect(scene: Scene, pair: ScenePair, detector: Detector = tipDetector): Promise<Detection> {
  const detection = await detector.detect({ before: pair.before, after: pair.after, calibration: scene.calibration });
  detections.push(detection);
  return detection;
}

function expectDart(detection: Detection): DartDetection {
  if (detection.kind !== 'dart') {
    throw new Error(`Expected a dart, got ${detection.kind}`);
  }
  return detection;
}

function key(hit: Hit | null): string {
  return hit === null ? 'null' : `${hit.segment}x${hit.multiplier}`;
}

function sideFor(tip: Point): PhoneSide {
  // Lotka na zdjęciu leży po stronie dalszej od telefonu, więc telefon stoi po stronie czubka.
  return tip.x < 0 ? 'left' : 'right';
}

function pairFor(side: PhoneSide, options: PairOptions, height?: number): { scene: Scene; pair: ScenePair } {
  const scene = createScene(height === undefined ? { side } : { side, height });
  return { scene, pair: renderPair(scene, options) };
}

function frame(width: number, height: number): Frame {
  return { width, height, data: new Uint8Array(width * height * 4), timestamp: 0 };
}

function calibrationFor(width: number, height: number): CameraCalibration {
  return {
    imageWidth: width,
    imageHeight: height,
    points: [
      { x: width * 0.45, y: height * 0.05 },
      { x: width * 0.95, y: height * 0.45 },
      { x: width * 0.55, y: height * 0.95 },
      { x: width * 0.05, y: height * 0.55 },
    ],
  };
}

const CLEAR: Readonly<Record<PhoneSide, readonly (readonly [string, Point])[]>> = {
  left: [
    ['single', boardPoint(segmentAngle(11), 60)],
    ['double', boardPoint(segmentAngle(14), 166)],
    ['treble', boardPoint(segmentAngle(8), 103)],
    ['Outer Bull', boardPoint(270, 11)],
    ['Bull', boardPoint(200, 2)],
    ['miss', boardPoint(250, 179)],
  ],
  right: [
    ['single', boardPoint(segmentAngle(6), 135)],
    ['double', boardPoint(segmentAngle(13), 166)],
    ['treble', boardPoint(segmentAngle(10), 103)],
    ['Outer Bull', boardPoint(90, 11)],
    ['Bull', boardPoint(45, 3)],
    ['miss', boardPoint(100, 179)],
  ],
};

describe('synthetic scene', () => {
  it('looks at the board from the side at about 45°', () => {
    for (const side of ['left', 'right'] as const) {
      const angle = viewingAngle(createScene({ side }).calibration);
      expect(angle).toBeGreaterThan(40);
      expect(angle).toBeLessThan(50);
    }
  });
});

describe('tipDetector with calibration', () => {
  for (const side of ['left', 'right'] as const) {
    it.each(CLEAR[side])(`reads a clear %s with the phone on the ${side}`, async (_, tip) => {
      const { scene, pair } = pairFor(side, { dart: { tip }, seed: 11 });
      const detection = expectDart(await detect(scene, pair));
      expect(key(detection.hit)).toBe(key(scorePoint(tip).hit));
      expect(detection.confidence).toBeGreaterThanOrEqual(0.8);
      expect(detection).not.toHaveProperty('reason');
    });
  }

  it.each([
    ['upright', { x: 0.05, y: 0.25 }],
    ['tilted so the flight is far from the tip', { x: 0.3, y: 0.6 }],
  ])('finds the tip within 3 px of the true tip, %s', async (_, tilt) => {
    for (const tip of [boardPoint(segmentAngle(12), 80), boardPoint(segmentAngle(2), 140)]) {
      const { scene, pair } = pairFor(sideFor(tip), { dart: { tip, tilt }, seed: 5 });
      const detection = expectDart(await detect(scene, pair));
      expect(detection.tip).toBeDefined();
      expect(pair.tip).not.toBeNull();
      expect(Math.hypot((detection.tip?.x ?? 0) - (pair.tip?.x ?? 0), (detection.tip?.y ?? 0) - (pair.tip?.y ?? 0))).toBeLessThanOrEqual(3);
    }
  });

  it.each<[string, Point, Hit]>([
    ['a radial wire', boardPoint(9 - (Math.asin(1 / 60) * 180) / Math.PI, 60), { segment: 1, multiplier: 1 }],
    ['the treble outer wire', boardPoint(segmentAngle(6), 106), { segment: 6, multiplier: 1 }],
    ['the outer double wire', boardPoint(segmentAngle(11), 171), { segment: 11, multiplier: 2 }],
  ])('sends a tip 1 mm from %s to review with both sides', async (_, tip, otherSide) => {
    expect(scorePoint(tip).wireDistance).toBeCloseTo(1, 6);
    const { scene, pair } = pairFor(sideFor(tip), { dart: { tip }, seed: 3 });
    const detection = expectDart(await detect(scene, pair));
    expect(detection.reason).toBe('near_wire');
    expect(detection.confidence).toBeLessThan(0.8);
    expect(detection.candidates.length).toBeGreaterThanOrEqual(2);
    const keys = detection.candidates.map(key);
    expect(keys).toContain(key(scorePoint(tip).hit));
    expect(keys).toContain(key(otherSide));
  });

  it('uses nearWireMm from the options', async () => {
    const tip = boardPoint(segmentAngle(6), 106);
    const { scene, pair } = pairFor('right', { dart: { tip }, seed: 3 });
    const detection = expectDart(await detect(scene, pair, createTipDetector({ nearWireMm: 0 })));
    expect(detection.reason).not.toBe('near_wire');
    expect(NEAR_WIRE_MM).toBe(2);
  });

  it.each([
    ['an earlier dart covers the tip', { x: -10, y: -2 }, undefined],
    ['an earlier dart crosses the barrel', { x: 20, y: 20 }, { x: 0, y: -0.9 }],
  ])('never gives a confident wrong hit when %s', async (_, offset, tilt) => {
    const tip = boardPoint(segmentAngle(11), 120);
    const occluder = { tip: { x: tip.x + offset.x, y: tip.y + offset.y }, ...(tilt === undefined ? {} : { tilt }) };
    const { scene, pair } = pairFor('left', { dart: { tip }, occluder, seed: 9 });
    const detection = expectDart(await detect(scene, pair));
    expect(['occlusion', 'low_confidence']).toContain(detection.reason);
    expect(detection.confidence).toBeLessThan(0.8);
  });

  it('reads a dart next to earlier darts that do not touch it', async () => {
    const tip = boardPoint(segmentAngle(16), 103);
    const earlier = [{ tip: boardPoint(segmentAngle(8), 60) }, { tip: boardPoint(segmentAngle(19), 140) }];
    const { scene, pair } = pairFor('left', { dart: { tip }, earlier, seed: 4 });
    const detection = expectDart(await detect(scene, pair));
    expect(key(detection.hit)).toBe('16x3');
    expect(detection).not.toHaveProperty('reason');
  });

  it.each([
    ['no change', {}],
    ['no change with earlier darts', { earlier: [{ tip: boardPoint(segmentAngle(20), 103) }] }],
    ['a global brightness change', { brightness: { gain: 1.4, offset: 20 } }],
  ])('gives none for %s', async (_, options: PairOptions) => {
    for (const side of ['left', 'right'] as const) {
      const { scene, pair } = pairFor(side, { ...options, seed: 2 });
      expect(await detect(scene, pair)).toEqual({ kind: 'none' });
    }
  });

  it('reads a calibrated crop narrower than 320 px', async () => {
    const tip = boardPoint(segmentAngle(9), 70);
    const { scene, pair } = pairFor('left', { dart: { tip }, seed: 6 }, 300);
    expect(scene.width).toBeLessThan(320);
    const detection = expectDart(await detect(scene, pair));
    expect(detection.hit).not.toBeNull();
  });

  it('runs on a 1024×1024 pair', async () => {
    const scene = createScene({ side: 'right', width: 1024, height: 1024 });
    const tip = boardPoint(segmentAngle(15), 103);
    const detection = expectDart(await detect(scene, renderPair(scene, { dart: { tip }, seed: 8 })));
    expect(key(detection.hit)).toBe('15x3');
  });
});

describe('tipDetector without calibration', () => {
  it.each([
    ['a dart', { dart: { tip: boardPoint(segmentAngle(20), 60) } }],
    ['no change', {}],
    ['a brightness change', { brightness: { gain: 1.4, offset: 20 } }],
  ])('classifies %s like the baseline and never reads a segment', async (_, options: PairOptions) => {
    const scene = createScene({ side: 'left' });
    const pair = renderPair(scene, { ...options, seed: 1 });
    const input = { before: pair.before, after: pair.after, calibration: null };
    const baseline = await baselineDetector.detect(input);
    const detection = await tipDetector.detect(input);
    detections.push(detection);
    expect(detection.kind).toBe(baseline.kind);
    if (detection.kind === 'dart') {
      expect(detection).toEqual({ kind: 'dart', hit: null, confidence: 0, candidates: [], reason: 'low_confidence' });
    }
  });
});

describe('tipDetector input checks', () => {
  it('rejects frames of different sizes', async () => {
    await expect(
      tipDetector.detect({ before: frame(400, 300), after: frame(400, 301), calibration: calibrationFor(400, 300) }),
    ).rejects.toThrow('Frame sizes differ: 400x300 and 400x301');
    await expect(tipDetector.detect({ before: frame(400, 300), after: frame(401, 300), calibration: null })).rejects.toThrow(
      'Frame sizes differ: 400x300 and 401x300',
    );
  });

  it('rejects frames that do not match the calibration size', async () => {
    await expect(
      tipDetector.detect({ before: frame(400, 300), after: frame(400, 300), calibration: calibrationFor(800, 600) }),
    ).rejects.toThrow('Frame 400x300 does not match calibration 800x600');
  });

  it('accepts a calibrated 64×64 crop and rejects a smaller one', async () => {
    await expect(tipDetector.detect({ before: frame(64, 64), after: frame(64, 64), calibration: calibrationFor(64, 64) })).resolves.toEqual(
      {
        kind: 'none',
      },
    );
    await expect(
      tipDetector.detect({ before: frame(63, 200), after: frame(63, 200), calibration: calibrationFor(63, 200) }),
    ).rejects.toThrow('Frame 63x200 is smaller than 64x64');
  });

  it('rejects uncalibrated frames under 320×180', async () => {
    await expect(tipDetector.detect({ before: frame(300, 200), after: frame(300, 200), calibration: null })).rejects.toThrow(
      'Frame 300x200 is smaller than 320x180',
    );
  });

  it.each([
    [{ nearWireMm: -1 }, 'nearWireMm'],
    [{ nearWireMm: Number.NaN }, 'nearWireMm'],
    [{ nearWireMm: Infinity }, 'nearWireMm'],
    [{ reviewBelow: 0 }, 'reviewBelow'],
    [{ reviewBelow: 1.5 }, 'reviewBelow'],
    [{ reviewBelow: Number.NaN }, 'reviewBelow'],
  ])('rejects the options %o', (options, field) => {
    expect(() => createTipDetector(options)).toThrow(field);
  });

  it('accepts the option bounds', () => {
    expect(createTipDetector({ nearWireMm: 0, reviewBelow: 1 }).name).toBe('tip');
    expect(tipDetector.name).toBe('tip');
  });
});

// Po wszystkich testach powyżej: każdy wynik z tego pliku spełnia niezmienniki kandydatów i schemat review.
describe('every detection from this file', () => {
  it('keeps the candidate invariants and fits HitReview', () => {
    const darts = detections.filter((d): d is DartDetection => d.kind === 'dart');
    expect(darts.length).toBeGreaterThan(20);
    expect(darts.some((d) => d.reason === 'near_wire')).toBe(true);
    expect(darts.some((d) => d.reason === 'occlusion')).toBe(true);
    for (const detection of darts) {
      const { hit, confidence, candidates } = detection;
      expect(candidates.length).toBeLessThanOrEqual(3);
      expect(new Set(candidates.map(key)).size).toBe(candidates.length);
      for (let i = 1; i < candidates.length; i++) {
        expect(candidates[i]?.probability).toBeLessThanOrEqual(candidates[i - 1]?.probability ?? 0);
      }
      expect(candidates.reduce((sum, c) => sum + c.probability, 0)).toBeLessThanOrEqual(1 + 1e-9);
      if (hit === null) {
        expect(candidates).toEqual([]);
        expect(confidence).toBe(0);
      } else {
        expect(key(candidates[0] ?? null)).toBe(key(hit));
        expect(candidates[0]?.probability).toBe(confidence);
      }
      if (detection.reason !== undefined) {
        expect(confidence).toBeLessThan(0.8);
        expect(() =>
          HitReview.parse({ reason: detection.reason, candidates, ...(detection.tip === undefined ? {} : { tip: detection.tip }) }),
        ).not.toThrow();
      } else {
        expect(confidence).toBeGreaterThanOrEqual(0.8);
      }
    }
  });
});
