export const LARGE_MAX = 9;
export const GROUP = 3;
export const GROUPS_PER_ROW = 4;
export const MAX_ROWS = 2;

export interface SniperDartRow {
  readonly size: 'large' | 'small';
  readonly hidden: number; // wcześniejsze pudła, których rząd już nie pokazuje
  readonly groups: readonly (readonly number[])[]; // numery rzutek od 1, ostatnia to następna rzutka
}

// Kółka pudeł i następnej rzutki. Długą serię dzielą trójki liczone od pierwszej rzutki, a rząd trzyma tylko ostatnie z nich.
export function sniperDartRow(misses: number): SniperDartRow {
  const circles = misses + 1;
  const darts = Array.from({ length: circles }, (_, index) => index + 1);
  if (circles <= LARGE_MAX) {
    return { size: 'large', hidden: 0, groups: [darts] };
  }
  const groups: number[][] = [];
  for (let start = 0; start < circles; start += GROUP) {
    groups.push(darts.slice(start, start + GROUP));
  }
  const visible = groups.slice(-GROUPS_PER_ROW * MAX_ROWS);
  const hidden = (groups.length - visible.length) * GROUP;
  return { size: 'small', hidden, groups: visible };
}
