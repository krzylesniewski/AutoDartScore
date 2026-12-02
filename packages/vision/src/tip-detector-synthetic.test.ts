import { describe, expect, it } from 'vitest';
import { BOARD_SEGMENTS, scorePoint } from './board.js';
import type { Point } from './board.js';
import { summarize } from './evaluation.js';
import type { EventResult } from './evaluation.js';
import type { ExpectedEvent } from './fixtures.js';
import { boardPoint, createScene, renderPair, segmentAngle } from './synthetic-scene.js';
import type { DartPlacement, PairOptions, PhoneSide } from './synthetic-scene.js';
import { tipDetector } from './tip-detector.js';

type Category = 'clear' | 'near-wire' | 'occluded' | 'none';

interface SyntheticEvent {
  readonly id: string;
  readonly side: PhoneSide;
  readonly category: Category;
  readonly options: PairOptions;
}

const NONE: ExpectedEvent = { kind: 'none' };

// Telefon stoi po stronie czubka, bo lotka na zdjęciu leży po stronie dalszej od telefonu, a wycinek
// tarczy obcina lotkę wystającą za jego krawędź.
function sideFor(tip: Point, fallback: PhoneSide): PhoneSide {
  if (Math.abs(tip.x) < 1) {
    return fallback;
  }
  return tip.x < 0 ? 'left' : 'right';
}

function dart(
  id: string,
  category: Category,
  tip: Point,
  extra: Omit<PairOptions, 'dart'> = {},
  fallback: PhoneSide = 'left',
): SyntheticEvent {
  return { id, side: sideFor(tip, fallback), category, options: { dart: { tip }, ...extra } };
}

function radialOffset(boundary: number, radius: number, mm: number): number {
  return boundary - (Math.asin(mm / radius) * 180) / Math.PI;
}

function buildEvents(): SyntheticEvent[] {
  const events: SyntheticEvent[] = [];
  BOARD_SEGMENTS.forEach((segment, i) => {
    const earlier: DartPlacement[] = i % 5 === 0 ? [{ tip: boardPoint(segmentAngle(segment) + 180, 90) }] : [];
    events.push(
      dart(`S${segment}`, 'clear', boardPoint(segmentAngle(segment), i % 2 === 0 ? 60 : 135), { earlier }, i % 4 < 2 ? 'left' : 'right'),
    );
  });
  for (const segment of [20, 1, 6, 15, 3, 19, 11, 12]) {
    events.push(dart(`D${segment}`, 'clear', boardPoint(segmentAngle(segment), 166), {}, 'right'));
  }
  for (const segment of [20, 18, 13, 10, 17, 7, 8, 9]) {
    events.push(dart(`T${segment}`, 'clear', boardPoint(segmentAngle(segment), 103), {}, 'left'));
  }
  [0, 90, 180, 270].forEach((angle, i) => {
    events.push(dart(`25-${angle}`, 'clear', boardPoint(angle, 11), {}, i % 2 === 0 ? 'left' : 'right'));
  });
  [
    [0, 0],
    [60, 3],
    [150, 2],
    [300, 3],
  ].forEach(([angle = 0, radius = 0], i) => {
    events.push(dart(`Bull-${angle}`, 'clear', boardPoint(angle, radius), {}, i % 2 === 0 ? 'right' : 'left'));
  });
  for (const [angle, radius] of [
    [100, 179],
    [250, 180],
    [330, 178],
  ] as const) {
    events.push(dart(`Miss-${angle}`, 'clear', boardPoint(angle, radius)));
  }

  events.push(
    dart('near-radial-20-1', 'near-wire', boardPoint(radialOffset(9, 60, 1), 60)),
    dart('near-radial-4-13', 'near-wire', boardPoint(radialOffset(63, 130, 0.5), 130)),
    dart('near-treble-6', 'near-wire', boardPoint(segmentAngle(6), 106)),
    dart('near-double-11', 'near-wire', boardPoint(segmentAngle(11), 161.2)),
    dart('near-outer-14', 'near-wire', boardPoint(segmentAngle(14), 171)),
    dart('near-bull', 'near-wire', boardPoint(200, 5.5)),
    dart('near-outer-bull', 'near-wire', boardPoint(300, 16.6)),
  );

  // Wcześniejsza lotka zasłania czubek nowej albo przecina ją w połowie, z obu stron tarczy.
  for (const [segment, mirror] of [
    [11, 1],
    [6, -1],
  ] as const) {
    const covered = boardPoint(segmentAngle(segment), 120);
    events.push(
      dart(`occluded-tip-${segment}`, 'occluded', covered, { occluder: { tip: { x: covered.x - 10 * mirror, y: covered.y - 2 } } }),
      dart(`occluded-barrel-${segment}`, 'occluded', covered, {
        occluder: { tip: { x: covered.x + 20 * mirror, y: covered.y + 20 }, tilt: { x: 0, y: -0.9 } },
      }),
    );
  }

  events.push(
    { id: 'none-still-left', side: 'left', category: 'none', options: {} },
    { id: 'none-still-right', side: 'right', category: 'none', options: { earlier: [{ tip: boardPoint(segmentAngle(10), 103) }] } },
    { id: 'none-light-left', side: 'left', category: 'none', options: { brightness: { gain: 1.4, offset: 20 } } },
    { id: 'none-light-right', side: 'right', category: 'none', options: { brightness: { gain: 0.6, offset: -10 } } },
  );
  return events;
}

function expectedFor(event: SyntheticEvent): ExpectedEvent {
  if (event.options.dart === undefined) {
    return NONE;
  }
  return { kind: 'dart', ...scorePoint(event.options.dart.tip).hit };
}

describe('tip detector on synthetic pairs', () => {
  it('reads every clear dart, sends near-wire and occluded darts to review and never reads wrong', async () => {
    const events = buildEvents();
    const results: EventResult[] = [];
    let seed = 100;
    for (const event of events) {
      const scene = createScene({ side: event.side });
      const pair = renderPair(scene, { ...event.options, seed: seed++ });
      results.push({
        session: `synthetic-${event.side}`,
        calibrated: true,
        id: event.id,
        expected: expectedFor(event),
        detection: await tipDetector.detect({ before: pair.before, after: pair.after, calibration: scene.calibration }),
      });
    }

    const count = (predicate: (e: SyntheticEvent) => boolean): number => events.filter(predicate).length;
    const label = (e: SyntheticEvent): string => {
      const expected = expectedFor(e);
      return expected.kind === 'dart' ? `${expected.segment}x${expected.multiplier}` : expected.kind;
    };
    expect(events.length).toBeGreaterThanOrEqual(60);
    expect(
      new Set(events.filter((e) => e.category === 'clear' && label(e).endsWith('x1') && !label(e).startsWith('25')).map(label)).size,
    ).toBe(20);
    expect(count((e) => e.category === 'clear' && label(e).endsWith('x2') && !label(e).startsWith('25'))).toBeGreaterThanOrEqual(8);
    expect(count((e) => e.category === 'clear' && label(e).endsWith('x3'))).toBeGreaterThanOrEqual(8);
    expect(count((e) => e.category === 'clear' && label(e) === '25x1')).toBeGreaterThanOrEqual(4);
    expect(count((e) => e.category === 'clear' && label(e) === '25x2')).toBeGreaterThanOrEqual(4);
    expect(count((e) => e.category === 'clear' && label(e) === '0x0')).toBeGreaterThanOrEqual(3);
    expect(count((e) => e.category === 'near-wire')).toBeGreaterThanOrEqual(6);
    expect(count((e) => e.category === 'occluded')).toBeGreaterThanOrEqual(2);
    expect(count((e) => e.category === 'none')).toBeGreaterThanOrEqual(4);
    expect(count((e) => e.side === 'left')).toBeGreaterThan(0);
    expect(count((e) => e.side === 'right')).toBeGreaterThan(0);
    for (const event of events) {
      const tip = event.options.dart?.tip;
      if (tip !== undefined && event.category === 'clear') {
        expect(scorePoint(tip).wireDistance, event.id).toBeGreaterThanOrEqual(3);
      }
      if (tip !== undefined && event.category === 'near-wire') {
        expect(scorePoint(tip).wireDistance, event.id).toBeLessThanOrEqual(1 + 1e-9);
      }
    }

    const report = summarize(results, { detector: 'tip', threshold: 0.8 });
    const byId = new Map(report.events.map((e) => [e.id, e]));
    const mismatches = events.flatMap((event) => {
      const expected = { clear: 'correct', 'near-wire': 'pending', occluded: 'pending', none: 'correct' }[event.category];
      const reported = byId.get(event.id);
      return reported?.outcome === expected
        ? []
        : [`${event.id} (${event.side}): ${reported?.outcome} ${JSON.stringify(reported?.detection)}`];
    });
    expect(mismatches).toEqual([]);
    expect(report.totals).toEqual({ events: 62, correct: 51, pending: 11, wrong: 0, unscored: 0 });
    expect(report.hits).toMatchObject({ scored: 58, correct: 47, pending: 11, wrong: 0 });
    expect(report.kinds.none).toEqual({ expected: 4, correct: 4, detectedAs: { dart: 0, removal: 0, none: 4 } });
  }, 30_000);
});
