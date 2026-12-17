import { sniperTargetLabel, type MatchSnapshot, type SniperSession, type SniperTarget } from '@autoscore/schema';

export type SniperFieldState = 'done' | 'current' | 'next';

type SniperGame = Pick<MatchSnapshot, 'players' | 'currentPlayerId' | 'sniper'>;

// Ranking pojawia się dopiero po końcu gry, a targetIndex zostaje wtedy na ostatnim polu, które też jest już zrobione.
export function sniperFieldStates(session: SniperSession): SniperFieldState[] {
  const finished = session.ranking.length > 0;
  return session.targets.map((_, index) => {
    if (finished || index < session.targetIndex) {
      return 'done';
    }
    return index === session.targetIndex ? 'current' : 'next';
  });
}

export type SniperQueueStatus = 'hit' | 'skipped' | 'throwing' | 'waiting';

export interface SniperQueueRow {
  readonly playerId: string;
  readonly status: SniperQueueStatus;
  readonly darts: number | null; // null u czekającego
}

// Wiersze kolejki bieżącego pola w kolejności graczy.
export function sniperQueue(game: SniperGame): SniperQueueRow[] {
  const { sniper } = game;
  if (!sniper) {
    return [];
  }
  return game.players.map((player, index) => {
    const result = sniper.players[index]?.results[sniper.targetIndex];
    if (result) {
      return { playerId: player.id, status: result.hit ? 'hit' : 'skipped', darts: result.darts };
    }
    if (player.id === game.currentPlayerId) {
      return { playerId: player.id, status: 'throwing', darts: sniper.currentDarts };
    }
    return { playerId: player.id, status: 'waiting', darts: null };
  });
}

export type SniperNextUp =
  { readonly kind: 'player'; readonly playerId: string } | { readonly kind: 'field'; readonly target: SniperTarget };

// W polu rzuca się w kolejności graczy, więc po ostatnim graczu przychodzi następne pole.
export function sniperNextUp(game: SniperGame): SniperNextUp | null {
  const index = game.players.findIndex((player) => player.id === game.currentPlayerId);
  if (index < 0) {
    return null;
  }
  const next = game.players[index + 1];
  if (next) {
    return { kind: 'player', playerId: next.id };
  }
  const target = game.sniper?.targets[game.sniper.targetIndex + 1];
  return target ? { kind: 'field', target } : null;
}

export interface SniperTotalPart {
  readonly label: string;
  readonly hit: boolean | null; // null dla pola w trakcie
  readonly darts: number;
  readonly inProgress: boolean;
}

export interface SniperTotalRow {
  readonly playerId: string;
  readonly parts: readonly SniperTotalPart[];
  readonly sum: number;
}

// Zakończone pola, pole w trakcie u rzucającego i suma rzutek, także pudeł przed pominięciem.
export function sniperTotals(game: SniperGame): SniperTotalRow[] {
  const { sniper } = game;
  if (!sniper) {
    return [];
  }
  return game.players.map((player, index) => {
    const results = sniper.players[index]?.results ?? [];
    const parts: SniperTotalPart[] = results.map((result, field) => ({
      label: fieldLabel(sniper, field),
      hit: result.hit,
      darts: result.darts,
      inProgress: false,
    }));
    const throwing = player.id === game.currentPlayerId;
    if (throwing) {
      parts.push({ label: fieldLabel(sniper, sniper.targetIndex), hit: null, darts: sniper.currentDarts, inProgress: true });
    }
    const finished = results.reduce((sum, result) => sum + result.darts, 0);
    return { playerId: player.id, parts, sum: finished + (throwing ? sniper.currentDarts : 0) };
  });
}

function fieldLabel(session: SniperSession, index: number): string {
  const target = session.targets[index];
  return target ? sniperTargetLabel(target) : '';
}

// Najmniej rzutek wśród trafień w każdym polu. Ramkę dostaje każdy gracz z tą liczbą.
export function sniperBestDarts(session: SniperSession): (number | null)[] {
  return session.targets.map((_, field) => {
    const hits = session.players.flatMap((progress) => {
      const result = progress.results[field];
      return result?.hit ? [result.darts] : [];
    });
    return hits.length === 0 ? null : Math.min(...hits);
  });
}

export interface SniperFastest {
  readonly playerId: string;
  readonly targetIndex: number;
  readonly darts: number;
}

// Przy remisie wygrywa wcześniejsze pole, potem wcześniejszy gracz.
export function sniperFastest(session: SniperSession): SniperFastest | null {
  let best: SniperFastest | null = null;
  for (let targetIndex = 0; targetIndex < session.targets.length; targetIndex++) {
    for (const progress of session.players) {
      const result = progress.results[targetIndex];
      if (result?.hit && (best === null || result.darts < best.darts)) {
        best = { playerId: progress.playerId, targetIndex, darts: result.darts };
      }
    }
  }
  return best;
}

export interface SniperHardest {
  readonly targetIndex: number;
  readonly average: number;
}

// Średnia rzutek wszystkich graczy w polu, z pudłami przed pominięciem. Przy remisie wygrywa wcześniejsze pole.
export function sniperHardest(session: SniperSession): SniperHardest | null {
  let hardest: SniperHardest | null = null;
  for (let targetIndex = 0; targetIndex < session.targets.length; targetIndex++) {
    const results = session.players.flatMap((progress) => {
      const result = progress.results[targetIndex];
      return result ? [result.darts] : [];
    });
    if (results.length === 0) {
      continue;
    }
    const average = results.reduce((sum, darts) => sum + darts, 0) / results.length;
    if (hardest === null || average > hardest.average) {
      hardest = { targetIndex, average };
    }
  }
  return hardest;
}

export function sniperTotalDarts(session: SniperSession): number {
  const finished = session.players.reduce((sum, progress) => sum + progress.results.reduce((total, result) => total + result.darts, 0), 0);
  return finished + session.currentDarts;
}

export interface SniperControls {
  readonly results: boolean;
  readonly skip: boolean;
  readonly undo: boolean;
}

// Jak w treningu końcówek: Pudło, Trafione i Pomiń wymagają połączenia. Cofnij działa też po końcu gry, a blokadę po czasie sprawdza widok.
// Zmiana kolejności przed pierwszą rzutką nie zostawia śladu w sesji, więc Cofnij włącza też każdy wpis w logu.
// Po cofnięciu wszystkiego Cofnij zostaje aktywne, a serwer odpowiada „Nie ma czego cofnąć”.
export function sniperControls(
  game: Pick<MatchSnapshot, 'status' | 'finished' | 'sniper' | 'awaitingReview' | 'eventSeq'>,
  connected: boolean,
): SniperControls {
  const open = game.status === 'in_progress' && !game.finished && connected;
  const sniper = game.sniper;
  const steps = sniper !== null && (sniper.currentDarts > 0 || sniper.players.some((progress) => progress.results.length > 0));
  return { results: open, skip: open, undo: game.status !== 'abandoned' && (steps || game.awaitingReview || game.eventSeq > 0) };
}

// Element zamienia się tylko z ruchomym sąsiadem, więc skrajne strzałki ruchomego ogona są nieaktywne.
export function sniperCanMove(movable: readonly boolean[], index: number, offset: -1 | 1): boolean {
  return movable[index] === true && movable[index + offset] === true;
}

export function sniperReorderAvailable(session: SniperSession): boolean {
  const canMove = (movable: readonly boolean[]) => movable.some((_, index) => sniperCanMove(movable, index, 1));
  return canMove(session.movablePlayers) || canMove(session.movableTargets);
}
