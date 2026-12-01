import type { CameraCalibration, ThrowRecord } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createReplayCache } from '../replay-cache.js';
import { createStore } from '../store/store.js';
import { createGame, createPlayer, D, MISS, S, setup, T, throwDarts, undo, type Dart, type TestApp } from '../test-helpers.js';
import { photoName, photoSessions, type PairablePhoto, type PhotoSession } from './pairing.js';
import { throwTurns, type ThrowTurn, type ThrowTurns } from './throw-turns.js';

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
function photo(turn: number, dart: number, calibration: CameraCalibration = CAL_A): PairablePhoto {
  clock += 1;
  const at = new Date(Date.UTC(2026, 11, 1, 18, 0, clock)).toISOString();
  return { id: `p${clock}`, turn, dart, takenAt: at, receivedAt: at, calibration };
}

function series(turn: number, darts: readonly number[], calibration?: CameraCalibration): PairablePhoto[] {
  return darts.map((dart) => photo(turn, dart, calibration));
}

function record([segment, multiplier]: Dart, index: number): ThrowRecord {
  return {
    id: `r${index}`,
    matchId: MATCH.id,
    eventId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
    source: 'keypad',
    sequence: 0,
    segment,
    multiplier,
    confidence: 1,
    detectedAt: '2026-12-01T18:00:00.000Z',
    receivedAt: '2026-12-01T18:00:00.000Z',
  } as ThrowRecord;
}

function turn(number: number, darts: readonly Dart[], closed = true): ThrowTurn {
  return { turn: number, throws: darts.map(record), closed };
}

function turns(...list: ThrowTurn[]): ThrowTurns {
  return { turns: list, openTurn: list.filter((item) => item.closed).length + 1 };
}

// Zdarzenia jako [id, przed, po, segment, mnożnik, tura], żeby porównania były krótkie.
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

beforeEach(() => {
  clock = 0;
});

describe('photoName', () => {
  it('pads the turn to at least 3 digits', () => {
    expect(photoName({ turn: 7, dart: 2 })).toBe('t007-d2');
    expect(photoName({ turn: 1234, dart: 0 })).toBe('t1234-d0');
  });
});

describe('photoSessions', () => {
  it('labels each dart of a closed turn with the photo before it', () => {
    const photos = series(1, [0, 1, 2, 3]);
    const [session] = photoSessions(MATCH, turns(turn(1, [T(20), S(5), D(1)])), photos);
    expect(session?.name).toBe('phone-m1');
    expect(session?.calibration).toEqual(CAL_A);
    expect(session?.firstPhoto.id).toBe('p1');
    expect(session?.events.map((event) => event.expected)).toEqual([
      { kind: 'dart', segment: 20, multiplier: 3, turn: 1 },
      { kind: 'dart', segment: 5, multiplier: 1, turn: 1 },
      { kind: 'dart', segment: 1, multiplier: 2, turn: 1 },
    ]);
    expect(events([session!]).map(([, id, before, after]) => [id, before, after])).toEqual([
      ['t001-d1', 'p1', 'p2'],
      ['t001-d2', 'p2', 'p3'],
      ['t001-d3', 'p3', 'p4'],
    ]);
  });

  it('shifts the labels past a miss to the next dart that is not a miss', () => {
    const sessions = photoSessions(MATCH, turns(turn(1, [S(5), MISS, T(20)])), series(1, [0, 1, 2]));
    expect(events(sessions)).toEqual([
      ['phone-m1', 't001-d1', 'p1', 'p2', 5, 1, 1],
      ['phone-m1', 't001-d2', 'p2', 'p3', 20, 3, 1],
    ]);
  });

  it('skips a turn with more dart photos than darts that are not a miss', () => {
    expect(photoSessions(MATCH, turns(turn(1, [S(5), MISS, T(20)])), series(1, [0, 1, 2, 3]))).toEqual([]);
  });

  it('skips a turn with fewer dart photos than darts that are not a miss', () => {
    expect(photoSessions(MATCH, turns(turn(1, [S(5), S(6), S(7)])), series(1, [0, 1, 2]))).toEqual([]);
  });

  it('skips a turn whose dart photos are not exactly 1..N', () => {
    expect(photoSessions(MATCH, turns(turn(1, [S(5), S(6)])), series(1, [0, 1, 3]))).toEqual([]);
  });

  it('keeps the latest empty-board photo when dart 0 comes twice', () => {
    const photos = [...series(1, [0, 0]), ...series(1, [1])];
    expect(events(photoSessions(MATCH, turns(turn(1, [S(5), MISS, MISS])), photos))).toEqual([
      ['phone-m1', 't001-d1', 'p2', 'p3', 5, 1, 1],
    ]);
  });

  it('skips the whole turn when a dart photo comes twice', () => {
    const photos = [...series(1, [0, 1, 2, 2]), ...series(2, [0, 1])];
    const sessions = photoSessions(MATCH, turns(turn(1, [S(5), S(6), MISS]), turn(2, [S(7), MISS, MISS])), photos);
    expect(events(sessions)).toEqual([['phone-m1', 't002-d1', 'p5', 'p6', 7, 1, 2]]);
  });

  it('does not label the open turn', () => {
    const sessions = photoSessions(MATCH, turns(turn(1, [S(5)]), turn(2, [S(6)], false)), [...series(1, [0, 1]), ...series(2, [0, 1])]);
    expect(events(sessions)).toEqual([['phone-m1', 't001-d1', 'p1', 'p2', 5, 1, 1]]);
  });

  it('skips an event without its before photo', () => {
    const sessions = photoSessions(MATCH, turns(turn(1, [S(5), S(6), S(7)])), series(1, [1, 2, 3]));
    expect(events(sessions).map(([, id]) => id)).toEqual(['t001-d2', 't001-d3']);
  });

  it('skips an event whose before photo has a different crop calibration', () => {
    const photos = [photo(1, 0, CAL_A), photo(1, 1, CAL_B), photo(1, 2, CAL_B)];
    const sessions = photoSessions(MATCH, turns(turn(1, [S(5), S(6), MISS])), photos);
    expect(events(sessions)).toEqual([['phone-m1-2', 't001-d2', 'p2', 'p3', 6, 1, 1]]);
  });

  it('splits the sessions by crop calibration in order of the first photo', () => {
    const photos = [...series(1, [0, 1]), ...series(2, [0, 1], CAL_B), ...series(3, [0, 1])];
    const sessions = photoSessions(MATCH, turns(turn(1, [S(1)]), turn(2, [S(2)]), turn(3, [S(3)])), photos);
    expect(sessions.map((session) => [session.name, session.calibration, session.firstPhoto.id])).toEqual([
      ['phone-m1', CAL_A, 'p1'],
      ['phone-m1-2', CAL_B, 'p3'],
    ]);
    expect(events(sessions).map(([name, id]) => [name, id])).toEqual([
      ['phone-m1', 't001-d1'],
      ['phone-m1', 't003-d1'],
      ['phone-m1-2', 't002-d1'],
    ]);
  });

  it('leaves out sessions without events and handles a turn of misses only', () => {
    const photos = [...series(1, [0]), ...series(2, [0, 1], CAL_B)];
    expect(photoSessions(MATCH, turns(turn(1, [MISS, MISS, MISS]), turn(2, [S(2)], false)), photos)).toEqual([]);
  });
});

describe('photoSessions on a replayed match', () => {
  let t: TestApp;
  beforeEach(async () => {
    t = await setup();
  });
  afterEach(async () => {
    await t.close();
  });

  let matches = 0;
  async function newMatch(): Promise<string> {
    matches += 1;
    const players = [(await createPlayer(t.app, `Anna ${matches}`)).id, (await createPlayer(t.app, `Bartek ${matches}`)).id];
    return (await createGame(t.app, { type: 'match', playerIds: players, startingScore: 301, bestOf: 1 })).id;
  }

  async function labels(matchId: string, photos: readonly PairablePhoto[]) {
    const store = createStore(t.db);
    const match = await store.findMatch(matchId);
    const replay = await createReplayCache({ store, log: { warn: () => undefined }, maxEntries: 0 }).one(match!);
    return events(photoSessions({ id: matchId }, throwTurns(replay), photos)).map(
      ([, id, before, after, segment, multiplier, turnNumber]) => [id, before, after, segment, multiplier, turnNumber],
    );
  }

  it('gives the same labels whether the photos come before or after the throws', async () => {
    const photosFirst = series(1, [0, 1, 2, 3]);
    const early = await newMatch();
    await throwDarts(t.app, early, [T(20), S(5), D(1)]);
    clock = 0;
    const late = await newMatch();
    await throwDarts(t.app, late, [T(20), S(5), D(1)]);
    const photosLater = series(1, [0, 1, 2, 3]).map((item) => ({ ...item, receivedAt: '2099-01-01T00:00:00.000Z' }));

    const expected = [
      ['t001-d1', 'p1', 'p2', 20, 3, 1],
      ['t001-d2', 'p2', 'p3', 5, 1, 1],
      ['t001-d3', 'p3', 'p4', 1, 2, 1],
    ];
    expect(await labels(early, photosFirst)).toEqual(expected);
    expect(await labels(late, photosLater)).toEqual(expected);
  });

  it('drops the labels of a turn when its dart is undone and pairs the re-entered dart', async () => {
    const id = await newMatch();
    const photos = series(1, [0, 1, 2, 3]);
    await throwDarts(t.app, id, [T(20), S(5), D(1)]);
    expect(await labels(id, photos)).toHaveLength(3);

    expect((await undo(t.app, id)).statusCode).toBe(200);
    expect(await labels(id, photos)).toEqual([]);

    await throwDarts(t.app, id, [S(19)]);
    expect(await labels(id, photos)).toEqual([
      ['t001-d1', 'p1', 'p2', 20, 3, 1],
      ['t001-d2', 'p2', 'p3', 5, 1, 1],
      ['t001-d3', 'p3', 'p4', 19, 1, 1],
    ]);
  });
});
