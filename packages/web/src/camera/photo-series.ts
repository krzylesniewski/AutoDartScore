import type { CameraActiveMatch } from '@autoscore/schema';

// Seria to pusta tarcza i lotki do następnego wyjęcia. Telefon numeruje serie od 1 w każdym legu, a serwer łączy je
// z turami lega dopiero po jego wygraniu.
export interface SeriesTarget {
  readonly matchId: string;
  readonly legIndex: number;
  readonly series: number;
}

// open: 'waiting' od wyjęcia lotek do pierwszej lotki, potem numer serii. null przed pierwszym wyjęciem w tej grze.
export interface PhotoSeriesState {
  readonly matchId: string | null;
  readonly legIndex: number | null; // leg z ostatniej odpowiedzi serwera
  readonly last: SeriesTarget | null; // ostatnia ponumerowana seria w tej grze
  readonly open: SeriesTarget | 'waiting' | null;
}

export const NO_SERIES: PhotoSeriesState = { matchId: null, legIndex: null, last: null, open: null };

export function withMatch(state: PhotoSeriesState, match: CameraActiveMatch['match']): PhotoSeriesState {
  if (match === null) {
    return NO_SERIES;
  }
  if (match.id !== state.matchId) {
    return { matchId: match.id, legIndex: match.legIndex, last: null, open: null };
  }
  return { ...state, legIndex: match.legIndex };
}

export function withRemoval(state: PhotoSeriesState): PhotoSeriesState {
  return state.matchId === null ? state : { ...state, open: 'waiting' };
}

// Seria dostaje leg i numer przy pierwszej lotce, a nie przy wyjęciu, bo wynik kończący leg może trafić na serwer
// dopiero po wyjęciu jego lotek. legIndex to leg z odpowiedzi pobranej przy tej lotce, null bez niej. Numeracja
// zaczyna się od 1, gdy leg różni się od legu poprzedniej serii.
export function withDart(state: PhotoSeriesState, legIndex: number | null): { state: PhotoSeriesState; target: SeriesTarget | null } {
  const { matchId, open, last } = state;
  const leg = legIndex ?? state.legIndex;
  if (matchId === null || open === null || leg === null) {
    return { state, target: null };
  }
  if (open !== 'waiting') {
    return { state, target: open };
  }
  const target: SeriesTarget = { matchId, legIndex: leg, series: last !== null && last.legIndex === leg ? last.series + 1 : 1 };
  return { state: { ...state, legIndex: leg, last: target, open: target }, target };
}
