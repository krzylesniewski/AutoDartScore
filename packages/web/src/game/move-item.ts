// Ruch poza listę zwraca tę samą tablicę, tak jak removeSniperTarget.
export function moveItem<T>(list: readonly T[], index: number, offset: -1 | 1): readonly T[] {
  const target = index + offset;
  if (!Number.isInteger(index) || index < 0 || index >= list.length || target < 0 || target >= list.length) {
    return list;
  }
  const moved = [...list];
  moved[index] = list[target] as T;
  moved[target] = list[index] as T;
  return moved;
}
