import { Hit, type CameraCalibration } from '@autoscore/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { D, MISS, S, T, type Dart } from '../test-helpers.js';
import type { MatchTurn } from './match-turns.js';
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
function photo(series: number, dart: number, calibration: CameraCalibration = CAL_A): PairablePhoto {
  clock += 1;
  const at = new Date(Date.UTC(2026, 11, 1, 18, 0, clock)).toISOString();
  return { id: `p${clock}`, series, dart, takenAt: at, receivedAt: at, calibration };
}

// Seria jak z telefonu: pusta tarcza i kolejne lotki.
function series(number: number, darts: number, calibration?: CameraCalibration): PairablePhoto[] {
  return Array.from({ length: darts + 1 }, (_, dart) => photo(number, dart, calibration));
}

function turns(list: readonly (readonly Dart[])[]): MatchTurn[] {
  return list.map((darts, index) => ({
    turn: index + 1,
    darts: darts.map(([segment, multiplier]) => ({ hit: Hit.parse({ segment, multiplier }), source: 'manual', verified: true })),
  }));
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

// LEG_301: tura 2 to same pudła, więc bez serii z lotkami.
const LEG_301 = turns([
  [T(20), T(20), T(20)],
  [MISS, MISS, MISS],
  [T(20), T(17), D(5)],
]);
const LEG_301_IDS = ['t001-d1', 't001-d2', 't001-d3', 't003-d1', 't003-d2', 't003-d3'];

describe('photoFileName', () => {
  it('pads the turn to at least 3 digits', () => {
    expect(photoFileName(7, 2)).toBe('t007-d2');
    expect(photoFileName(1234, 0)).toBe('t1234-d0');
  });
});

describe('photoSessions', () => {
  it('labels the series of a finished match in order, skipping a turn of misses that leaves no darts', () => {
    const sessions = photoSessions(MATCH, LEG_301, [...series(1, 3), ...series(2, 3)]);
    expect(sessions.map((session) => [session.name, session.calibration, session.firstPhoto.id])).toEqual([['phone-m1', CAL_A, 'p1']]);
    expect(events(sessions)).toEqual([
      ['phone-m1', 't001-d1', 'p1', 'p2', 20, 3, 1],
      ['phone-m1', 't001-d2', 'p2', 'p3', 20, 3, 1],
      ['phone-m1', 't001-d3', 'p3', 'p4', 20, 3, 1],
      ['phone-m1', 't003-d1', 'p5', 'p6', 20, 3, 3],
      ['phone-m1', 't003-d2', 'p6', 'p7', 17, 3, 3],
      ['phone-m1', 't003-d3', 'p7', 'p8', 5, 2, 3],
    ]);
  });

  it('numbers turns across all legs, so every series of a three-leg match keeps its own turn', () => {
    // Trzy legi po trzy tury z trzema trafieniami, także zamknięcie trzema lotkami. Serie od 1 do 9 przez całą grę.
    const nine = turns(Array.from({ length: 9 }, (_, index) => [S(index + 1), S(index + 1), D(index + 1)]));
    const photos = Array.from({ length: 9 }, (_, index) => series(index + 1, 3)).flat();
    const labelled = events(photoSessions(MATCH, nine, photos));
    expect(
      labelled
        .filter(([, id]) => String(id).endsWith('-d3'))
        .map(([, id, , , segment, multiplier, turn]) => [id, segment, multiplier, turn]),
    ).toEqual(Array.from({ length: 9 }, (_, index) => [photoFileName(index + 1, 3), index + 1, 2, index + 1]));
  });

  it('carries the source and verification of every dart into its event', () => {
    const phone = 'phone-0123456789abcdef';
    const darts = [
      { hit: Hit.parse({ segment: 20, multiplier: 3 }), source: 'manual', verified: true },
      { hit: Hit.parse({ segment: 0, multiplier: 0 }), source: phone, verified: false },
      { hit: Hit.parse({ segment: 5, multiplier: 1 }), source: phone, verified: false },
      { hit: Hit.parse({ segment: 1, multiplier: 1 }), source: phone, verified: true },
    ];
    const sessions = photoSessions(
      MATCH,
      [
        { turn: 1, darts: darts.slice(0, 3) },
        { turn: 2, darts: darts.slice(3) },
      ],
      [...series(1, 2), ...series(2, 1)],
    );
    expect(sessions.flatMap((session) => session.events.map(({ id, source, verified }) => [id, source, verified]))).toEqual([
      ['t001-d1', 'manual', true],
      ['t001-d2', phone, false],
      ['t002-d1', phone, true],
    ]);
  });

  it('gives the same labels whatever order the photos arrived in', () => {
    const photos = [...series(1, 3), ...series(2, 3)];
    expect(events(photoSessions(MATCH, LEG_301, [...photos].reverse()))).toEqual(events(photoSessions(MATCH, LEG_301, photos)));
  });

  it('labels each dart with the next throw that is not a miss', () => {
    expect(events(photoSessions(MATCH, turns([[S(5), MISS, T(20)]]), series(1, 2)))).toEqual([
      ['phone-m1', 't001-d1', 'p1', 'p2', 5, 1, 1],
      ['phone-m1', 't001-d2', 'p2', 'p3', 20, 3, 1],
    ]);
  });

  it('ignores a series without darts and gaps in the series numbers', () => {
    expect(ids(photoSessions(MATCH, LEG_301, [...series(1, 3), ...series(2, 0), ...series(4, 3)]))).toEqual(LEG_301_IDS);
  });

  it('leaves an unfinished, abandoned or never finished match unlabelled', () => {
    expect(photoSessions(MATCH, null, [...series(1, 3), ...series(2, 3)])).toEqual([]);
  });

  it.each([
    // Fałszywe wyjęcie dzieli turę 1 na dwie serie.
    ['a false removal', () => [...series(1, 2), ...series(2, 1), ...series(3, 3)], LEG_301],
    // Przeoczone wyjęcie łączy tury 1 i 3 w jedną serię, a lotki tury 3 są już czwartą i dalszą.
    ['a missed removal', () => series(1, 3), LEG_301],
    [
      'more dart photos than throws that are not a miss',
      () => [...series(1, 3), ...series(2, 3)],
      turns([
        [S(1), MISS, S(2)],
        [S(3), S(4), S(5)],
      ]),
    ],
    ['fewer dart photos than throws that are not a miss', () => [...series(1, 2), ...series(2, 3)], LEG_301],
    [
      'dart photos that are not exactly 1..N',
      () => [...series(1, 1), photo(1, 3), ...series(2, 3)],
      turns([
        [S(1), S(2)],
        [S(3), S(4), S(5)],
      ]),
    ],
    ['two photos of the same dart in one series', () => [...series(1, 3), photo(1, 2), ...series(2, 3)], LEG_301],
    ['two empty-board photos in one series', () => [photo(1, 0), ...series(1, 3), ...series(2, 3)], LEG_301],
    ['a phone that numbered the match from 1 again', () => [...series(1, 3), ...series(1, 3)], LEG_301],
  ] as const)('leaves the whole match unlabelled for %s', (_label, photos, matchTurns) => {
    expect(photoSessions(MATCH, matchTurns, photos())).toEqual([]);
  });

  // Tak wysyła telefon serię po starcie obserwacji. Jej lotka 1 mogła być szybkim wyjęciem starych lotek.
  it('counts a series without the empty board but gives it no labels and keeps the rest of the match', () => {
    expect(ids(photoSessions(MATCH, LEG_301, [...series(1, 3).slice(1), ...series(2, 3)]))).toEqual(LEG_301_IDS.slice(3));
  });

  it('skips an event whose before photo has another crop calibration and splits sessions by calibration', () => {
    const photos = [photo(1, 0, CAL_A), photo(1, 1, CAL_B), photo(1, 2, CAL_B), photo(1, 3, CAL_B), ...series(2, 3, CAL_A)];
    const sessions = photoSessions(MATCH, LEG_301, photos);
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
