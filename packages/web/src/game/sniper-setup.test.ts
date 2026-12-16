import { SniperTarget, sniperTargetLabel } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import {
  SNIPER_TARGET_POOL,
  addSniperTarget,
  drawSniperTargets,
  moveSniperTarget,
  removeSniperTarget,
  sameTarget,
  sniperDrawCount,
} from './sniper-setup';

function labels(targets: readonly SniperTarget[]): string[] {
  return targets.map(sniperTargetLabel);
}

function distinct(targets: readonly SniperTarget[]): boolean {
  return new Set(labels(targets)).size === targets.length;
}

describe('sniper target pool', () => {
  it('has 62 distinct valid fields from S1 to Bull', () => {
    expect(SNIPER_TARGET_POOL).toHaveLength(62);
    expect(SNIPER_TARGET_POOL.every((target) => SniperTarget.safeParse(target).success)).toBe(true);
    expect(distinct(SNIPER_TARGET_POOL)).toBe(true);
    expect(labels(SNIPER_TARGET_POOL.slice(0, 2))).toEqual(['S1', 'S2']);
    expect(labels(SNIPER_TARGET_POOL.slice(19, 21))).toEqual(['S20', 'D1']);
    expect(labels(SNIPER_TARGET_POOL.slice(-4))).toEqual(['T19', 'T20', '25', 'Bull']);
  });
});

describe('sameTarget', () => {
  it('compares the segment and the multiplier', () => {
    expect(sameTarget({ segment: 20, multiplier: 2 }, { segment: 20, multiplier: 2 })).toBe(true);
    expect(sameTarget({ segment: 20, multiplier: 2 }, { segment: 20, multiplier: 3 })).toBe(false);
    expect(sameTarget({ segment: 25, multiplier: 1 }, { segment: 5, multiplier: 1 })).toBe(false);
  });
});

describe('addSniperTarget', () => {
  it('appends S, D and T fields, 25 and Bull in pick order', () => {
    let targets: readonly SniperTarget[] = [];
    for (const target of [
      { segment: 7, multiplier: 1 },
      { segment: 20, multiplier: 2 },
      { segment: 19, multiplier: 3 },
      { segment: 25, multiplier: 1 },
      { segment: 25, multiplier: 2 },
    ] as const) {
      targets = addSniperTarget(targets, target);
    }
    expect(labels(targets)).toEqual(['S7', 'D20', 'T19', '25', 'Bull']);
  });

  it('returns the same list for a duplicate', () => {
    const targets: readonly SniperTarget[] = [{ segment: 20, multiplier: 2 }];
    expect(addSniperTarget(targets, { segment: 20, multiplier: 2 })).toBe(targets);
  });

  it('refuses a 7th field', () => {
    const six = SNIPER_TARGET_POOL.slice(0, 6);
    expect(addSniperTarget(six, { segment: 25, multiplier: 2 })).toBe(six);
  });
});

describe('removeSniperTarget', () => {
  const four: readonly SniperTarget[] = [
    { segment: 20, multiplier: 2 },
    { segment: 6, multiplier: 1 },
    { segment: 19, multiplier: 3 },
    { segment: 25, multiplier: 2 },
  ];

  it('moves the later fields up and keeps their order', () => {
    expect(labels(removeSniperTarget(four, 1))).toEqual(['D20', 'T19', 'Bull']);
    expect(labels(removeSniperTarget(four, 2))).toEqual(['D20', 'S6', 'Bull']);
    expect(labels(four)).toEqual(['D20', 'S6', 'T19', 'Bull']);
  });

  it('returns the same list for an index out of range', () => {
    expect(removeSniperTarget(four, -1)).toBe(four);
    expect(removeSniperTarget(four, 4)).toBe(four);
  });
});

describe('moveSniperTarget', () => {
  const four: readonly SniperTarget[] = [
    { segment: 20, multiplier: 2 },
    { segment: 6, multiplier: 1 },
    { segment: 19, multiplier: 3 },
    { segment: 25, multiplier: 2 },
  ];

  it('swaps a field with its neighbour', () => {
    expect(labels(moveSniperTarget(four, 1, -1))).toEqual(['S6', 'D20', 'T19', 'Bull']);
    expect(labels(moveSniperTarget(four, 2, 1))).toEqual(['D20', 'S6', 'Bull', 'T19']);
    expect(labels(four)).toEqual(['D20', 'S6', 'T19', 'Bull']);
  });

  it('returns the same list at the edges and for an index out of range', () => {
    expect(moveSniperTarget(four, 0, -1)).toBe(four);
    expect(moveSniperTarget(four, 3, 1)).toBe(four);
    expect(moveSniperTarget(four, 4, -1)).toBe(four);
    expect(moveSniperTarget(four, -1, 1)).toBe(four);
  });
});

describe('sniperDrawCount', () => {
  it('draws 4 for an empty list and at least 2 otherwise', () => {
    expect(sniperDrawCount(0)).toBe(4);
    expect(sniperDrawCount(1)).toBe(2);
    expect(sniperDrawCount(2)).toBe(2);
    expect(sniperDrawCount(6)).toBe(6);
  });
});

describe('drawSniperTargets', () => {
  it('takes the pool in order when random always returns 0', () => {
    expect(labels(drawSniperTargets(4, () => 0))).toEqual(['S1', 'S2', 'S3', 'S4']);
  });

  // Ostatnie pole puli trafia na początek, a pole z początku na jego miejsce, więc wraca w następnym kroku.
  it.each([0.9999999, 1])('keeps random() = %s in range', (value) => {
    const drawn = drawSniperTargets(3, () => value);
    expect(labels(drawn)).toEqual(['Bull', 'S1', 'S2']);
    expect(drawn.every((target) => SniperTarget.safeParse(target).success)).toBe(true);
  });

  it('leaves the pool unchanged', () => {
    drawSniperTargets(6, () => 0.5);
    expect(labels(SNIPER_TARGET_POOL.slice(0, 3))).toEqual(['S1', 'S2', 'S3']);
  });

  it('gives distinct valid fields in 200 runs for every count', () => {
    for (let run = 0; run < 200; run += 1) {
      for (let count = 2; count <= 6; count += 1) {
        const drawn = drawSniperTargets(count);
        expect(drawn).toHaveLength(count);
        expect(distinct(drawn)).toBe(true);
        expect(drawn.every((target) => SniperTarget.safeParse(target).success)).toBe(true);
      }
    }
  });
});
