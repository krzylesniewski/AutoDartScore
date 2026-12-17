import { MAX_SNIPER_PLAYERS, MAX_SNIPER_TARGETS, MIN_SNIPER_TARGETS, SniperTarget, type SniperStanding } from '@autoscore/schema';
import type { ApplyResult } from './apply-result.js';
import { EngineError } from './errors.js';
import { targetPractice } from './target-practice.js';

// Trening Snajper: pola gra się po kolei, w każdym polu gracze rzucają w bieżącej kolejności playerIds, każdy aż do trafienia.
// Silnik zna tylko trafienie albo pudło, nigdy segmentu. Wynik pola to liczba rzutek do trafienia włącznie.
// Pominięcie kończy pole gracza bez trafienia, z liczbą pudeł przed nim.
// Potrójne pudło to trzy pudła bieżącego gracza w jednym kroku.
// W trakcie gry można zmienić kolejność graczy i pól, ale tylko tego, co się jeszcze nie zaczęło.

const TRIPLE_MISS_DARTS = 3;

export interface SniperConfig {
  readonly playerIds: readonly string[]; // 1-6, startowa kolejność rzutów
  readonly targets: readonly SniperTarget[]; // 2-6 różnych pól w startowej kolejności
}

export type SniperStep =
  | { readonly type: 'dart'; readonly hit: boolean; readonly tripleMiss?: boolean }
  | { readonly type: 'skip' }
  | { readonly type: 'reorder_players'; readonly playerIds: readonly string[] }
  | { readonly type: 'reorder_targets'; readonly targets: readonly SniperTarget[] };

export interface SniperFieldResult {
  readonly hit: boolean; // false, gdy gracz pominął pole
  readonly darts: number;
}

export interface SniperState {
  readonly config: SniperConfig; // kolejność startowa, nigdy się nie zmienia
  readonly playerIds: readonly string[]; // bieżąca kolejność rzutów
  readonly targets: readonly SniperTarget[]; // bieżąca kolejność pól, rozegrane pola w kolejności gry
  readonly targetIndex: number; // po końcu gry zostaje na ostatnim polu
  readonly playerIndex: number; // po końcu gry zostaje na ostatnim graczu
  readonly currentDarts: number; // pudła bieżącego gracza w bieżącym polu
  readonly results: readonly (readonly SniperFieldResult[])[]; // results[i][pole] należy do playerIds[i], tylko zakończone pola
  readonly finished: boolean;
  readonly ranking: readonly SniperStanding[]; // puste do końca gry
}

const practice = targetPractice<SniperTarget, SniperFieldResult, SniperStanding, SniperConfig, SniperState>({
  name: 'Sniper',
  maxPlayers: MAX_SNIPER_PLAYERS,
  minTargets: MIN_SNIPER_TARGETS,
  maxTargets: MAX_SNIPER_TARGETS,
  isTarget: (target) => SniperTarget.safeParse(target).success,
  targetKey: ({ segment, multiplier }) => `${segment}x${multiplier}`,
  initialState: (config, start) => ({ config, ...start, currentDarts: 0 }),
  tries: (state) => state.currentDarts,
  withTries: (state, tries) => ({ ...state, currentDarts: tries }),
  toResult: ({ closed, tries }) => ({ hit: closed, darts: tries }),
  outcome: ({ hit, darts }) => ({ closed: hit, tries: darts }),
  toStanding: ({ playerId, place, closed, tries }) => ({ playerId, place, targetsHit: closed, darts: tries }),
  targetStarted: (targetIndex, { segment, multiplier }) => ({
    type: 'sniper_target_started',
    targetIndex,
    target: { segment, multiplier },
  }),
  gameFinished: (ranking) => ({ type: 'sniper_finished', ranking }),
});

export function createSniper(config: SniperConfig): SniperState {
  return practice.create(config);
}

export function applySniperDart(state: SniperState, hit: boolean, tripleMiss = false): ApplyResult<SniperState> {
  if (hit && tripleMiss) {
    throw new EngineError('invalid_hit', 'A triple miss cannot be a hit');
  }
  if (hit) {
    return practice.close(state, ({ tries, ...turn }) => ({ type: 'sniper_hit', ...turn, darts: tries }));
  }
  return practice.fail(state, tripleMiss ? TRIPLE_MISS_DARTS : 1, ({ tries, ...turn }) => ({
    type: 'sniper_missed',
    ...turn,
    darts: tries,
    ...(tripleMiss && { tripleMiss: true }),
  }));
}

export function applySniperSkip(state: SniperState): ApplyResult<SniperState> {
  return practice.skip(state, ({ tries, ...turn }) => ({ type: 'sniper_skipped', ...turn, darts: tries }));
}

// Ranking: więcej trafionych pól, potem mniej rzutek (także z pominiętych pól). Remis dzieli miejsce, a następne
// miejsce przepada (1, 1, 3). Remisujący gracze zostają w bieżącej kolejności playerIds.
export function sniperRanking(playerIds: readonly string[], results: SniperState['results']): SniperStanding[] {
  return practice.ranking(playerIds, results);
}

// true dla gracza, który nie rzucił jeszcze w bieżącym polu. Po końcu gry same false.
export function sniperMovablePlayers(state: SniperState): boolean[] {
  return practice.movablePlayers(state);
}

// true dla pola, w które nikt jeszcze nie rzucał. Po końcu gry same false.
export function sniperMovableTargets(state: SniperState): boolean[] {
  return practice.movableTargets(state);
}

export function applySniperReorderPlayers(state: SniperState, playerIds: readonly string[]): ApplyResult<SniperState> {
  return practice.reorderPlayers(state, playerIds);
}

export function applySniperReorderTargets(state: SniperState, targets: readonly SniperTarget[]): ApplyResult<SniperState> {
  return practice.reorderTargets(state, targets);
}

function applySniperStep(state: SniperState, step: SniperStep): ApplyResult<SniperState> {
  switch (step.type) {
    case 'dart':
      return applySniperDart(state, step.hit, step.tripleMiss === true);
    case 'skip':
      return applySniperSkip(state);
    case 'reorder_players':
      return applySniperReorderPlayers(state, step.playerIds);
    case 'reorder_targets':
      return applySniperReorderTargets(state, step.targets);
  }
}

// Zdarzenia zaczynają się od pierwszego pola z kolejności startowej. Serwer go nie publikuje i lektor go nie zapowiada.
export function replaySniper(config: SniperConfig, steps: readonly SniperStep[]): ApplyResult<SniperState> {
  return practice.replay(config, steps, applySniperStep);
}
