import { describe, expect, it } from 'vitest';
import { MAX_SNIPER_PLAYERS, MAX_SNIPER_TARGETS, MIN_SNIPER_TARGETS, SniperStanding, SniperTarget, sniperTargetLabel } from './index.js';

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
  it('allows 2-6 targets and up to 4 players', () => {
    expect([MIN_SNIPER_TARGETS, MAX_SNIPER_TARGETS, MAX_SNIPER_PLAYERS]).toEqual([2, 6, 4]);
  });
});
