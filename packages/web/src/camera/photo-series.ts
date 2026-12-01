import type { CameraActiveMatch } from '@autoscore/schema';

// Seria to pusta tarcza i lotki do następnego wyjęcia. Telefon numeruje serie od 1 przez całą grę, bez podziału na
// legi, więc wynik kończący leg wpisany z opóźnieniem nie przesuwa żadnej serii. Serwer łączy serie z turami dopiero
// po zakończeniu gry.
export interface SeriesTarget {
  readonly matchId: string;
  readonly series: number;
}

// open: 'waiting' od wyjęcia lotek do pierwszej lotki, potem numer serii. null przed pierwszym wyjęciem w tej grze.
// last to numer ostatniej ponumerowanej serii, 0 przed pierwszą.
export interface PhotoSeriesState {
  readonly matchId: string | null;
  readonly last: number;
  readonly open: SeriesTarget | 'waiting' | null;
}

export const NO_SERIES: PhotoSeriesState = { matchId: null, last: 0, open: null };

export function withMatch(state: PhotoSeriesState, match: CameraActiveMatch['match']): PhotoSeriesState {
  if (match === null) {
    return NO_SERIES;
  }
  return match.id === state.matchId ? state : { matchId: match.id, last: 0, open: null };
}

export function withRemoval(state: PhotoSeriesState): PhotoSeriesState {
  return state.matchId === null ? state : { ...state, open: 'waiting' };
}

// Seria dostaje numer przy pierwszej lotce, więc seria bez lotek nie zajmuje numeru.
export function withDart(state: PhotoSeriesState): { state: PhotoSeriesState; target: SeriesTarget | null } {
  const { matchId, open } = state;
  if (matchId === null || open === null) {
    return { state, target: null };
  }
  if (open !== 'waiting') {
    return { state, target: open };
  }
  const target: SeriesTarget = { matchId, series: state.last + 1 };
  return { state: { ...state, last: target.series, open: target }, target };
}
