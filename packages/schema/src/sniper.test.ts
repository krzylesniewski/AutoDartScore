import { describe, expect, it } from 'vitest';
import {
  MAX_SNIPER_PLAYERS,
  MAX_SNIPER_TARGETS,
  MIN_SNIPER_TARGETS,
  SniperFieldResult,
  SniperPlayerProgress,
  SniperSession,
  SniperStanding,
  SniperTarget,
  hitsSniperTarget,
  sniperTargetLabel,
  type Hit,
} from './index.js';

const SEGMENTS = Array.from({ length: 20 }, (_, index) => index + 1);

describe('SniperTarget', () => {
  it.each([1, 2, 3])('accepts every segment 1-20 with multiplier %i', (multiplier) => {
    for (const segment of SEGMENTS) {
      expect(SniperTarget.parse({ segment, multiplier })).toEqual({ segment, multiplier });
    }
  });

  it.each([
    ['Outer Bull', 1],
    ['Bull', 2],
  ])('accepts %s', (_name, multiplier) => {
    expect(SniperTarget.parse({ segment: 25, multiplier })).toEqual({ segment: 25, multiplier });
  });

  it.each([
    ['a treble Bull', { segment: 25, multiplier: 3 }],
    ['segment 0', { segment: 0, multiplier: 1 }],
    ['a miss', { segment: 0, multiplier: 0 }],
    ['multiplier 0', { segment: 20, multiplier: 0 }],
    ['segment 21', { segment: 21, multiplier: 1 }],
  ])('rejects %s', (_name, value) => {
    expect(SniperTarget.safeParse(value).success).toBe(false);
  });
});

describe('sniperTargetLabel', () => {
  it.each([
    [{ segment: 6, multiplier: 1 } as const, 'S6'],
    [{ segment: 20, multiplier: 2 } as const, 'D20'],
    [{ segment: 19, multiplier: 3 } as const, 'T19'],
    [{ segment: 25, multiplier: 1 } as const, '25'],
    [{ segment: 25, multiplier: 2 } as const, 'Bull'],
  ])('labels %o as %s', (target, label) => {
    expect(sniperTargetLabel(target)).toBe(label);
  });
});

describe('hitsSniperTarget', () => {
  const S20: SniperTarget = { segment: 20, multiplier: 1 };
  const D20: SniperTarget = { segment: 20, multiplier: 2 };
  const T20: SniperTarget = { segment: 20, multiplier: 3 };
  const OUTER_BULL: SniperTarget = { segment: 25, multiplier: 1 };
  const BULL: SniperTarget = { segment: 25, multiplier: 2 };
  const ALL = [S20, D20, T20, OUTER_BULL, BULL];

  it.each([
    ['S20', S20, { segment: 20, multiplier: 1 }],
    ['D20', D20, { segment: 20, multiplier: 2 }],
    ['T20', T20, { segment: 20, multiplier: 3 }],
    ['25', OUTER_BULL, { segment: 25, multiplier: 1 }],
    ['Bull', BULL, { segment: 25, multiplier: 2 }],
  ] as [string, SniperTarget, Hit][])('%s is hit only by the same segment and multiplier', (_name, target, hit) => {
    for (const other of ALL) {
      expect(hitsSniperTarget(other, hit)).toBe(other === target);
    }
  });

  it('misses with another segment', () => {
    expect(hitsSniperTarget(D20, { segment: 6, multiplier: 2 })).toBe(false);
    expect(hitsSniperTarget(BULL, { segment: 20, multiplier: 2 })).toBe(false);
  });

  it('never hits with a miss', () => {
    for (const target of ALL) {
      expect(hitsSniperTarget(target, { segment: 0, multiplier: 0 })).toBe(false);
    }
  });
});

describe('SniperStanding', () => {
  it('parses a standing', () => {
    const standing = { playerId: 'p1', place: 1, targetsHit: 6, darts: 0 };
    expect(SniperStanding.parse(standing)).toEqual(standing);
  });

  it.each([
    ['place 0', { playerId: 'p1', place: 0, targetsHit: 1, darts: 1 }],
    ['7 hit targets', { playerId: 'p1', place: 1, targetsHit: 7, darts: 7 }],
    ['negative darts', { playerId: 'p1', place: 1, targetsHit: 0, darts: -1 }],
  ])('rejects %s', (_name, value) => {
    expect(SniperStanding.safeParse(value).success).toBe(false);
  });
});

describe('limits', () => {
  it('allows 2-6 targets and up to 6 players', () => {
    expect([MIN_SNIPER_TARGETS, MAX_SNIPER_TARGETS, MAX_SNIPER_PLAYERS]).toEqual([2, 6, 6]);
  });
});

describe('SniperFieldResult', () => {
  it.each([
    ['a hit with the first dart', { hit: true, darts: 1 }],
    ['a hit after misses', { hit: true, darts: 5 }],
    ['a skip without darts', { hit: false, darts: 0 }],
    ['a skip after misses', { hit: false, darts: 3 }],
  ])('accepts %s', (_name, value) => {
    expect(SniperFieldResult.parse(value)).toEqual(value);
  });

  it.each([
    ['a hit with 0 darts', { hit: true, darts: 0 }],
    ['negative darts', { hit: false, darts: -1 }],
    ['fractional darts', { hit: true, darts: 1.5 }],
    ['a missing hit', { darts: 1 }],
  ])('rejects %s', (_name, value) => {
    expect(SniperFieldResult.safeParse(value).success).toBe(false);
  });
});

describe('SniperPlayerProgress', () => {
  it('accepts no results and up to 6 results', () => {
    expect(SniperPlayerProgress.parse({ playerId: 'p1', results: [] })).toEqual({ playerId: 'p1', results: [] });
    const full = { playerId: 'p1', results: Array.from({ length: MAX_SNIPER_TARGETS }, () => ({ hit: true, darts: 1 })) };
    expect(SniperPlayerProgress.parse(full)).toEqual(full);
  });

  it('rejects 7 results and an empty player id', () => {
    const results = Array.from({ length: MAX_SNIPER_TARGETS + 1 }, () => ({ hit: true, darts: 1 }));
    expect(SniperPlayerProgress.safeParse({ playerId: 'p1', results }).success).toBe(false);
    expect(SniperPlayerProgress.safeParse({ playerId: '', results: [] }).success).toBe(false);
  });
});

describe('SniperSession', () => {
  const targets = [
    { segment: 20, multiplier: 2 },
    { segment: 6, multiplier: 2 },
    { segment: 25, multiplier: 1 },
  ];
  const session = {
    targets,
    targetIndex: 1,
    currentDarts: 2,
    players: [
      { playerId: 'p1', results: [{ hit: true, darts: 3 }] },
      { playerId: 'p2', results: [{ hit: false, darts: 0 }] },
    ],
    ranking: [],
    movablePlayers: [false, true],
    movableTargets: [false, false, true],
  };

  it('accepts a game in progress', () => {
    expect(SniperSession.parse(session)).toEqual(session);
  });

  it('accepts a finished game with a shared place', () => {
    const results = [
      { hit: true, darts: 3 },
      { hit: true, darts: 1 },
    ];
    const finished = {
      ...session,
      targets: targets.slice(0, 2),
      currentDarts: 0,
      players: [
        { playerId: 'p1', results },
        { playerId: 'p2', results },
      ],
      ranking: [
        { playerId: 'p1', place: 1, targetsHit: 2, darts: 4 },
        { playerId: 'p2', place: 1, targetsHit: 2, darts: 4 },
      ],
      movablePlayers: [false, false],
      movableTargets: [false, false],
    };
    expect(SniperSession.parse(finished)).toEqual(finished);
  });

  it('rejects movable flags that do not match the players or targets', () => {
    expect(SniperSession.safeParse({ ...session, movablePlayers: [true] }).success).toBe(false);
    expect(SniperSession.safeParse({ ...session, movablePlayers: [true, true, true] }).success).toBe(false);
    expect(SniperSession.safeParse({ ...session, movableTargets: [false, true] }).success).toBe(false);
    expect(SniperSession.safeParse({ ...session, movableTargets: [false, false, true, true] }).success).toBe(false);
  });

  it('requires both movable lists', () => {
    expect(SniperSession.safeParse({ ...session, movablePlayers: undefined }).success).toBe(false);
    expect(SniperSession.safeParse({ ...session, movableTargets: undefined }).success).toBe(false);
  });

  it('rejects a target index past the last target', () => {
    expect(SniperSession.safeParse({ ...session, targetIndex: targets.length }).success).toBe(false);
    expect(SniperSession.safeParse({ ...session, targetIndex: MAX_SNIPER_TARGETS }).success).toBe(false);
  });

  it('rejects 1 or 7 targets', () => {
    expect(SniperSession.safeParse({ ...session, targets: targets.slice(0, 1), targetIndex: 0 }).success).toBe(false);
    const seven = Array.from({ length: MAX_SNIPER_TARGETS + 1 }, (_, index) => ({ segment: index + 1, multiplier: 1 }));
    expect(SniperSession.safeParse({ ...session, targets: seven }).success).toBe(false);
  });

  it('rejects no players and 7 players', () => {
    expect(SniperSession.safeParse({ ...session, players: [] }).success).toBe(false);
    const seven = Array.from({ length: MAX_SNIPER_PLAYERS + 1 }, (_, index) => ({ playerId: `p${index + 1}`, results: [] }));
    expect(SniperSession.safeParse({ ...session, players: seven }).success).toBe(false);
  });

  it('rejects negative current darts and a ranking of 7 players', () => {
    expect(SniperSession.safeParse({ ...session, currentDarts: -1 }).success).toBe(false);
    const ranking = Array.from({ length: MAX_SNIPER_PLAYERS + 1 }, (_, index) => ({
      playerId: `p${index + 1}`,
      place: 1,
      targetsHit: 0,
      darts: 0,
    }));
    expect(SniperSession.safeParse({ ...session, ranking }).success).toBe(false);
  });
});
