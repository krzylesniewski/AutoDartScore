import { DARTS_PER_TURN, type ThrowRecord } from '@autoscore/schema';
import type { ReplayedMatch } from '../replay.js';

export interface ThrowTurn {
  readonly turn: number; // od 1, przez wszystkie legi i graczy
  readonly throws: readonly ThrowRecord[];
  readonly closed: boolean;
}

export interface ThrowTurns {
  readonly turns: readonly ThrowTurn[];
  readonly openTurn: number; // numer tury, w której padnie następna rzutka
}

// Numer tury to wspólny licznik telefonu i serwera: telefon numeruje zdjęcia, serwer wpisane rzutki.
// Zdarzenia tur idą w kolejności rzutów, więc kolejne turn_completed i bust zabierają kolejne rzutki.
export function throwTurns({ game, events, throws }: Pick<ReplayedMatch, 'game' | 'events' | 'throws'>): ThrowTurns {
  if (game.type === 'practice' && game.practiceMode === 'checkouts') {
    return { turns: [], openTurn: 1 };
  }
  const sizes: number[] = [];
  if (game.type === 'practice' && game.practiceMode === 'free_run') {
    // Free run nie emituje zdarzeń tur, więc turą jest każde pełne podejście po 3 rzutki, jak w leg-turns.ts.
    for (let start = 0; start + DARTS_PER_TURN <= throws.length; start += DARTS_PER_TURN) {
      sizes.push(DARTS_PER_TURN);
    }
  } else {
    for (const event of events) {
      if (event.type === 'turn_completed' || event.type === 'bust') {
        sizes.push(event.darts.length);
      }
    }
  }

  const turns: ThrowTurn[] = [];
  let start = 0;
  for (const size of sizes) {
    turns.push({ turn: turns.length + 1, throws: throws.slice(start, start + size), closed: true });
    start += size;
  }
  const openTurn = turns.length + 1;
  if (start < throws.length) {
    turns.push({ turn: openTurn, throws: throws.slice(start), closed: false });
  }
  return { turns, openTurn };
}
