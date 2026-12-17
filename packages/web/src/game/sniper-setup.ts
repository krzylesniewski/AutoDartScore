import { BULL_SEGMENT, MAX_SNIPER_TARGETS, MIN_SNIPER_TARGETS, type SniperTarget } from '@autoscore/schema';
import { moveItem } from './move-item';
import { drawCount, drawTargets, removeTarget } from './target-list';

const SEGMENTS = Array.from({ length: 20 }, (_, index) => index + 1);

// Wszystkie pola do wyboru: S1-S20, D1-D20, T1-T20, 25 i Bull.
export const SNIPER_TARGET_POOL: readonly SniperTarget[] = [
  ...([1, 2, 3] as const).flatMap((multiplier) => SEGMENTS.map((segment) => ({ segment, multiplier }))),
  { segment: BULL_SEGMENT, multiplier: 1 },
  { segment: BULL_SEGMENT, multiplier: 2 },
];

export function sameTarget(a: SniperTarget, b: SniperTarget): boolean {
  return a.segment === b.segment && a.multiplier === b.multiplier;
}

// Pole już wybrane albo pełna lista zwraca tę samą tablicę.
export function addSniperTarget(targets: readonly SniperTarget[], target: SniperTarget): readonly SniperTarget[] {
  if (targets.length >= MAX_SNIPER_TARGETS || targets.some((listed) => sameTarget(listed, target))) {
    return targets;
  }
  return [...targets, target];
}

export function removeSniperTarget(targets: readonly SniperTarget[], index: number): readonly SniperTarget[] {
  return removeTarget(targets, index);
}

export function moveSniperTarget(targets: readonly SniperTarget[], index: number, offset: -1 | 1): readonly SniperTarget[] {
  return moveItem(targets, index, offset);
}

export function sniperDrawCount(selected: number): number {
  return drawCount(selected, MIN_SNIPER_TARGETS);
}

export function drawSniperTargets(count: number, random?: () => number): SniperTarget[] {
  return drawTargets(SNIPER_TARGET_POOL, count, random);
}
