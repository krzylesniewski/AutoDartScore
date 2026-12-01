import type { CameraActiveMatch } from '@autoscore/schema';

// Otwarta tura z odpowiedzi serwera odebranej o czasie at. Czas jest z tego samego zegara co klatki analizy.
export interface PolledTurn {
  readonly turn: number;
  readonly at: number;
}

// Seria to pusta tarcza i lotki do następnego wyjęcia. firstTurn i lastTurn to otwarta tura na serwerze tuż przed
// pierwszą i ostatnią lotką serii, null bez świeżej odpowiedzi serwera.
export interface PhotoSeries {
  readonly id: number;
  readonly darts: number;
  readonly firstTurn: number | null;
  readonly lastTurn: number | null;
}

export interface PhotoTurnState {
  readonly matchId: string | null;
  readonly polls: readonly PolledTurn[];
  readonly seen: number | null; // najwyższa otwarta tura sprzed lotki wcześniejszej serii w tej grze, od wejścia w tryb pracy
  readonly photographed: number | null; // najwyższa tura ze zdjęciem lotki według serwera
  readonly series: PhotoSeries | null;
  readonly nextSeriesId: number;
}

export interface ClosedSeries {
  readonly id: number;
  readonly matchId: string;
  readonly darts: number;
  readonly turn: number | null; // null: seria bez pewnego numeru tury
}

// Odpowiedź starsza niż to przed wbiciem lotki nie mówi, czy wynik poprzedniej tury był już wpisany.
export const POLL_FRESH_MS = 3000;
const POLL_HISTORY_MS = 30_000;

export const NO_PHOTO_TURN: PhotoTurnState = { matchId: null, polls: [], seen: null, photographed: null, series: null, nextSeriesId: 1 };

function maxTurn(a: number | null, b: number | null): number | null {
  if (a === null) {
    return b;
  }
  return b === null ? a : Math.max(a, b);
}

// dropped to seria przerwana zmianą albo końcem gry. Jej zdjęcia nie dostają numeru.
export function withPoll(
  state: PhotoTurnState,
  match: CameraActiveMatch['match'],
  at: number,
): { state: PhotoTurnState; dropped: number | null } {
  if (match === null || match.id !== state.matchId) {
    const dropped = state.series?.id ?? null;
    if (match === null) {
      return { state: { ...NO_PHOTO_TURN, nextSeriesId: state.nextSeriesId }, dropped };
    }
    return {
      state: {
        matchId: match.id,
        polls: [{ turn: match.turn, at }],
        seen: null,
        photographed: match.photographedTurn,
        series: null,
        nextSeriesId: state.nextSeriesId,
      },
      dropped,
    };
  }
  const polls = [...state.polls.filter((poll) => at - poll.at <= POLL_HISTORY_MS), { turn: match.turn, at }];
  return { state: { ...state, polls, photographed: maxTurn(state.photographed, match.photographedTurn) }, dropped: null };
}

// Lotka wbiła się po landedAfter, więc liczy się odpowiedź odebrana wcześniej. Ta nie może jeszcze zawierać wpisu tej lotki.
export function withDart(state: PhotoTurnState, landedAfter: number): PhotoTurnState {
  const { series } = state;
  if (series === null) {
    return state;
  }
  const before = [...state.polls].reverse().find((poll) => poll.at <= landedAfter);
  const turn = before !== undefined && landedAfter - before.at <= POLL_FRESH_MS ? before.turn : null;
  return {
    ...state,
    series: { ...series, darts: series.darts + 1, firstTurn: series.darts === 0 ? turn : series.firstTurn, lastTurn: turn },
  };
}

// endTurn to otwarta tura z odpowiedzi pobranej po wyjęciu lotek, null bez niej albo dla innej gry.
export function withRemoval(
  state: PhotoTurnState,
  endTurn: number | null,
): { state: PhotoTurnState; closed: ClosedSeries | null; opened: number | null } {
  const { matchId, series } = state;
  if (matchId === null) {
    return { state, closed: null, opened: null };
  }
  const opened = state.nextSeriesId;
  const next: PhotoTurnState = {
    ...state,
    seen: series === null ? state.seen : maxTurn(state.seen, maxTurn(series.firstTurn, series.lastTurn)),
    series: { id: opened, darts: 0, firstTurn: null, lastTurn: null },
    nextSeriesId: opened + 1,
  };
  if (series === null) {
    return { state: next, closed: null, opened };
  }
  return {
    state: next,
    closed: {
      id: series.id,
      matchId,
      darts: series.darts,
      turn: seriesTurn(series, endTurn, maxTurn(state.seen, state.photographed), state.seen !== null),
    },
    opened,
  };
}

// Lotki serii to jedna tura R. Przed lotką tury R serwer nie ma jeszcze jej wpisu, więc otwarta tura to najwyżej R,
// a dokładnie R, gdy wynik poprzedniej tury jest już wpisany. Wynik tury R trafia na serwer przed wyjęciem jej lotek
// albo po nim, więc przy wyjęciu otwarta tura to R albo R + 1. Za niski numer daje tylko odpowiedź sprzed ostatniej
// lotki bez wyniku poprzedniej tury. Wtedy numer nie jest większy niż otwarta tura sprzed lotek wcześniejszej serii,
// gdy ta seria to lotki poprzedniej tury z jej numerem. Dlatego pierwsza seria bez wcześniejszej nie dostaje numeru.
// Gdy wynik co turę trafia na serwer dopiero po ostatniej lotce następnej tury, odpowiedzi serwera wyglądają jak przy
// wpisie przed wyjęciem, tylko przesunięte o turę. Ta reguła odrzuca wtedy najwyżej pierwszą taką serię, a dalsze
// dostają numer o jeden za niski.
function seriesTurn(series: PhotoSeries, endTurn: number | null, seen: number | null, checked: boolean): number | null {
  const { darts, firstTurn, lastTurn } = series;
  if (darts === 0 || firstTurn === null || lastTurn === null || endTurn === null || firstTurn !== lastTurn) {
    return null;
  }
  if (endTurn !== lastTurn && endTurn !== lastTurn + 1) {
    return null;
  }
  if (!checked || (seen !== null && lastTurn <= seen)) {
    return null;
  }
  return lastTurn;
}
