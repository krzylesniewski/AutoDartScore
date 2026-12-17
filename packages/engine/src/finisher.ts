import {
  FinisherTarget,
  MAX_FINISHER_PLAYERS,
  MAX_FINISHER_TARGETS,
  MIN_FINISHER_TARGETS,
  type FinisherResult,
  type FinisherStanding,
} from '@autoscore/schema';
import type { ApplyResult } from './apply-result.js';
import { targetPractice } from './target-practice.js';

// Trening Finisher: checkouty gra się po kolei, w każdym gracze grają w bieżącej kolejności playerIds, każdy aż do
// zamknięcia. Silnik zna tylko udaną albo nieudaną próbę (podejście do 3 rzutek), nigdy rzutek ani segmentów.
// Wynik checkoutu to liczba prób z udaną włącznie. Pominięcie kończy checkout gracza z liczbą nieudanych prób przed nim.
// W trakcie gry można zmienić kolejność graczy i checkoutów, ale tylko tego, co się jeszcze nie zaczęło.

export interface FinisherConfig {
  readonly playerIds: readonly string[]; // 1-6, startowa kolejność rzutów
  readonly targets: readonly FinisherTarget[]; // 2-6 różnych checkoutów w startowej kolejności
}

export type FinisherStep =
  | { readonly type: 'attempt'; readonly success: boolean }
  | { readonly type: 'skip' }
  | { readonly type: 'reorder_players'; readonly playerIds: readonly string[] }
  | { readonly type: 'reorder_targets'; readonly targets: readonly FinisherTarget[] };

export interface FinisherState {
  readonly config: FinisherConfig; // kolejność startowa, nigdy się nie zmienia
  readonly playerIds: readonly string[]; // bieżąca kolejność rzutów
  readonly targets: readonly FinisherTarget[]; // bieżąca kolejność checkoutów, rozegrane w kolejności gry
  readonly targetIndex: number; // po końcu gry zostaje na ostatnim checkoucie
  readonly playerIndex: number; // po końcu gry zostaje na ostatnim graczu
  readonly currentAttempts: number; // nieudane próby bieżącego gracza w bieżącym checkoucie
  readonly results: readonly (readonly Readonly<FinisherResult>[])[]; // results[i][checkout] należy do playerIds[i], tylko zakończone checkouty
  readonly finished: boolean;
  readonly ranking: readonly FinisherStanding[]; // puste do końca gry
}

const practice = targetPractice<FinisherTarget, Readonly<FinisherResult>, FinisherStanding, FinisherConfig, FinisherState>({
  name: 'Finisher',
  maxPlayers: MAX_FINISHER_PLAYERS,
  minTargets: MIN_FINISHER_TARGETS,
  maxTargets: MAX_FINISHER_TARGETS,
  isTarget: (target) => FinisherTarget.safeParse(target).success,
  targetKey: String,
  initialState: (config, start) => ({ config, ...start, currentAttempts: 0 }),
  tries: (state) => state.currentAttempts,
  withTries: (state, tries) => ({ ...state, currentAttempts: tries }),
  toResult: ({ closed, tries }) => ({ closed, attempts: tries }),
  outcome: ({ closed, attempts }) => ({ closed, tries: attempts }),
  toStanding: ({ playerId, place, closed, tries }) => ({ playerId, place, targetsClosed: closed, attempts: tries }),
  targetStarted: (targetIndex, target) => ({ type: 'finisher_target_started', targetIndex, target }),
  gameFinished: (ranking) => ({ type: 'finisher_finished', ranking }),
});

export function createFinisher(config: FinisherConfig): FinisherState {
  return practice.create(config);
}

export function applyFinisherAttempt(state: FinisherState, success: boolean): ApplyResult<FinisherState> {
  if (success) {
    return practice.close(state, ({ tries, ...turn }) => ({ type: 'finisher_closed', ...turn, attempts: tries }));
  }
  return practice.fail(state, 1, ({ tries, ...turn }) => ({ type: 'finisher_failed', ...turn, attempts: tries }));
}

export function applyFinisherSkip(state: FinisherState): ApplyResult<FinisherState> {
  return practice.skip(state, ({ tries, ...turn }) => ({ type: 'finisher_skipped', ...turn, attempts: tries }));
}

export function applyFinisherReorderPlayers(state: FinisherState, playerIds: readonly string[]): ApplyResult<FinisherState> {
  return practice.reorderPlayers(state, playerIds);
}

export function applyFinisherReorderTargets(state: FinisherState, targets: readonly FinisherTarget[]): ApplyResult<FinisherState> {
  return practice.reorderTargets(state, targets);
}

// true dla gracza, który nie zaczął jeszcze bieżącego checkoutu. Po końcu gry same false.
export function finisherMovablePlayers(state: FinisherState): boolean[] {
  return practice.movablePlayers(state);
}

// true dla checkoutu, którego nikt jeszcze nie zaczął. Po końcu gry same false.
export function finisherMovableTargets(state: FinisherState): boolean[] {
  return practice.movableTargets(state);
}

// Ranking: więcej zamkniętych checkoutów, potem mniej prób (także z pominiętych). Równe wyniki dzielą miejsce.
export function finisherRanking(playerIds: readonly string[], results: FinisherState['results']): FinisherStanding[] {
  return practice.ranking(playerIds, results);
}

function applyFinisherStep(state: FinisherState, step: FinisherStep): ApplyResult<FinisherState> {
  switch (step.type) {
    case 'attempt':
      return applyFinisherAttempt(state, step.success);
    case 'skip':
      return applyFinisherSkip(state);
    case 'reorder_players':
      return applyFinisherReorderPlayers(state, step.playerIds);
    case 'reorder_targets':
      return applyFinisherReorderTargets(state, step.targets);
  }
}

// Zdarzenia zaczynają się od pierwszego checkoutu z kolejności startowej.
export function replayFinisher(config: FinisherConfig, steps: readonly FinisherStep[]): ApplyResult<FinisherState> {
  return practice.replay(config, steps, applyFinisherStep);
}
