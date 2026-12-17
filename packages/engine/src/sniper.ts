import {
  MAX_SNIPER_PLAYERS,
  MAX_SNIPER_TARGETS,
  MIN_SNIPER_TARGETS,
  SniperTarget,
  type DomainEvent,
  type SniperStanding,
} from '@autoscore/schema';
import type { ApplyResult } from './apply-result.js';
import { EngineError } from './errors.js';
import { replaySteps } from './replay-steps.js';

// Trening Snajper: pola gra się po kolei, w każdym polu gracze rzucają w bieżącej kolejności playerIds, każdy aż do trafienia.
// Silnik zna tylko trafienie albo pudło, nigdy segmentu. Wynik pola to liczba rzutek do trafienia włącznie.
// Pominięcie kończy pole gracza bez trafienia, z liczbą pudeł przed nim.
// Potrójne pudło to trzy pudła bieżącego gracza w jednym kroku.
// W trakcie gry można zmienić kolejność graczy i pól, ale tylko tego, co się jeszcze nie zaczęło.

const TRIPLE_MISS_DARTS = 3;

export interface SniperConfig {
  readonly playerIds: readonly string[]; // 1-4, startowa kolejność rzutów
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

function invalid(message: string): EngineError {
  return new EngineError('invalid_config', message);
}

function targetKey(target: SniperTarget): string {
  return `${target.segment}x${target.multiplier}`;
}

export function createSniper(config: SniperConfig): SniperState {
  const { playerIds, targets } = config;
  if (playerIds.length < 1 || playerIds.length > MAX_SNIPER_PLAYERS) {
    throw invalid(`Sniper practice takes 1 to ${MAX_SNIPER_PLAYERS} players: ${playerIds.length}`);
  }
  if (playerIds.some((id) => !id)) {
    throw invalid('Sniper practice needs non-empty player ids');
  }
  if (new Set(playerIds).size !== playerIds.length) {
    throw invalid('Sniper player ids must be distinct');
  }
  if (targets.length < MIN_SNIPER_TARGETS || targets.length > MAX_SNIPER_TARGETS) {
    throw invalid(`Sniper practice takes ${MIN_SNIPER_TARGETS} to ${MAX_SNIPER_TARGETS} targets: ${targets.length}`);
  }
  for (const target of targets) {
    if (!SniperTarget.safeParse(target).success) {
      throw invalid(`Invalid sniper target: ${JSON.stringify(target)}`);
    }
  }
  if (new Set(targets.map(targetKey)).size !== targets.length) {
    throw invalid('Sniper targets must be distinct');
  }
  return {
    config,
    playerIds: [...playerIds],
    targets: [...targets],
    targetIndex: 0,
    playerIndex: 0,
    currentDarts: 0,
    results: playerIds.map(() => []),
    finished: false,
    ranking: [],
  };
}

function targetStarted(targets: readonly SniperTarget[], targetIndex: number): DomainEvent {
  const { segment, multiplier } = targets[targetIndex] as SniperTarget;
  return { type: 'sniper_target_started', targetIndex, target: { segment, multiplier } };
}

function playerIdAt(state: SniperState): string {
  return state.playerIds[state.playerIndex] as string;
}

function checkNotFinished(state: SniperState): void {
  if (state.finished) {
    throw new EngineError('match_finished', 'Sniper practice is finished');
  }
}

// Zamyka pole bieżącego gracza i przechodzi do następnego gracza, następnego pola albo kończy grę.
function finishField(state: SniperState, result: SniperFieldResult, event: DomainEvent): ApplyResult<SniperState> {
  const results = state.results.map((fields, index) => (index === state.playerIndex ? [...fields, result] : fields));
  if (state.playerIndex + 1 < state.playerIds.length) {
    return { state: { ...state, results, playerIndex: state.playerIndex + 1, currentDarts: 0 }, events: [event] };
  }
  if (state.targetIndex + 1 < state.targets.length) {
    const targetIndex = state.targetIndex + 1;
    return {
      state: { ...state, results, targetIndex, playerIndex: 0, currentDarts: 0 },
      events: [event, targetStarted(state.targets, targetIndex)],
    };
  }
  const ranking = sniperRanking(state.playerIds, results);
  return {
    state: { ...state, results, currentDarts: 0, finished: true, ranking },
    events: [event, { type: 'sniper_finished', ranking: [...ranking] }],
  };
}

export function applySniperDart(state: SniperState, hit: boolean, tripleMiss = false): ApplyResult<SniperState> {
  if (hit && tripleMiss) {
    throw new EngineError('invalid_hit', 'A triple miss cannot be a hit');
  }
  checkNotFinished(state);
  const darts = state.currentDarts + (tripleMiss ? TRIPLE_MISS_DARTS : 1);
  const base = { playerId: playerIdAt(state), targetIndex: state.targetIndex, darts };
  if (!hit) {
    return {
      state: { ...state, currentDarts: darts },
      events: [{ type: 'sniper_missed', ...base, ...(tripleMiss && { tripleMiss: true }) }],
    };
  }
  return finishField(state, { hit: true, darts }, { type: 'sniper_hit', ...base });
}

export function applySniperSkip(state: SniperState): ApplyResult<SniperState> {
  checkNotFinished(state);
  const darts = state.currentDarts;
  return finishField(
    state,
    { hit: false, darts },
    { type: 'sniper_skipped', playerId: playerIdAt(state), targetIndex: state.targetIndex, darts },
  );
}

// Ranking: więcej trafionych pól, potem mniej rzutek (także z pominiętych pól). Remis dzieli miejsce, a następne
// miejsce przepada (1, 1, 3). Remisujący gracze zostają w bieżącej kolejności playerIds.
export function sniperRanking(playerIds: readonly string[], results: SniperState['results']): SniperStanding[] {
  const rows = playerIds.map((playerId, index) => {
    const fields = results[index] ?? [];
    return {
      playerId,
      targetsHit: fields.filter((field) => field.hit).length,
      darts: fields.reduce((sum, field) => sum + field.darts, 0),
    };
  });
  const compare = (a: (typeof rows)[number], b: (typeof rows)[number]): number => b.targetsHit - a.targetsHit || a.darts - b.darts;
  return rows
    .map((row) => ({ ...row, place: 1 + rows.filter((other) => compare(other, row) < 0).length }))
    .sort((a, b) => a.place - b.place)
    .map(({ playerId, place, targetsHit, darts }) => ({ playerId, place, targetsHit, darts }));
}

// Rozpoczęte elementy zawsze tworzą prefiks bieżącej kolejności, więc wystarczy długość tego prefiksu.
function lockedPlayers(state: SniperState): number {
  return state.playerIndex + (state.currentDarts > 0 ? 1 : 0);
}

// Pominięcie z 0 rzutkami przesuwa playerIndex, więc pole liczy się wtedy jako rozpoczęte.
function lockedTargets(state: SniperState): number {
  const fieldStarted = state.playerIndex > 0 || state.currentDarts > 0;
  return state.targetIndex + (fieldStarted ? 1 : 0);
}

function movable(length: number, locked: number, finished: boolean): boolean[] {
  return Array.from({ length }, (_, index) => !finished && index >= locked);
}

// true dla gracza, który nie rzucił jeszcze w bieżącym polu. Po końcu gry same false.
export function sniperMovablePlayers(state: SniperState): boolean[] {
  return movable(state.playerIds.length, lockedPlayers(state), state.finished);
}

// true dla pola, w które nikt jeszcze nie rzucał. Po końcu gry same false.
export function sniperMovableTargets(state: SniperState): boolean[] {
  return movable(state.targets.length, lockedTargets(state), state.finished);
}

function invalidOrder(message: string): EngineError {
  return new EngineError('invalid_order', message);
}

function checkOrder(current: readonly string[], next: readonly string[], locked: number, what: string): void {
  if (next.length !== current.length) {
    throw invalidOrder(`Sniper ${what} order needs ${current.length} items: ${next.length}`);
  }
  // Bieżąca lista nie ma powtórzeń, więc ta sama długość, brak powtórzeń i same znane elementy dają permutację.
  const known = new Set(current);
  if (new Set(next).size !== next.length || next.some((key) => !known.has(key))) {
    throw invalidOrder(`Sniper ${what} order must be a permutation of the current order`);
  }
  if (next.slice(0, locked).some((key, index) => key !== current[index])) {
    throw invalidOrder(`Sniper ${what}s that already started cannot move`);
  }
  if (next.every((key, index) => key === current[index])) {
    throw invalidOrder(`Sniper ${what} order is unchanged`);
  }
}

// Nowa kolejność graczy obowiązuje do końca gry. Wyniki przesuwają się razem z graczami.
export function applySniperReorderPlayers(state: SniperState, playerIds: readonly string[]): ApplyResult<SniperState> {
  checkNotFinished(state);
  checkOrder(state.playerIds, playerIds, lockedPlayers(state), 'player');
  const results = playerIds.map((id) => state.results[state.playerIds.indexOf(id)] as readonly SniperFieldResult[]);
  return { state: { ...state, playerIds: [...playerIds], results }, events: [] };
}

// Pierwszego pola lektor nie zapowiada, a przy targetIndex 0 nierozpoczęte pole oznacza, że nikt jeszcze nie rzucał.
export function applySniperReorderTargets(state: SniperState, targets: readonly SniperTarget[]): ApplyResult<SniperState> {
  checkNotFinished(state);
  checkOrder(state.targets.map(targetKey), targets.map(targetKey), lockedTargets(state), 'target');
  const next = [...targets];
  const { targetIndex } = state;
  const changed = targetKey(next[targetIndex] as SniperTarget) !== targetKey(state.targets[targetIndex] as SniperTarget);
  return {
    state: { ...state, targets: next },
    events: changed && targetIndex > 0 ? [targetStarted(next, targetIndex)] : [],
  };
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

// Zdarzenie pierwszego pola idzie przed krokami, bo createSniper zwraca tylko stan. Pole bierze się z kolejności startowej.
// Serwer go nie publikuje i pierwszego pola lektor nie zapowiada.
export function replaySniper(config: SniperConfig, steps: readonly SniperStep[]): ApplyResult<SniperState> {
  const { state, events } = replaySteps(createSniper(config), steps, applySniperStep);
  return { state, events: [targetStarted(config.targets, 0), ...events] };
}
