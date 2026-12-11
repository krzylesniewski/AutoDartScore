import type { SniperTarget } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { allSniperTargets, en, pl, sniperTargetClip, sniperTargetText, spokenNumber, spokenNumberEn } from './index.js';

const S6: SniperTarget = { segment: 6, multiplier: 1 };
const D20: SniperTarget = { segment: 20, multiplier: 2 };
const T19: SniperTarget = { segment: 19, multiplier: 3 };
const OUTER_BULL: SniperTarget = { segment: 25, multiplier: 1 };
const BULL: SniperTarget = { segment: 25, multiplier: 2 };

describe('allSniperTargets', () => {
  it('lists 62 fields with 62 distinct clips', () => {
    const targets = allSniperTargets();
    expect(targets).toHaveLength(62);
    const clips = targets.map(sniperTargetClip);
    expect(new Set(clips).size).toBe(62);
    expect(clips.every((clip) => /^targets\/[a-z0-9]+\.mp3$/.test(clip))).toBe(true);
  });

  it('orders singles, doubles, trebles, then 25 and Bull', () => {
    const targets = allSniperTargets();
    expect(targets[0]).toEqual({ segment: 1, multiplier: 1 });
    expect(targets[19]).toEqual({ segment: 20, multiplier: 1 });
    expect(targets[20]).toEqual({ segment: 1, multiplier: 2 });
    expect(targets[40]).toEqual({ segment: 1, multiplier: 3 });
    expect(targets.slice(60)).toEqual([OUTER_BULL, BULL]);
  });
});

describe('sniperTargetClip', () => {
  it.each([
    [S6, 'targets/s6.mp3'],
    [D20, 'targets/d20.mp3'],
    [T19, 'targets/t19.mp3'],
    [OUTER_BULL, 'targets/25.mp3'],
    [BULL, 'targets/bull.mp3'],
  ])('gives %o the clip %s', (target, clip) => {
    expect(sniperTargetClip(target)).toBe(clip);
  });
});

describe('sniperTargetText', () => {
  it.each([
    [S6, 'Single sześć', 'Single six'],
    [D20, 'Double dwadzieścia', 'Double twenty'],
    [T19, 'Treble dziewiętnaście', 'Treble nineteen'],
    [OUTER_BULL, 'Dwadzieścia pięć', 'Twenty-five'],
    [BULL, 'Bull', 'Bull'],
  ])('reads %o as %s and %s', (target, polish, english) => {
    expect(sniperTargetText(target, pl, spokenNumber)).toBe(polish);
    expect(sniperTargetText(target, en, spokenNumberEn)).toBe(english);
  });
});
