import { isGameFinished } from '@autoscore/engine';
import { PHONE_HIT_SOURCE_PREFIX, type Hit } from '@autoscore/schema';
import type { ReplayedMatch } from '../replay.js';

// Wpis ręczny to każde źródło spoza telefonu: klawiatura, symulator, reszta Missów.
export const MANUAL_SOURCE = 'manual';

export interface TurnDart {
  readonly hit: Hit; // wartość, która się liczy, czyli po weryfikacji
  readonly source: string; // phone-<id kamery> albo manual
  readonly verified: boolean; // wpis ręczny albo odczyt kamery potwierdzony lub poprawiony przez gracza
}

export interface MatchTurn {
  readonly turn: number; // od 1, przez wszystkie legi i graczy, jak w nazwach plików eksportu
  readonly darts: readonly TurnDart[]; // wszystkie rzutki tury w kolejności rzutów, także pudła
}

// Tury całej gry, ale tylko zakończonej: wygrany mecz 1v1, zabawa ze wszystkimi miejscami albo Solo 501 zamknięte
// do zera. null dla gry w trakcie, porzuconej, Free run i treningu checkoutów. Zdarzenia tur idą w kolejności rzutów.
// Rzutki zdarzeń łączymy z liczonymi rzutkami po pozycji. Gdy ich liczba się nie zgadza, też null, bo zła etykieta
// psuje zestaw testowy bardziej niż jej brak.
export function finishedMatchTurns({
  game,
  events,
  throws,
  reviewed,
}: Pick<ReplayedMatch, 'game' | 'events' | 'throws' | 'reviewed'>): MatchTurn[] | null {
  if (!isGameFinished(game)) {
    return null;
  }
  const turnEvents = events.flatMap((event) => (event.type === 'turn_completed' || event.type === 'bust' ? [event] : []));
  if (turnEvents.reduce((sum, event) => sum + event.darts.length, 0) !== throws.length) {
    return null;
  }
  const verifiedByPlayer = new Set(reviewed.flatMap((entry) => (entry.review?.resolved?.by === 'player' ? [entry.id] : [])));
  const turns: MatchTurn[] = [];
  let position = 0;
  for (const event of turnEvents) {
    const darts = event.darts.map(({ segment, multiplier }): TurnDart => {
      const stored = throws[position];
      position += 1;
      const phone = stored !== undefined && stored.source.startsWith(PHONE_HIT_SOURCE_PREFIX);
      return {
        hit: { segment, multiplier },
        source: phone ? stored.source : MANUAL_SOURCE,
        verified: !phone || verifiedByPlayer.has(stored.id),
      };
    });
    turns.push({ turn: turns.length + 1, darts });
  }
  return turns;
}
