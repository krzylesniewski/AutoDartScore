import type { SniperTarget } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { formatSniperTargets, parseSniperTargetLabels, parseSniperTargets } from './sniper-targets.js';

const ALL_TARGETS: SniperTarget[] = [
  ...[1, 2, 3].flatMap((multiplier) => Array.from({ length: 20 }, (_, index) => ({ segment: index + 1, multiplier }) as SniperTarget)),
  { segment: 25, multiplier: 1 },
  { segment: 25, multiplier: 2 },
];

describe('formatSniperTargets', () => {
  it('joins the labels with commas', () => {
    const targets: SniperTarget[] = [
      { segment: 20, multiplier: 2 },
      { segment: 6, multiplier: 2 },
      { segment: 25, multiplier: 1 },
      { segment: 25, multiplier: 2 },
    ];
    expect(formatSniperTargets(targets)).toBe('D20,D6,25,Bull');
  });
});

describe('parseSniperTargetLabels', () => {
  it('reads back the same targets as parseSniperTargets', () => {
    const text = formatSniperTargets(ALL_TARGETS);
    expect(parseSniperTargetLabels(text)).toEqual(parseSniperTargets(text, 'm1'));
  });

  it.each(['', 'S1,,D20', 'S1,D07', 'D20,T25', 'Bull,'])('gives null for %j', (text) => {
    expect(parseSniperTargetLabels(text)).toBeNull();
  });
});

describe('parseSniperTargets', () => {
  it('reads back all 62 targets', () => {
    expect(ALL_TARGETS).toHaveLength(62);
    const text = formatSniperTargets(ALL_TARGETS);
    expect(parseSniperTargets(text, 'm1')).toEqual(ALL_TARGETS);
    for (const target of ALL_TARGETS) {
      expect(parseSniperTargets(formatSniperTargets([target]), 'm1')).toEqual([target]);
    }
  });

  it.each(['D07', 'S0', 'S21', 'T25', 'D25', 'S25', 'bull', 'X5', '20', ' D20', 'D20 '])('rejects the token %j', (label) => {
    expect(() => parseSniperTargets(`S1,${label}`, 'm1')).toThrow(`Corrupt match m1: invalid sniper target ${JSON.stringify(label)}`);
  });

  it('rejects an empty token', () => {
    expect(() => parseSniperTargets('S1,,D20', 'm1')).toThrow('Corrupt match m1');
    expect(() => parseSniperTargets('S1,D20,', 'm1')).toThrow('Corrupt match m1');
  });

  it('rejects an empty string', () => {
    expect(() => parseSniperTargets('', 'm1')).toThrow('Corrupt match m1: invalid sniper target ""');
  });

  it('leaves the count and duplicates to the engine', () => {
    expect(parseSniperTargets('D20,D20', 'm1')).toEqual([
      { segment: 20, multiplier: 2 },
      { segment: 20, multiplier: 2 },
    ]);
    expect(parseSniperTargets('Bull', 'm1')).toEqual([{ segment: 25, multiplier: 2 }]);
  });
});
