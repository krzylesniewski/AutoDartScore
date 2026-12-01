import { isGameFinished } from '@autoscore/engine';
import type { Hit } from '@autoscore/schema';
import type { ReplayedMatch } from '../replay.js';

export interface MatchTurn {
  readonly turn: number; // od 1, przez wszystkie legi i graczy, jak w nazwach plików eksportu
  readonly darts: readonly Hit[]; // wszystkie rzutki tury w kolejności rzutów, także pudła
}

// Tury całej gry, ale tylko zakończonej: wygrany mecz 1v1, zabawa ze wszystkimi miejscami albo Solo 501 zamknięte
// do zera. null dla gry w trakcie, porzuconej, Free run i treningu checkoutów. Zdarzenia tur idą w kolejności rzutów.
export function finishedMatchTurns({ game, events }: Pick<ReplayedMatch, 'game' | 'events'>): MatchTurn[] | null {
  if (!isGameFinished(game)) {
    return null;
  }
  const turns: MatchTurn[] = [];
  for (const event of events) {
    if (event.type === 'turn_completed' || event.type === 'bust') {
      turns.push({ turn: turns.length + 1, darts: event.darts.map(({ segment, multiplier }) => ({ segment, multiplier })) });
    }
  }
  return turns;
}
