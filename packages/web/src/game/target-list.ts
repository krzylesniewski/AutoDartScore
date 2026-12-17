// Wspólna logika list celów Snajpera i Finishera.

// Indeks spoza listy zwraca tę samą tablicę, tak jak moveItem.
export function removeTarget<T>(targets: readonly T[], index: number): readonly T[] {
  if (!Number.isInteger(index) || index < 0 || index >= targets.length) {
    return targets;
  }
  return targets.filter((_, position) => position !== index);
}

// Losowanie z pustej listy daje 4 cele, inaczej zachowuje liczbę wybranych, ale nie mniej niż minimum gry.
export function drawCount(selected: number, min: number): number {
  return selected === 0 ? 4 : Math.max(min, selected);
}

// Częściowy Fisher-Yates na kopii puli: count różnych celów w losowej kolejności.
export function drawTargets<T>(pool: readonly T[], count: number, random: () => number = Math.random): T[] {
  const shuffled = [...pool];
  const drawn = Math.min(count, shuffled.length);
  for (let index = 0; index < drawn; index += 1) {
    const remaining = shuffled.length - index;
    // random() bliskie 1 po zaokrągleniu mogłoby wyjść poza zakres.
    const pick = index + Math.min(remaining - 1, Math.floor(random() * remaining));
    const current = shuffled[index] as T;
    shuffled[index] = shuffled[pick] as T;
    shuffled[pick] = current;
  }
  return shuffled.slice(0, drawn);
}
