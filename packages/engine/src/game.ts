import type { FinisherTarget, Hit, MatchType, PracticeMode, SniperTarget } from '@autoscore/schema';
import type { ApplyResult } from './apply-result.js';
import { applyCasualThrow, createCasualMatch, replayCasualMatch, type CasualMatchConfig, type CasualMatchState } from './casual-match.js';
import {
  applyCheckoutAttempt,
  applyCheckoutSkip,
  createCheckouts,
  replayCheckouts,
  type CheckoutStep,
  type CheckoutsConfig,
  type CheckoutsState,
} from './checkouts.js';
import { EngineError } from './errors.js';
import {
  applyFinisherAttempt,
  applyFinisherReorderPlayers,
  applyFinisherReorderTargets,
  applyFinisherSkip,
  createFinisher,
  replayFinisher,
  type FinisherConfig,
  type FinisherState,
  type FinisherStep,
} from './finisher.js';
import { applyFreeRunThrow, createFreeRun, replayFreeRun, type FreeRunConfig, type FreeRunState } from './free-run.js';
import {
  applySniperDart,
  applySniperReorderPlayers,
  applySniperReorderTargets,
  applySniperSkip,
  createSniper,
  replaySniper,
  type SniperConfig,
  type SniperState,
  type SniperStep,
} from './sniper.js';
import { applySolo501Throw, createSolo501, replaySolo501, type Solo501Config, type Solo501State } from './solo-501.js';
import { applyThrow, createX01Match, replayX01Match, type X01MatchConfig, type X01MatchState } from './x01-match.js';

// Jedno wejście do silnika dla każdego typu gry. Tylko przekazuje wywołania do modułów trybów, zasady są tam.

type Match = Extract<MatchType, 'match'>;
type Casual = Extract<MatchType, 'casual'>;
type Practice = Extract<MatchType, 'practice'>;
type Solo501 = Extract<PracticeMode, 'solo_501'>;
type FreeRun = Extract<PracticeMode, 'free_run'>;
type Checkouts = Extract<PracticeMode, 'checkouts'>;
type Sniper = Extract<PracticeMode, 'sniper'>;
type Finisher = Extract<PracticeMode, 'finisher'>;

export type GameConfig =
  | (X01MatchConfig & { readonly type: Match })
  | (CasualMatchConfig & { readonly type: Casual })
  | (Solo501Config & { readonly type: Practice; readonly practiceMode: Solo501 })
  | (FreeRunConfig & { readonly type: Practice; readonly practiceMode: FreeRun })
  | (CheckoutsConfig & { readonly type: Practice; readonly practiceMode: Checkouts })
  | (SniperConfig & { readonly type: Practice; readonly practiceMode: Sniper })
  | (FinisherConfig & { readonly type: Practice; readonly practiceMode: Finisher });

export type GameState =
  | { readonly type: Match; readonly state: X01MatchState }
  | { readonly type: Casual; readonly state: CasualMatchState }
  | { readonly type: Practice; readonly practiceMode: Solo501; readonly state: Solo501State }
  | { readonly type: Practice; readonly practiceMode: FreeRun; readonly state: FreeRunState }
  | { readonly type: Practice; readonly practiceMode: Checkouts; readonly state: CheckoutsState }
  | { readonly type: Practice; readonly practiceMode: Sniper; readonly state: SniperState }
  | { readonly type: Practice; readonly practiceMode: Finisher; readonly state: FinisherState };

function wrongMode(message: string): EngineError {
  return new EngineError('wrong_mode', message);
}

export function createGame(config: GameConfig): GameState {
  switch (config.type) {
    case 'match':
      return { type: config.type, state: createX01Match(config) };
    case 'casual':
      return { type: config.type, state: createCasualMatch(config) };
    case 'practice':
      switch (config.practiceMode) {
        case 'solo_501':
          return { type: config.type, practiceMode: config.practiceMode, state: createSolo501(config) };
        case 'free_run':
          return { type: config.type, practiceMode: config.practiceMode, state: createFreeRun(config) };
        case 'checkouts':
          return { type: config.type, practiceMode: config.practiceMode, state: createCheckouts(config) };
        case 'sniper':
          return { type: config.type, practiceMode: config.practiceMode, state: createSniper(config) };
        case 'finisher':
          return { type: config.type, practiceMode: config.practiceMode, state: createFinisher(config) };
      }
  }
}

export function applyGameThrow(game: GameState, hit: Hit): ApplyResult<GameState> {
  switch (game.type) {
    case 'match': {
      const { state, events } = applyThrow(game.state, hit);
      return { state: { ...game, state }, events };
    }
    case 'casual': {
      const { state, events } = applyCasualThrow(game.state, hit);
      return { state: { ...game, state }, events };
    }
    case 'practice':
      switch (game.practiceMode) {
        case 'solo_501': {
          const { state, events } = applySolo501Throw(game.state, hit);
          return { state: { ...game, state }, events };
        }
        case 'free_run': {
          const { state, events } = applyFreeRunThrow(game.state, hit);
          return { state: { ...game, state }, events };
        }
        case 'checkouts':
          throw wrongMode('Checkout practice takes attempts, not throws');
        case 'sniper':
          throw wrongMode('Sniper practice takes hit or miss darts, not throws');
        case 'finisher':
          throw wrongMode('Finisher practice takes attempts, not throws');
      }
  }
}

export function applyGameCheckoutAttempt(game: GameState, success: boolean, tripleMiss = false): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'checkouts') {
    throw wrongMode('Only checkout practice takes attempts');
  }
  const { state, events } = applyCheckoutAttempt(game.state, success, tripleMiss);
  return { state: { ...game, state }, events };
}

export function applyGameCheckoutSkip(game: GameState): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'checkouts') {
    throw wrongMode('Only checkout practice takes skips');
  }
  const { state, events } = applyCheckoutSkip(game.state);
  return { state: { ...game, state }, events };
}

export function applyGameSniperDart(game: GameState, hit: boolean, tripleMiss = false): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'sniper') {
    throw wrongMode('Only sniper practice takes hit or miss darts');
  }
  const { state, events } = applySniperDart(game.state, hit, tripleMiss);
  return { state: { ...game, state }, events };
}

export function applyGameSniperSkip(game: GameState): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'sniper') {
    throw wrongMode('Only sniper practice takes field skips');
  }
  const { state, events } = applySniperSkip(game.state);
  return { state: { ...game, state }, events };
}

export function applyGameSniperReorderPlayers(game: GameState, playerIds: readonly string[]): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'sniper') {
    throw wrongMode('Only sniper practice takes a player order');
  }
  const { state, events } = applySniperReorderPlayers(game.state, playerIds);
  return { state: { ...game, state }, events };
}

export function applyGameSniperReorderTargets(game: GameState, targets: readonly SniperTarget[]): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'sniper') {
    throw wrongMode('Only sniper practice takes a field order');
  }
  const { state, events } = applySniperReorderTargets(game.state, targets);
  return { state: { ...game, state }, events };
}

export function applyGameFinisherAttempt(game: GameState, success: boolean): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'finisher') {
    throw wrongMode('Only finisher practice takes finisher attempts');
  }
  const { state, events } = applyFinisherAttempt(game.state, success);
  return { state: { ...game, state }, events };
}

export function applyGameFinisherSkip(game: GameState): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'finisher') {
    throw wrongMode('Only finisher practice takes finisher skips');
  }
  const { state, events } = applyFinisherSkip(game.state);
  return { state: { ...game, state }, events };
}

export function applyGameFinisherReorderPlayers(game: GameState, playerIds: readonly string[]): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'finisher') {
    throw wrongMode('Only finisher practice takes a finisher player order');
  }
  const { state, events } = applyFinisherReorderPlayers(game.state, playerIds);
  return { state: { ...game, state }, events };
}

export function applyGameFinisherReorderTargets(game: GameState, targets: readonly FinisherTarget[]): ApplyResult<GameState> {
  if (game.type !== 'practice' || game.practiceMode !== 'finisher') {
    throw wrongMode('Only finisher practice takes a checkout order');
  }
  const { state, events } = applyFinisherReorderTargets(game.state, targets);
  return { state: { ...game, state }, events };
}

// Trening checkoutów odtwarza się z prób i pominięć, Snajper z rzutek (trafienie albo pudło), pominięć pól i zmian
// kolejności, Finisher z prób, pominięć i zmian kolejności, każdy inny tryb z trafień.
export function replayGame(
  config: GameConfig,
  hits: readonly Hit[],
  checkoutSteps: readonly CheckoutStep[] = [],
  sniperSteps: readonly SniperStep[] = [],
  finisherSteps: readonly FinisherStep[] = [],
): ApplyResult<GameState> {
  const checkouts = config.type === 'practice' && config.practiceMode === 'checkouts';
  const sniper = config.type === 'practice' && config.practiceMode === 'sniper';
  const finisher = config.type === 'practice' && config.practiceMode === 'finisher';
  if (finisher && hits.length > 0) {
    throw wrongMode('Finisher practice takes attempts, not throws');
  }
  if (!finisher && finisherSteps.length > 0) {
    throw wrongMode('Only finisher practice takes finisher steps');
  }
  if (sniper && hits.length > 0) {
    throw wrongMode('Sniper practice takes hit or miss darts, not throws');
  }
  if (!sniper && sniperSteps.length > 0) {
    throw wrongMode('Only sniper practice takes hit or miss darts and skips');
  }
  if (checkouts && hits.length > 0) {
    throw wrongMode('Checkout practice takes attempts, not throws');
  }
  if (!checkouts && checkoutSteps.length > 0) {
    throw wrongMode('Only checkout practice takes attempts and skips');
  }
  switch (config.type) {
    case 'match': {
      const { state, events } = replayX01Match(config, hits);
      return { state: { type: config.type, state }, events };
    }
    case 'casual': {
      const { state, events } = replayCasualMatch(config, hits);
      return { state: { type: config.type, state }, events };
    }
    case 'practice':
      switch (config.practiceMode) {
        case 'solo_501': {
          const { state, events } = replaySolo501(config, hits);
          return { state: { type: config.type, practiceMode: config.practiceMode, state }, events };
        }
        case 'free_run': {
          const { state, events } = replayFreeRun(config, hits);
          return { state: { type: config.type, practiceMode: config.practiceMode, state }, events };
        }
        case 'checkouts': {
          const { state, events } = replayCheckouts(config, checkoutSteps);
          return { state: { type: config.type, practiceMode: config.practiceMode, state }, events };
        }
        case 'sniper': {
          const { state, events } = replaySniper(config, sniperSteps);
          return { state: { type: config.type, practiceMode: config.practiceMode, state }, events };
        }
        case 'finisher': {
          const { state, events } = replayFinisher(config, finisherSteps);
          return { state: { type: config.type, practiceMode: config.practiceMode, state }, events };
        }
      }
  }
}

export function isGameFinished(game: GameState): boolean {
  switch (game.type) {
    case 'match':
      return game.state.winnerIndex !== null;
    case 'casual':
      return game.state.finished;
    case 'practice':
      switch (game.practiceMode) {
        case 'solo_501':
        case 'sniper':
        case 'finisher':
          return game.state.finished;
        case 'free_run':
        case 'checkouts':
          return false;
      }
  }
}

export function countsToStats(config: GameConfig): boolean {
  switch (config.type) {
    case 'match':
    case 'casual':
      return true;
    case 'practice':
      switch (config.practiceMode) {
        case 'solo_501':
          return true;
        case 'free_run':
        case 'checkouts':
        case 'sniper':
        case 'finisher':
          return false;
      }
  }
}

// Kolejka rzucającego w bieżącym legu, liczona od 1. W Solo 501 jest jeden gracz i jeden leg, więc turnIndex to już licznik jego tur.
export function currentRound(game: GameState): number | null {
  if (isGameFinished(game)) {
    return null;
  }
  switch (game.type) {
    case 'match':
      return game.state.turnsInLeg[game.state.currentPlayerIndex] + 1;
    case 'casual':
      return (game.state.turnsInLeg[game.state.currentPlayerIndex] ?? 0) + 1;
    case 'practice':
      switch (game.practiceMode) {
        case 'solo_501':
          return game.state.turnIndex + 1;
        case 'free_run':
        case 'checkouts':
        case 'sniper':
        case 'finisher':
          return null;
      }
  }
}

// Po wygranym legu licznik 1v1 zaczyna od zera, a po wygranym meczu zostają rzutki ostatniego lega.
export function dartsInCurrentLeg(game: GameState): number {
  switch (game.type) {
    case 'match':
    case 'casual':
      return game.state.dartsThrownInLeg.reduce((sum, darts) => sum + darts, 0);
    case 'practice':
      switch (game.practiceMode) {
        case 'solo_501':
        case 'free_run':
          return game.state.dartsThrown;
        case 'checkouts':
        case 'sniper':
        case 'finisher':
          return 0;
      }
  }
}

// Rzutki otwartej tury. Trening checkoutów i Finisher nie mają rzutek, a Snajper zna tylko trafienie albo pudło.
export function openTurnDarts(game: GameState): readonly Hit[] {
  switch (game.type) {
    case 'match':
    case 'casual':
      return game.state.currentDarts;
    case 'practice':
      switch (game.practiceMode) {
        case 'solo_501':
        case 'free_run':
          return game.state.currentDarts;
        case 'checkouts':
        case 'sniper':
        case 'finisher':
          return [];
      }
  }
}
