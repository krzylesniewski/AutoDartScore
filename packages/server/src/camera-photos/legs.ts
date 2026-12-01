import { isGameFinished } from '@autoscore/engine';
import type { Hit } from '@autoscore/schema';
import type { ReplayedMatch } from '../replay.js';

export interface LegTurn {
  readonly turn: number; // od 1, przez wszystkie legi i graczy, jak w nazwach plików eksportu
  readonly darts: readonly Hit[]; // wszystkie rzutki tury w kolejności rzutów, także pudła
}

export interface WonLeg {
  readonly legIndex: number;
  readonly turns: readonly LegTurn[];
}

// Bieżący leg meczu 1v1 pochodzi ze stanu silnika. Zabawa i Solo 501 mają jeden leg 0.
export function currentLegIndex(game: ReplayedMatch['game']): number {
  return game.type === 'match' ? game.state.legIndex : 0;
}

// Leg jest wygrany, gdy gra przeszła do następnego albo się zakończyła. Leg porzuconej gry i trening Free run bez
// końca nie są wygrane. Zdarzenia tur idą w kolejności rzutów, więc numer tury rośnie przez legi.
export function wonLegs({ game, events }: Pick<ReplayedMatch, 'game' | 'events'>): WonLeg[] {
  const current = currentLegIndex(game);
  const finished = isGameFinished(game);
  const legs = new Map<number, LegTurn[]>();
  let turn = 0;
  for (const event of events) {
    if (event.type !== 'turn_completed' && event.type !== 'bust') {
      continue;
    }
    turn += 1;
    const turns = legs.get(event.legIndex) ?? [];
    turns.push({ turn, darts: event.darts.map(({ segment, multiplier }) => ({ segment, multiplier })) });
    legs.set(event.legIndex, turns);
  }
  return [...legs]
    .filter(([legIndex]) => legIndex < current || (legIndex === current && finished))
    .sort(([a], [b]) => a - b)
    .map(([legIndex, turns]) => ({ legIndex, turns }));
}
