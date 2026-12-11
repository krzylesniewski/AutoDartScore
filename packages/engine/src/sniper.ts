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

// Trening Snajper: pola gra się po kolei, w każdym polu gracze rzucają w kolejności playerIds, każdy aż do trafienia.
// Silnik zna tylko trafienie albo pudło, nigdy segmentu. Wynik pola to liczba rzutek do trafienia włącznie.
// Pominięcie kończy pole gracza bez trafienia, z liczbą pudeł przed nim.

export interface SniperConfig {
  readonly playerIds: readonly string[]; // 1-4, kolejność rzutów w każdym polu
  readonly targets: readonly SniperTarget[]; // 2-6 różnych pól w kolejności gry
}

export type SniperStep = { readonly type: 'dart'; readonly hit: boolean } | { readonly type: 'skip' };

export interface SniperFieldResult {
  readonly hit: boolean; // false, gdy gracz pominął pole
  readonly darts: number;
}

export interface SniperState {
  readonly config: SniperConfig;
  readonly targetIndex: number; // po końcu gry zostaje na ostatnim polu
  readonly playerIndex: number; // po końcu gry zostaje na ostatnim graczu
  readonly currentDarts: number; // pudła bieżącego gracza w bieżącym polu
  readonly results: readonly (readonly SniperFieldResult[])[]; // results[gracz][pole], tylko zakończone pola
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
    targetIndex: 0,
    playerIndex: 0,
    currentDarts: 0,
    results: playerIds.map(() => []),
    finished: false,
    ranking: [],
  };
}

function targetStarted(config: SniperConfig, targetIndex: number): DomainEvent {
  const { segment, multiplier } = config.targets[targetIndex] as SniperTarget;
  return { type: 'sniper_target_started', targetIndex, target: { segment, multiplier } };
}

function playerIdAt(state: SniperState): string {
  return state.config.playerIds[state.playerIndex] as string;
}

function checkNotFinished(state: SniperState): void {
  if (state.finished) {
    throw new EngineError('match_finished', 'Sniper practice is finished');
  }
}

// Zamyka pole bieżącego gracza i przechodzi do następnego gracza, następnego pola albo kończy grę.
function finishField(state: SniperState, result: SniperFieldResult, event: DomainEvent): ApplyResult<SniperState> {
  const results = state.results.map((fields, index) => (index === state.playerIndex ? [...fields, result] : fields));
  const { config } = state;
  if (state.playerIndex + 1 < config.playerIds.length) {
    return { state: { ...state, results, playerIndex: state.playerIndex + 1, currentDarts: 0 }, events: [event] };
  }
  if (state.targetIndex + 1 < config.targets.length) {
    const targetIndex = state.targetIndex + 1;
    return {
      state: { ...state, results, targetIndex, playerIndex: 0, currentDarts: 0 },
      events: [event, targetStarted(config, targetIndex)],
    };
  }
  const ranking = sniperRanking(config, results);
  return {
    state: { ...state, results, currentDarts: 0, finished: true, ranking },
    events: [event, { type: 'sniper_finished', ranking: [...ranking] }],
  };
}

export function applySniperDart(state: SniperState, hit: boolean): ApplyResult<SniperState> {
  checkNotFinished(state);
  const darts = state.currentDarts + 1;
  const base = { playerId: playerIdAt(state), targetIndex: state.targetIndex, darts };
  if (!hit) {
    return { state: { ...state, currentDarts: darts }, events: [{ type: 'sniper_missed', ...base }] };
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
// miejsce przepada (1, 1, 3). Remisujący gracze zostają w kolejności playerIds.
export function sniperRanking(config: SniperConfig, results: SniperState['results']): SniperStanding[] {
  const rows = config.playerIds.map((playerId, index) => {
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

// Zdarzenie pierwszego pola idzie przed krokami, bo createSniper zwraca tylko stan, a serwer ogłasza pierwsze pole
// przy starcie gry z odtworzenia pustego logu.
export function replaySniper(config: SniperConfig, steps: readonly SniperStep[]): ApplyResult<SniperState> {
  const { state, events } = replaySteps(createSniper(config), steps, (current, step) =>
    step.type === 'dart' ? applySniperDart(current, step.hit) : applySniperSkip(current),
  );
  return { state, events: [targetStarted(config, 0), ...events] };
}
