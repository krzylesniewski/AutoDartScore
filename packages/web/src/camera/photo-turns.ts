import type { CameraActiveMatch } from '@autoscore/schema';

// dart null: telefon czeka na pierwszą pustą tarczę w tej grze i jeszcze nie numeruje zdjęć.
// serverTurn to otwarta tura z ostatniego odpytania serwera.
export interface PhotoTurnState {
  readonly matchId: string | null;
  readonly turn: number;
  readonly dart: number | null;
  readonly serverTurn: number;
}

export type PhotoTurnEvent = { readonly kind: 'cleared' } | { readonly kind: 'dart'; readonly dart: number };

export interface PhotoTarget {
  readonly matchId: string;
  readonly turn: number;
  readonly dart: number;
}

export const NO_PHOTO_TURN: PhotoTurnState = { matchId: null, turn: 0, dart: null, serverTurn: 0 };

export function withActiveMatch(state: PhotoTurnState, active: CameraActiveMatch['match']): PhotoTurnState {
  if (active === null) {
    return NO_PHOTO_TURN;
  }
  if (active.id !== state.matchId) {
    return { matchId: active.id, turn: active.turn, dart: null, serverTurn: active.turn };
  }
  return { ...state, serverTurn: active.turn };
}

// Zwraca nowy stan i numer zdjęcia do wysłania (albo null, gdy zdjęcia nie wysyłamy).
export function photoTurnStep(state: PhotoTurnState, event: PhotoTurnEvent): { state: PhotoTurnState; target: PhotoTarget | null } {
  const { matchId } = state;
  if (matchId === null) {
    return { state, target: null };
  }
  if (event.kind === 'cleared') {
    // Dolna granica nadrabia przeoczone wyjęcie lotek. Górna ogranicza przesunięcie po fałszywym wyjęciu do jednej tury.
    // Gdy wynik trafia na serwer przed wyjęciem lotek, telefon zostaje po fałszywym wyjęciu o turę do przodu do końca gry,
    // bo sama otwarta tura z serwera nie odróżnia tego od zwykłego wyjęcia.
    const turn = state.dart === null ? state.serverTurn : Math.min(Math.max(state.turn + 1, state.serverTurn), state.serverTurn + 1);
    return { state: { ...state, turn, dart: 0 }, target: { matchId, turn, dart: 0 } };
  }
  if (state.dart === null) {
    return { state, target: null };
  }
  return { state: { ...state, dart: event.dart }, target: { matchId, turn: state.turn, dart: event.dart } };
}
