import { describe, expect, it } from 'vitest';
import {
  FinisherPlayerProgress,
  FinisherResult,
  FinisherSession,
  FinisherStanding,
  FinisherTarget,
  MAX_CHECKOUT_SCORE,
  MAX_FINISHER_PLAYERS,
  MAX_FINISHER_TARGETS,
  MIN_CHECKOUT_SCORE,
  MIN_FINISHER_TARGETS,
  isThreeDartCheckout,
} from './index.js';

const IMPOSSIBLE = [159, 162, 163, 165, 166, 168, 169];

// Wyniki, które zamyka podejście do 3 rzutek: najwyżej dwie dowolne rzutki, a na końcu double albo Bull.
function closableScores(): number[] {
  const segments = Array.from({ length: 20 }, (_, index) => index + 1);
  const finishes = [...segments.map((segment) => segment * 2), 50];
  const darts = [0, ...segments.flatMap((segment) => [segment, segment * 2, segment * 3]), 25, 50];
  const scores = new Set(darts.flatMap((first) => darts.flatMap((second) => finishes.map((finish) => first + second + finish))));
  return [...scores].sort((a, b) => a - b);
}

describe('limits', () => {
  it('allows 2-6 targets from 2 to 170 and up to 6 players', () => {
    expect([MIN_FINISHER_TARGETS, MAX_FINISHER_TARGETS, MAX_FINISHER_PLAYERS]).toEqual([2, 6, 6]);
    expect([MIN_CHECKOUT_SCORE, MAX_CHECKOUT_SCORE]).toEqual([2, 170]);
  });
});

describe('isThreeDartCheckout', () => {
  it('accepts exactly the scores that three darts can close with double-out', () => {
    const accepted = Array.from({ length: 201 }, (_, score) => score).filter(isThreeDartCheckout);
    expect(accepted).toEqual(closableScores());
  });

  it.each([-2, 2.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects %d', (score) => {
    expect(isThreeDartCheckout(score)).toBe(false);
  });
});

describe('FinisherTarget', () => {
  it.each([2, 170])('accepts %i', (score) => {
    expect(FinisherTarget.parse(score)).toBe(score);
  });

  it.each([1, 171, 2.5, ...IMPOSSIBLE, '40'])('rejects %j', (value) => {
    expect(FinisherTarget.safeParse(value).success).toBe(false);
  });
});

describe('FinisherStanding', () => {
  it('parses a standing', () => {
    const standing = { playerId: 'p1', place: 6, targetsClosed: 6, attempts: 0 };
    expect(FinisherStanding.parse(standing)).toEqual(standing);
  });

  it.each([
    ['place 0', { playerId: 'p1', place: 0, targetsClosed: 1, attempts: 1 }],
    ['place 7', { playerId: 'p1', place: 7, targetsClosed: 1, attempts: 1 }],
    ['7 closed targets', { playerId: 'p1', place: 1, targetsClosed: 7, attempts: 7 }],
    ['negative attempts', { playerId: 'p1', place: 1, targetsClosed: 0, attempts: -1 }],
  ])('rejects %s', (_name, value) => {
    expect(FinisherStanding.safeParse(value).success).toBe(false);
  });
});

describe('FinisherResult', () => {
  it.each([
    ['a close in the first attempt', { closed: true, attempts: 1 }],
    ['a close after failed attempts', { closed: true, attempts: 5 }],
    ['a skip without attempts', { closed: false, attempts: 0 }],
    ['a skip after failed attempts', { closed: false, attempts: 3 }],
  ])('accepts %s', (_name, value) => {
    expect(FinisherResult.parse(value)).toEqual(value);
  });

  it.each([
    ['a close with 0 attempts', { closed: true, attempts: 0 }],
    ['negative attempts', { closed: false, attempts: -1 }],
    ['fractional attempts', { closed: true, attempts: 1.5 }],
    ['a missing closed', { attempts: 1 }],
  ])('rejects %s', (_name, value) => {
    expect(FinisherResult.safeParse(value).success).toBe(false);
  });
});

describe('FinisherPlayerProgress', () => {
  it('accepts no results and up to 6 results', () => {
    expect(FinisherPlayerProgress.parse({ playerId: 'p1', results: [] })).toEqual({ playerId: 'p1', results: [] });
    const full = { playerId: 'p1', results: Array.from({ length: MAX_FINISHER_TARGETS }, () => ({ closed: true, attempts: 1 })) };
    expect(FinisherPlayerProgress.parse(full)).toEqual(full);
  });

  it('rejects 7 results and an empty player id', () => {
    const results = Array.from({ length: MAX_FINISHER_TARGETS + 1 }, () => ({ closed: true, attempts: 1 }));
    expect(FinisherPlayerProgress.safeParse({ playerId: 'p1', results }).success).toBe(false);
    expect(FinisherPlayerProgress.safeParse({ playerId: '', results: [] }).success).toBe(false);
  });
});

describe('FinisherSession', () => {
  const targets = [40, 121, 170];
  const session = {
    targets,
    targetIndex: 1,
    currentAttempts: 2,
    players: [
      { playerId: 'p1', results: [{ closed: true, attempts: 3 }] },
      { playerId: 'p2', results: [{ closed: false, attempts: 0 }] },
    ],
    ranking: [],
    movablePlayers: [false, true],
    movableTargets: [false, false, true],
  };

  it('accepts a game in progress', () => {
    expect(FinisherSession.parse(session)).toEqual(session);
  });

  it('accepts a finished game with a shared place', () => {
    const results = [
      { closed: true, attempts: 3 },
      { closed: true, attempts: 1 },
    ];
    const finished = {
      ...session,
      targets: targets.slice(0, 2),
      currentAttempts: 0,
      players: [
        { playerId: 'p1', results },
        { playerId: 'p2', results },
      ],
      ranking: [
        { playerId: 'p1', place: 1, targetsClosed: 2, attempts: 4 },
        { playerId: 'p2', place: 1, targetsClosed: 2, attempts: 4 },
      ],
      movablePlayers: [false, false],
      movableTargets: [false, false],
    };
    expect(FinisherSession.parse(finished)).toEqual(finished);
  });

  it('accepts 6 players', () => {
    const players = Array.from({ length: MAX_FINISHER_PLAYERS }, (_, index) => ({ playerId: `p${index + 1}`, results: [] }));
    const six = { ...session, players, movablePlayers: players.map(() => true) };
    expect(FinisherSession.parse(six)).toEqual(six);
  });

  it('rejects movable flags that do not match the players or targets', () => {
    expect(FinisherSession.safeParse({ ...session, movablePlayers: [true] }).success).toBe(false);
    expect(FinisherSession.safeParse({ ...session, movablePlayers: [true, true, true] }).success).toBe(false);
    expect(FinisherSession.safeParse({ ...session, movableTargets: [false, true] }).success).toBe(false);
    expect(FinisherSession.safeParse({ ...session, movableTargets: [false, false, true, true] }).success).toBe(false);
  });

  it('requires both movable lists', () => {
    expect(FinisherSession.safeParse({ ...session, movablePlayers: undefined }).success).toBe(false);
    expect(FinisherSession.safeParse({ ...session, movableTargets: undefined }).success).toBe(false);
  });

  it('rejects a target index past the last target', () => {
    expect(FinisherSession.safeParse({ ...session, targetIndex: targets.length }).success).toBe(false);
    expect(FinisherSession.safeParse({ ...session, targetIndex: MAX_FINISHER_TARGETS }).success).toBe(false);
  });

  it('rejects 1 or 7 targets and an impossible target', () => {
    expect(FinisherSession.safeParse({ ...session, targets: [40], targetIndex: 0, movableTargets: [true] }).success).toBe(false);
    const seven = Array.from({ length: MAX_FINISHER_TARGETS + 1 }, (_, index) => index + 2);
    expect(FinisherSession.safeParse({ ...session, targets: seven, movableTargets: seven.map(() => true) }).success).toBe(false);
    expect(FinisherSession.safeParse({ ...session, targets: [40, 121, 169] }).success).toBe(false);
  });

  it('rejects no players and 7 players', () => {
    expect(FinisherSession.safeParse({ ...session, players: [], movablePlayers: [] }).success).toBe(false);
    const seven = Array.from({ length: MAX_FINISHER_PLAYERS + 1 }, (_, index) => ({ playerId: `p${index + 1}`, results: [] }));
    expect(FinisherSession.safeParse({ ...session, players: seven, movablePlayers: seven.map(() => true) }).success).toBe(false);
  });

  it('rejects negative current attempts and a ranking of 7 players', () => {
    expect(FinisherSession.safeParse({ ...session, currentAttempts: -1 }).success).toBe(false);
    const ranking = Array.from({ length: MAX_FINISHER_PLAYERS + 1 }, (_, index) => ({
      playerId: `p${index + 1}`,
      place: 1,
      targetsClosed: 0,
      attempts: 0,
    }));
    expect(FinisherSession.safeParse({ ...session, ranking }).success).toBe(false);
  });
});
