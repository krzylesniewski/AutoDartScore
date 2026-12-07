import type { DomainEvent, FinishingDouble, Segment } from '@autoscore/schema';

// Czysta logika double zamykających legi, bez I/O.

export interface FinishingDart {
  readonly playerId: string;
  readonly segment: Segment;
}

// Rzutka zamykająca to ostatnia rzutka zamkniętej tury, która zeszła do zera. Double-out sprawia, że to double albo Bull.
// Cofnięcie zamknięcia usuwa turę z odtworzenia, więc nie zostaje tu po nim ślad.
export function finishingDarts(events: readonly DomainEvent[]): FinishingDart[] {
  return events.flatMap((event) => {
    if (event.type !== 'turn_completed' || event.remaining !== 0) {
      return [];
    }
    const last = event.darts.at(-1);
    return last === undefined ? [] : [{ playerId: event.playerId, segment: last.segment }];
  });
}

// Wszystkie użyte double od najczęstszego. Przy remisie wyższy segment, więc Bull (25) przed D20.
export function countFinishingDoubles(darts: readonly FinishingDart[]): FinishingDouble[] {
  const counts = new Map<Segment, number>();
  for (const { segment } of darts) {
    counts.set(segment, (counts.get(segment) ?? 0) + 1);
  }
  return [...counts].map(([segment, count]) => ({ segment, count })).sort((a, b) => b.count - a.count || b.segment - a.segment);
}
