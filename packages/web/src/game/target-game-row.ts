export const LARGE_MAX = 9;
export const CIRCLES_PER_ROW = 12;
export const MAX_ROWS = 2;

// Małe kółka w jednej grupie: trójki rzutek w Snajperze albo pojedyncze podejścia w Finisherze.
export type TryGroupSize = 1 | 3;

export interface TryRow {
  readonly size: 'large' | 'small';
  readonly hidden: number; // wcześniejsze nieudane próby, których rząd już nie pokazuje
  readonly groups: readonly (readonly number[])[]; // numery prób od 1, ostatnia to następna próba
}

// Kółka nieudanych prób i następnej próby. Długą serię dzielą grupy liczone od pierwszej próby, a rząd trzyma tylko ostatnie z nich.
export function tryRow(failed: number, groupSize: TryGroupSize): TryRow {
  const circles = failed + 1;
  const tries = Array.from({ length: circles }, (_, index) => index + 1);
  if (circles <= LARGE_MAX) {
    return { size: 'large', hidden: 0, groups: [tries] };
  }
  const groups: number[][] = [];
  for (let start = 0; start < circles; start += groupSize) {
    groups.push(tries.slice(start, start + groupSize));
  }
  const visible = groups.slice(-(CIRCLES_PER_ROW / groupSize) * MAX_ROWS);
  const hidden = (groups.length - visible.length) * groupSize;
  return { size: 'small', hidden, groups: visible };
}
