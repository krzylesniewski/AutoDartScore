import { sniperTargetLabel, type FinisherSession, type MatchSnapshot, type SniperSession } from '@autoscore/schema';

// Wspólny model Snajpera i Finishera: każdy gracz próbuje zamknąć te same cele po kolei.
// Próba (try) to w Snajperze rzutka, a w Finisherze podejście do 3 rzutek.
export interface TargetGameResult {
  readonly closed: boolean;
  readonly tries: number; // z udaną włącznie albo nieudane przed pominięciem
}

export interface TargetGameProgress {
  readonly playerId: string;
  readonly results: readonly TargetGameResult[];
}

export interface TargetGameStanding {
  readonly playerId: string;
  readonly place: number;
  readonly closed: number;
  readonly tries: number;
}

export interface TargetGameSession {
  readonly targets: readonly string[]; // etykiety celów, bez powtórzeń
  readonly targetIndex: number;
  readonly currentTries: number; // nieudane próby rzucającego w bieżącym celu
  readonly players: readonly TargetGameProgress[]; // równolegle do graczy snapshotu
  readonly ranking: readonly TargetGameStanding[]; // puste do końca gry
  readonly movablePlayers: readonly boolean[];
  readonly movableTargets: readonly boolean[];
}

export function sniperTargetGame(session: SniperSession): TargetGameSession {
  return {
    targets: session.targets.map(sniperTargetLabel),
    targetIndex: session.targetIndex,
    currentTries: session.currentDarts,
    players: session.players.map(({ playerId, results }) => ({
      playerId,
      results: results.map(({ hit, darts }) => ({ closed: hit, tries: darts })),
    })),
    ranking: session.ranking.map(({ playerId, place, targetsHit, darts }) => ({ playerId, place, closed: targetsHit, tries: darts })),
    movablePlayers: session.movablePlayers,
    movableTargets: session.movableTargets,
  };
}

export function finisherTargetGame(session: FinisherSession): TargetGameSession {
  return {
    targets: session.targets.map(String),
    targetIndex: session.targetIndex,
    currentTries: session.currentAttempts,
    players: session.players.map(({ playerId, results }) => ({
      playerId,
      results: results.map(({ closed, attempts }) => ({ closed, tries: attempts })),
    })),
    ranking: session.ranking.map(({ playerId, place, targetsClosed, attempts }) => ({
      playerId,
      place,
      closed: targetsClosed,
      tries: attempts,
    })),
    movablePlayers: session.movablePlayers,
    movableTargets: session.movableTargets,
  };
}

// Sesja nie mówi, kto rzuca, więc kolejka idzie ze snapshotu.
export type TargetGamePlayers = Pick<MatchSnapshot, 'players' | 'currentPlayerId'>;

export type TargetState = 'done' | 'current' | 'next';

// Ranking pojawia się dopiero po końcu gry, a targetIndex zostaje wtedy na ostatnim celu, który też jest już zrobiony.
export function targetStates(session: TargetGameSession): TargetState[] {
  const finished = session.ranking.length > 0;
  return session.targets.map((_, index) => {
    if (finished || index < session.targetIndex) {
      return 'done';
    }
    return index === session.targetIndex ? 'current' : 'next';
  });
}

export function currentTarget(session: TargetGameSession): string {
  return session.targets[session.targetIndex] ?? '';
}

export type TargetQueueStatus = 'closed' | 'skipped' | 'throwing' | 'waiting';

export interface TargetQueueRow {
  readonly playerId: string;
  readonly status: TargetQueueStatus;
  readonly tries: number | null; // null u czekającego
}

// Wiersze kolejki bieżącego celu w kolejności graczy.
export function targetQueue(game: TargetGamePlayers, session: TargetGameSession): TargetQueueRow[] {
  return game.players.map((player, index) => {
    const result = session.players[index]?.results[session.targetIndex];
    if (result) {
      return { playerId: player.id, status: result.closed ? 'closed' : 'skipped', tries: result.tries };
    }
    if (player.id === game.currentPlayerId) {
      return { playerId: player.id, status: 'throwing', tries: session.currentTries };
    }
    return { playerId: player.id, status: 'waiting', tries: null };
  });
}

export type TargetNextUp = { readonly kind: 'player'; readonly playerId: string } | { readonly kind: 'target'; readonly target: string };

// W celu rzuca się w kolejności graczy, więc po ostatnim graczu przychodzi następny cel.
export function targetNextUp(game: TargetGamePlayers, session: TargetGameSession): TargetNextUp | null {
  const index = game.players.findIndex((player) => player.id === game.currentPlayerId);
  if (index < 0) {
    return null;
  }
  const next = game.players[index + 1];
  if (next) {
    return { kind: 'player', playerId: next.id };
  }
  const target = session.targets[session.targetIndex + 1];
  return target === undefined ? null : { kind: 'target', target };
}

export interface TargetTotalPart {
  readonly label: string;
  readonly closed: boolean | null; // null dla celu w trakcie
  readonly tries: number;
  readonly inProgress: boolean;
}

export interface TargetTotalRow {
  readonly playerId: string;
  readonly parts: readonly TargetTotalPart[];
  readonly sum: number;
}

function sumTries(results: readonly TargetGameResult[]): number {
  return results.reduce((sum, result) => sum + result.tries, 0);
}

// Zakończone cele, cel w trakcie u rzucającego i suma prób, także nieudanych przed pominięciem.
export function targetTotals(game: TargetGamePlayers, session: TargetGameSession): TargetTotalRow[] {
  return game.players.map((player, index) => {
    const results = session.players[index]?.results ?? [];
    const parts: TargetTotalPart[] = results.map((result, target) => ({
      label: session.targets[target] ?? '',
      closed: result.closed,
      tries: result.tries,
      inProgress: false,
    }));
    const throwing = player.id === game.currentPlayerId;
    if (throwing) {
      parts.push({ label: currentTarget(session), closed: null, tries: session.currentTries, inProgress: true });
    }
    return { playerId: player.id, parts, sum: sumTries(results) + (throwing ? session.currentTries : 0) };
  });
}

// Najmniej prób wśród zamknięć każdego celu. Ramkę dostaje każdy gracz z tą liczbą.
export function targetBestTries(session: TargetGameSession): (number | null)[] {
  return session.targets.map((_, target) => {
    const closed = session.players.flatMap((progress) => {
      const result = progress.results[target];
      return result?.closed ? [result.tries] : [];
    });
    return closed.length === 0 ? null : Math.min(...closed);
  });
}

export interface TargetFastest {
  readonly playerId: string;
  readonly targetIndex: number;
  readonly tries: number;
}

// Przy remisie wygrywa wcześniejszy cel, potem wcześniejszy gracz.
export function targetFastest(session: TargetGameSession): TargetFastest | null {
  let best: TargetFastest | null = null;
  for (let targetIndex = 0; targetIndex < session.targets.length; targetIndex++) {
    for (const progress of session.players) {
      const result = progress.results[targetIndex];
      if (result?.closed && (best === null || result.tries < best.tries)) {
        best = { playerId: progress.playerId, targetIndex, tries: result.tries };
      }
    }
  }
  return best;
}

export interface TargetHardest {
  readonly targetIndex: number;
  readonly average: number;
}

// Średnia prób wszystkich graczy w celu, z nieudanymi przed pominięciem. Przy remisie wygrywa wcześniejszy cel.
export function targetHardest(session: TargetGameSession): TargetHardest | null {
  let hardest: TargetHardest | null = null;
  for (let targetIndex = 0; targetIndex < session.targets.length; targetIndex++) {
    const results = session.players.flatMap((progress) => progress.results[targetIndex] ?? []);
    if (results.length === 0) {
      continue;
    }
    const average = sumTries(results) / results.length;
    if (hardest === null || average > hardest.average) {
      hardest = { targetIndex, average };
    }
  }
  return hardest;
}

export function targetTotalTries(session: TargetGameSession): number {
  return session.players.reduce((sum, progress) => sum + sumTries(progress.results), session.currentTries);
}

export interface TargetGameControls {
  readonly results: boolean;
  readonly skip: boolean;
  readonly undo: boolean;
}

// Jak w treningu końcówek: przyciski wyniku i Pomiń wymagają połączenia. Cofnij działa też po końcu gry, a blokadę po czasie sprawdza widok.
// Zmiana kolejności przed pierwszą próbą nie zostawia śladu w sesji, więc Cofnij włącza też każdy wpis w logu.
// Po cofnięciu wszystkiego Cofnij zostaje aktywne, a serwer odpowiada „Nie ma czego cofnąć”.
export function targetGameControls(
  game: Pick<MatchSnapshot, 'status' | 'finished' | 'awaitingReview' | 'eventSeq'>,
  session: TargetGameSession,
  connected: boolean,
): TargetGameControls {
  const open = game.status === 'in_progress' && !game.finished && connected;
  const steps = session.currentTries > 0 || session.players.some((progress) => progress.results.length > 0);
  return { results: open, skip: open, undo: game.status !== 'abandoned' && (steps || game.awaitingReview || game.eventSeq > 0) };
}

// Element zamienia się tylko z ruchomym sąsiadem, więc skrajne strzałki ruchomego ogona są nieaktywne.
export function canMoveItem(movable: readonly boolean[], index: number, offset: -1 | 1): boolean {
  return movable[index] === true && movable[index + offset] === true;
}

export function reorderAvailable(session: TargetGameSession): boolean {
  const canMove = (movable: readonly boolean[]) => movable.some((_, index) => canMoveItem(movable, index, 1));
  return canMove(session.movablePlayers) || canMove(session.movableTargets);
}
