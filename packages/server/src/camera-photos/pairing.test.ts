import { Hit, type CameraCalibration } from '@autoscore/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { D, MISS, S, T, type Dart } from '../test-helpers.js';
import type { WonLeg } from './legs.js';
import { photoFileName, photoSessions, type PairablePhoto, type PhotoSession } from './pairing.js';

const CAL_A: CameraCalibration = {
  imageWidth: 748,
  imageHeight: 748,
  points: [
    { x: 321.3, y: 38.2 },
    { x: 709.8, y: 321.3 },
    { x: 426.7, y: 709.8 },
    { x: 38.2, y: 426.7 },
  ],
};
const CAL_B: CameraCalibration = { ...CAL_A, points: [{ x: 320, y: 40 }, CAL_A.points[1], CAL_A.points[2], CAL_A.points[3]] };

const MATCH = { id: 'm1' };

let clock = 0;
function photo(legIndex: number, series: number, dart: number, calibration: CameraCalibration = CAL_A): PairablePhoto {
  clock += 1;
  const at = new Date(Date.UTC(2026, 11, 1, 18, 0, clock)).toISOString();
  return { id: `p${clock}`, legIndex, series, dart, takenAt: at, receivedAt: at, calibration };
}

// Seria jak z telefonu: pusta tarcza i kolejne lotki.
function series(legIndex: number, number: number, darts: number, calibration?: CameraCalibration): PairablePhoto[] {
  return Array.from({ length: darts + 1 }, (_, dart) => photo(legIndex, number, dart, calibration));
}

function leg(legIndex: number, firstTurn: number, turns: readonly (readonly Dart[])[]): WonLeg {
  return {
    legIndex,
    turns: turns.map((darts, index) => ({
      turn: firstTurn + index,
      darts: darts.map(([segment, multiplier]) => Hit.parse({ segment, multiplier })),
    })),
  };
}

// Zdarzenia jako [sesja, id, przed, po, segment, mnożnik, tura].
function events(sessions: readonly PhotoSession<PairablePhoto>[]) {
  return sessions.flatMap((session) =>
    session.events.map((event) => [
      session.name,
      event.id,
      event.before.id,
      event.after.id,
      event.expected.segment,
      event.expected.multiplier,
      event.expected.turn,
    ]),
  );
}

function ids(sessions: readonly PhotoSession<PairablePhoto>[]): string[] {
  return events(sessions).map(([, id]) => String(id));
}

beforeEach(() => {
  clock = 0;
});

const LEG_0 = leg(0, 1, [
  [T(20), T(20), T(20)],
  [MISS, MISS, MISS],
  [T(20), T(17), D(5)],
]);
const LEG_1 = leg(1, 4, [
  [S(20), S(5), S(1)],
  [S(19), S(7), S(3)],
]);

describe('photoFileName', () => {
  it('pads the turn to at least 3 digits', () => {
    expect(photoFileName(7, 2)).toBe('t007-d2');
    expect(photoFileName(1234, 0)).toBe('t1234-d0');
  });
});

describe('photoSessions', () => {
  it('labels the series of a won leg in order, skipping a turn of misses that leaves no darts', () => {
    const photos = [...series(0, 1, 3), ...series(0, 2, 3)];
    const sessions = photoSessions(MATCH, [LEG_0], photos);
    expect(sessions.map((session) => [session.name, session.calibration, session.firstPhoto.id])).toEqual([['phone-m1', CAL_A, 'p1']]);
    expect(events(sessions)).toEqual([
      ['phone-m1', 't001-d1', 'p1', 'p2', 20, 3, 1],
      ['phone-m1', 't001-d2', 'p2', 'p3', 20, 3, 1],
      ['phone-m1', 't001-d3', 'p3', 'p4', 20, 3, 1],
      ['phone-m1', 't003-d1', 'p5', 'p6', 20, 3, 3],
      ['phone-m1', 't003-d2', 'p6', 'p7', 17, 3, 3],
      ['phone-m1', 't003-d3', 'p7', 'p8', 5, 2, 3],
    ]);
    expect(sessions[0]?.events.map((event) => [event.turn, event.dart])).toEqual([
      [1, 1],
      [1, 2],
      [1, 3],
      [3, 1],
      [3, 2],
      [3, 3],
    ]);
  });

  it('gives the same labels whatever order the photos arrived in', () => {
    const photos = [...series(0, 1, 3), ...series(0, 2, 3)];
    expect(events(photoSessions(MATCH, [LEG_0], [...photos].reverse()))).toEqual(events(photoSessions(MATCH, [LEG_0], photos)));
  });

  it('labels each dart with the next throw that is not a miss', () => {
    const won = leg(0, 1, [[S(5), MISS, T(20)]]);
    expect(events(photoSessions(MATCH, [won], series(0, 1, 2)))).toEqual([
      ['phone-m1', 't001-d1', 'p1', 'p2', 5, 1, 1],
      ['phone-m1', 't001-d2', 'p2', 'p3', 20, 3, 1],
    ]);
  });

  it('ignores a series without darts and gaps in the series numbers', () => {
    const photos = [...series(0, 1, 3), ...series(0, 2, 0), ...series(0, 4, 3)];
    expect(ids(photoSessions(MATCH, [LEG_0], photos))).toEqual(['t001-d1', 't001-d2', 't001-d3', 't003-d1', 't003-d2', 't003-d3']);
  });

  it('leaves a leg with a false removal unlabelled and still labels the next leg', () => {
    // Fałszywe wyjęcie dzieli turę 1 na dwie serie, więc leg 0 ma trzy serie z lotkami na dwie tury z trafieniami.
    const photos = [...series(0, 1, 2), ...series(0, 2, 1), ...series(0, 3, 3), ...series(1, 1, 3), ...series(1, 2, 3)];
    expect(ids(photoSessions(MATCH, [LEG_0, LEG_1], photos))).toEqual(['t004-d1', 't004-d2', 't004-d3', 't005-d1', 't005-d2', 't005-d3']);
  });

  it('leaves a leg with a missed removal unlabelled and still labels the next leg', () => {
    // Przeoczone wyjęcie łączy tury 1 i 3 w jedną serię, a lotki tury 3 są już czwartą i dalszą.
    const photos = [...series(0, 1, 3), ...series(1, 1, 3), ...series(1, 2, 3)];
    expect(ids(photoSessions(MATCH, [LEG_0, LEG_1], photos))).toEqual(['t004-d1', 't004-d2', 't004-d3', 't005-d1', 't005-d2', 't005-d3']);
  });

  it.each([
    [
      'more dart photos than throws that are not a miss',
      [...series(0, 1, 3), ...series(0, 2, 3)],
      [
        [S(1), MISS, S(2)],
        [S(3), S(4), S(5)],
      ],
    ],
    [
      'fewer dart photos than throws that are not a miss',
      [...series(0, 1, 2), ...series(0, 2, 3)],
      [
        [S(1), S(2), S(3)],
        [S(3), S(4), S(5)],
      ],
    ],
    [
      'dart photos that are not exactly 1..N',
      [...series(0, 1, 1), photo(0, 1, 3), ...series(0, 2, 3)],
      [
        [S(1), S(2)],
        [S(3), S(4), S(5)],
      ],
    ],
    [
      'two photos of the same dart in one series',
      [...series(0, 1, 3), photo(0, 1, 2), ...series(0, 2, 3)],
      [
        [S(1), S(2), S(3)],
        [S(3), S(4), S(5)],
      ],
    ],
    [
      'a phone that numbered the leg from 1 again',
      [...series(0, 1, 3), ...series(0, 1, 3)],
      [
        [S(1), S(2), S(3)],
        [S(3), S(4), S(5)],
      ],
    ],
  ] as const)('leaves a leg unlabelled for %s', (_label, photos, turns) => {
    clock = 0;
    expect(photoSessions(MATCH, [leg(0, 1, turns)], photos)).toEqual([]);
  });

  it('labels only won legs, so a leg in progress or of an abandoned match stays unlabelled', () => {
    const photos = [...series(0, 1, 3), ...series(0, 2, 3), ...series(1, 1, 3)];
    expect(ids(photoSessions(MATCH, [LEG_0], photos))).toEqual(['t001-d1', 't001-d2', 't001-d3', 't003-d1', 't003-d2', 't003-d3']);
    expect(photoSessions(MATCH, [], photos)).toEqual([]);
  });

  it('skips an event without its before photo but keeps the rest of the leg', () => {
    const photos = [...series(0, 1, 3).slice(1), ...series(0, 2, 3)];
    expect(ids(photoSessions(MATCH, [LEG_0], photos))).toEqual(['t001-d2', 't001-d3', 't003-d1', 't003-d2', 't003-d3']);
  });

  it('skips an event whose before photo has another crop calibration and splits sessions by calibration', () => {
    const photos = [photo(0, 1, 0, CAL_A), photo(0, 1, 1, CAL_B), photo(0, 1, 2, CAL_B), photo(0, 1, 3, CAL_B), ...series(0, 2, 3, CAL_A)];
    const sessions = photoSessions(MATCH, [LEG_0], photos);
    expect(sessions.map((session) => [session.name, session.calibration, session.firstPhoto.id])).toEqual([
      ['phone-m1', CAL_A, 'p1'],
      ['phone-m1-2', CAL_B, 'p2'],
    ]);
    expect(events(sessions).map(([name, id]) => [name, id])).toEqual([
      ['phone-m1', 't003-d1'],
      ['phone-m1', 't003-d2'],
      ['phone-m1', 't003-d3'],
      ['phone-m1-2', 't001-d2'],
      ['phone-m1-2', 't001-d3'],
    ]);
  });
});
