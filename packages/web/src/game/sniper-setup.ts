import { BULL_SEGMENT, MAX_SNIPER_TARGETS, MIN_SNIPER_TARGETS, type SniperTarget } from '@autoscore/schema';
import { moveItem } from './move-item';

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
  if (!Number.isInteger(index) || index < 0 || index >= targets.length) {
    return targets;
  }
  return targets.filter((_, position) => position !== index);
}

export function moveSniperTarget(targets: readonly SniperTarget[], index: number, offset: -1 | 1): readonly SniperTarget[] {
  return moveItem(targets, index, offset);
}

// Losowanie z pustej listy daje 4 pola, inaczej zachowuje liczbę wybranych, ale nie mniej niż minimum gry.
export function sniperDrawCount(selected: number): number {
  return selected === 0 ? 4 : Math.max(MIN_SNIPER_TARGETS, selected);
}

// Częściowy Fisher-Yates na kopii puli: count różnych pól w losowej kolejności.
export function drawSniperTargets(count: number, random: () => number = Math.random): SniperTarget[] {
  const pool = [...SNIPER_TARGET_POOL];
  const drawn = Math.min(count, pool.length);
  for (let index = 0; index < drawn; index += 1) {
    const remaining = pool.length - index;
    // random() bliskie 1 po zaokrągleniu mogłoby wyjść poza zakres.
    const pick = index + Math.min(remaining - 1, Math.floor(random() * remaining));
    const current = pool[index] as SniperTarget;
    pool[index] = pool[pick] as SniperTarget;
    pool[pick] = current;
  }
  return pool.slice(0, drawn);
}
