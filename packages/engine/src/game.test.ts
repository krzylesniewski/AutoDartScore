import type { Hit } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import {
  applyGameCheckoutAttempt,
  applyGameCheckoutSkip,
  applyGameFinisherAttempt,
  applyGameFinisherReorderPlayers,
  applyGameFinisherReorderTargets,
  applyGameFinisherSkip,
  applyGameSniperDart,
  applyGameSniperReorderPlayers,
  applyGameSniperReorderTargets,
  applyGameSniperSkip,
  applyGameThrow,
  checkoutTarget,
  countsToStats,
  createCasualMatch,
  createCheckouts,
  createFinisher,
  createFreeRun,
  createGame,
  createSniper,
  createSolo501,
  createX01Match,
  currentRound,
  dartsInCurrentLeg,
  EngineError,
  isGameFinished,
  openTurnDarts,
  replayCasualMatch,
  replayCheckouts,
  replayFinisher,
  replayFreeRun,
  replayGame,
  replaySniper,
  replaySolo501,
  replayX01Match,
  type CheckoutStep,
  type FinisherStep,
  type GameConfig,
  type GameState,
  type SniperStep,
} from './index.js';

const S = (n: number): Hit => ({ segment: n, multiplier: 1 });
const D = (n: number): Hit => ({ segment: n, multiplier: 2 });
const T = (n: number): Hit => ({ segment: n, multiplier: 3 });
const MISS: Hit = { segment: 0, multiplier: 0 };

const matchConfig = {
  type: 'match',
  playerIds: ['anna', 'bartek'],
  startingScore: 301,
  legsToWin: 1,
  firstPlayerIndex: 0,
} satisfies GameConfig;
const casualConfig = { type: 'casual', playerIds: ['anna', 'bartek'], startingScore: 301, firstPlayerIndex: 0 } satisfies GameConfig;
const solo501Config = { type: 'practice', practiceMode: 'solo_501', playerId: 'anna' } satisfies GameConfig;
const freeRunConfig = { type: 'practice', practiceMode: 'free_run', playerId: 'anna' } satisfies GameConfig;
const checkoutsConfig = {
  type: 'practice',
  practiceMode: 'checkouts',
  playerId: 'anna',
  range: '2-50',
  seed: 7,
  rule: 'repeat_on_miss',
} satisfies GameConfig;
const attempt = (success: boolean): CheckoutStep => ({ type: 'attempt', success });
const skip: CheckoutStep = { type: 'skip' };
const sniperConfig = {
  type: 'practice',
  practiceMode: 'sniper',
  playerIds: ['anna', 'bartek'],
  targets: [
    { segment: 20, multiplier: 2 },
    { segment: 6, multiplier: 2 },
  ],
} satisfies GameConfig;
const dart = (hit: boolean): SniperStep => ({ type: 'dart', hit });
const sniperSkip: SniperStep = { type: 'skip' };
// anna trafia D20 drugą rzutką, bartek pomija, potem oboje trafiają D6 pierwszą rzutką.
const sniperGame = [dart(false), dart(true), sniperSkip, dart(true), dart(true)];

const finisherConfig = {
  type: 'practice',
  practiceMode: 'finisher',
  playerIds: ['anna', 'bartek'],
  targets: [40, 121],
} satisfies GameConfig;
const finisherAttempt = (success: boolean): FinisherStep => ({ type: 'attempt', success });
const finisherSkip: FinisherStep = { type: 'skip' };
// anna zamyka 40 w drugiej próbie, bartek pomija, potem oboje zamykają 121 w pierwszej próbie.
const finisherGame = [finisherAttempt(false), finisherAttempt(true), finisherSkip, finisherAttempt(true), finisherAttempt(true)];

// anna kończy leg 301 w drugiej turze (180, potem 121), bartek pudłuje.
const leg301 = [T(20), T(20), T(20), MISS, MISS, MISS, T(20), T(17), D(5)];
const nineDarter = [T(20), T(20), T(20), T(20), T(20), T(20), T(20), T(19), D(12)];

function expectEngineError(fn: () => unknown, code: EngineError['code']) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(EngineError);
    expect((error as EngineError).code).toBe(code);
    return;
  }
  throw new Error(`Expected EngineError ${code}`);
}

function throwAll(game: GameState, hits: readonly Hit[]) {
  let current = game;
  const events = [];
  for (const hit of hits) {
    const result = applyGameThrow(current, hit);
    current = result.state;
    events.push(...result.events);
  }
  return { state: current, events };
}

describe('countsToStats', () => {
  it.each([
    ['match', matchConfig, true],
    ['casual', casualConfig, true],
    ['solo_501', solo501Config, true],
    ['free_run', freeRunConfig, false],
    ['checkouts', checkoutsConfig, false],
    ['sniper', sniperConfig, false],
    ['finisher', finisherConfig, false],
  ])('%s counts to stats: %s', (_name, config: GameConfig, expected) => {
    expect(countsToStats(config)).toBe(expected);
  });
});

describe('createGame', () => {
  it('wraps the state from the mode created with the same config object', () => {
    expect(createGame(matchConfig)).toEqual({ type: 'match', state: createX01Match(matchConfig) });
    expect(createGame(casualConfig)).toEqual({ type: 'casual', state: createCasualMatch(casualConfig) });
    expect(createGame(solo501Config)).toEqual({ type: 'practice', practiceMode: 'solo_501', state: createSolo501(solo501Config) });
    expect(createGame(freeRunConfig)).toEqual({ type: 'practice', practiceMode: 'free_run', state: createFreeRun(freeRunConfig) });
    expect(createGame(checkoutsConfig)).toEqual({ type: 'practice', practiceMode: 'checkouts', state: createCheckouts(checkoutsConfig) });
    expect(createGame(sniperConfig)).toEqual({ type: 'practice', practiceMode: 'sniper', state: createSniper(sniperConfig) });
    expect(createGame(finisherConfig)).toEqual({ type: 'practice', practiceMode: 'finisher', state: createFinisher(finisherConfig) });
  });

  it('keeps the full config in the mode state', () => {
    expect(createGame(casualConfig).state.config).toBe(casualConfig);
    expect(createGame(freeRunConfig).state.config).toBe(freeRunConfig);
    expect(createGame(sniperConfig).state.config).toBe(sniperConfig);
    expect(createGame(finisherConfig).state.config).toBe(finisherConfig);
  });
});

describe('replayGame', () => {
  it('gives the same state and events as the mode replay', () => {
    const match = replayX01Match(matchConfig, leg301);
    expect(replayGame(matchConfig, leg301)).toEqual({ state: { type: 'match', state: match.state }, events: match.events });

    const casual = replayCasualMatch(casualConfig, leg301);
    expect(replayGame(casualConfig, leg301)).toEqual({ state: { type: 'casual', state: casual.state }, events: casual.events });

    const solo = replaySolo501(solo501Config, nineDarter);
    expect(replayGame(solo501Config, nineDarter)).toEqual({
      state: { type: 'practice', practiceMode: 'solo_501', state: solo.state },
      events: solo.events,
    });

    const freeRun = replayFreeRun(freeRunConfig, nineDarter);
    expect(replayGame(freeRunConfig, nineDarter)).toEqual({
      state: { type: 'practice', practiceMode: 'free_run', state: freeRun.state },
      events: freeRun.events,
    });

    const steps = [attempt(true), skip, attempt(false), attempt(true)];
    const checkouts = replayCheckouts(checkoutsConfig, steps);
    expect(replayGame(checkoutsConfig, [], steps)).toEqual({
      state: { type: 'practice', practiceMode: 'checkouts', state: checkouts.state },
      events: checkouts.events,
    });

    const sniper = replaySniper(sniperConfig, sniperGame);
    expect(replayGame(sniperConfig, [], [], sniperGame)).toEqual({
      state: { type: 'practice', practiceMode: 'sniper', state: sniper.state },
      events: sniper.events,
    });

    const finisher = replayFinisher(finisherConfig, finisherGame);
    expect(replayGame(finisherConfig, [], [], [], finisherGame)).toEqual({
      state: { type: 'practice', practiceMode: 'finisher', state: finisher.state },
      events: finisher.events,
    });
  });

  it('rejects throws, checkout steps and sniper steps in finisher practice', () => {
    expectEngineError(() => replayGame(finisherConfig, [T(20)]), 'wrong_mode');
    expectEngineError(() => replayGame(finisherConfig, [T(20)], [], [], finisherGame), 'wrong_mode');
    expectEngineError(() => replayGame(finisherConfig, [], [attempt(true)]), 'wrong_mode');
    expectEngineError(() => replayGame(finisherConfig, [], [skip]), 'wrong_mode');
    expectEngineError(() => replayGame(finisherConfig, [], [], [dart(true)]), 'wrong_mode');
    expectEngineError(() => replayGame(finisherConfig, [], [], [sniperSkip]), 'wrong_mode');
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
    ['checkouts', checkoutsConfig],
    ['sniper', sniperConfig],
  ])('rejects finisher steps in %s', (_name, config: GameConfig) => {
    expectEngineError(() => replayGame(config, [], [], [], [finisherAttempt(true)]), 'wrong_mode');
    expectEngineError(() => replayGame(config, [], [], [], [finisherSkip]), 'wrong_mode');
    expect(replayGame(config, [], [], [], [])).toEqual(replayGame(config, []));
  });

  it('rejects throws in sniper practice', () => {
    expectEngineError(() => replayGame(sniperConfig, [T(20)]), 'wrong_mode');
    expectEngineError(() => replayGame(sniperConfig, [T(20)], [], sniperGame), 'wrong_mode');
  });

  it('rejects checkout steps in sniper practice', () => {
    expectEngineError(() => replayGame(sniperConfig, [], [attempt(true)]), 'wrong_mode');
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
    ['checkouts', checkoutsConfig],
  ])('rejects sniper darts and skips in %s', (_name, config: GameConfig) => {
    expectEngineError(() => replayGame(config, [], [], [dart(true)]), 'wrong_mode');
    expectEngineError(() => replayGame(config, [], [], [sniperSkip]), 'wrong_mode');
    expect(replayGame(config, [], [], [])).toEqual(replayGame(config, []));
  });

  it('rejects throws in checkout practice', () => {
    expectEngineError(() => replayGame(checkoutsConfig, [T(20)]), 'wrong_mode');
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
  ])('rejects checkout attempts and skips in %s', (_name, config: GameConfig) => {
    expectEngineError(() => replayGame(config, [], [attempt(true)]), 'wrong_mode');
    expectEngineError(() => replayGame(config, [], [skip]), 'wrong_mode');
    expect(replayGame(config, [], [])).toEqual(replayGame(config, []));
  });
});

describe('applyGameCheckoutAttempt', () => {
  it('keeps the checkouts wrapper and matches the replay', () => {
    let game = createGame(checkoutsConfig);
    for (const success of [false, true]) {
      const result = applyGameCheckoutAttempt(game, success);
      expect(result.events).toEqual([]);
      game = result.state;
    }
    expect(game).toMatchObject({ type: 'practice', practiceMode: 'checkouts' });
    expect(game).toEqual(replayGame(checkoutsConfig, [], [attempt(false), attempt(true)]).state);
    expect(game.state).toMatchObject({ target: checkoutTarget(7, '2-50', 1), draws: 1 });
  });

  it('passes a triple miss on and matches the replay', () => {
    const start = createGame(checkoutsConfig);
    const plain = applyGameCheckoutAttempt(start, false);
    const triple = applyGameCheckoutAttempt(start, false, true);
    expect(triple.state).toEqual(plain.state);
    expect(triple.events).toEqual([{ type: 'checkout_triple_miss', playerId: 'anna' }]);
    expect(replayGame(checkoutsConfig, [], [{ type: 'attempt', success: false, tripleMiss: true }])).toEqual(triple);
  });

  it('rejects a successful triple miss with invalid_hit', () => {
    expectEngineError(() => applyGameCheckoutAttempt(createGame(checkoutsConfig), true, true), 'invalid_hit');
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
  ])('rejects an attempt in %s', (_name, config: GameConfig) => {
    expectEngineError(() => applyGameCheckoutAttempt(createGame(config), true), 'wrong_mode');
  });
});

describe('applyGameCheckoutSkip', () => {
  it('keeps the checkouts wrapper, draws a new target and matches the replay', () => {
    const start = createGame(checkoutsConfig);
    const { state: game, events } = applyGameCheckoutSkip(start);
    expect(events).toEqual([]);
    expect(game).toMatchObject({ type: 'practice', practiceMode: 'checkouts' });
    expect(game).toEqual(replayGame(checkoutsConfig, [], [skip]).state);
    expect(game.state).toMatchObject({ target: checkoutTarget(7, '2-50', 1), draws: 1, skips: 1, attempts: [] });
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
  ])('rejects a skip in %s', (_name, config: GameConfig) => {
    expectEngineError(() => applyGameCheckoutSkip(createGame(config)), 'wrong_mode');
  });
});

describe('applyGameSniperDart and applyGameSniperSkip', () => {
  it('keep the sniper wrapper and match the replay without the first field announcement', () => {
    let game = createGame(sniperConfig);
    const events = [];
    for (const step of sniperGame) {
      const result = step.type === 'dart' ? applyGameSniperDart(game, step.hit) : applyGameSniperSkip(game);
      expect(result.state).toMatchObject({ type: 'practice', practiceMode: 'sniper' });
      game = result.state;
      events.push(...result.events);
    }
    const replay = replayGame(sniperConfig, [], [], sniperGame);
    expect(game).toEqual(replay.state);
    expect(events).toEqual(replay.events.slice(1));
    expect(replay.events[0]).toEqual({ type: 'sniper_target_started', targetIndex: 0, target: { segment: 20, multiplier: 2 } });
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
    ['checkouts', checkoutsConfig],
  ])('reject a dart and a skip in %s', (_name, config: GameConfig) => {
    expectEngineError(() => applyGameSniperDart(createGame(config), true), 'wrong_mode');
    expectEngineError(() => applyGameSniperSkip(createGame(config)), 'wrong_mode');
  });

  it('do not let checkout attempts and skips into sniper practice', () => {
    expectEngineError(() => applyGameCheckoutAttempt(createGame(sniperConfig), true), 'wrong_mode');
    expectEngineError(() => applyGameCheckoutSkip(createGame(sniperConfig)), 'wrong_mode');
  });
});

describe('applyGameSniperReorderPlayers and applyGameSniperReorderTargets', () => {
  it('keep the sniper wrapper and match the replay', () => {
    const playerIds = [...sniperConfig.playerIds].reverse();
    const targets = [...sniperConfig.targets].reverse();
    const players = applyGameSniperReorderPlayers(createGame(sniperConfig), playerIds);
    expect(players.events).toEqual([]);
    const reordered = applyGameSniperReorderTargets(players.state, targets);
    expect(reordered.state).toMatchObject({ type: 'practice', practiceMode: 'sniper', state: { playerIds, targets } });
    const steps: SniperStep[] = [
      { type: 'reorder_players', playerIds },
      { type: 'reorder_targets', targets },
    ];
    expect(reordered.state).toEqual(replayGame(sniperConfig, [], [], steps).state);
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
    ['checkouts', checkoutsConfig],
  ])('reject a reorder in %s', (_name, config: GameConfig) => {
    expectEngineError(() => applyGameSniperReorderPlayers(createGame(config), ['anna']), 'wrong_mode');
    expectEngineError(() => applyGameSniperReorderTargets(createGame(config), [{ segment: 20, multiplier: 2 }]), 'wrong_mode');
  });
});

describe('applyGameFinisher functions', () => {
  it('keep the finisher wrapper and match the replay without the first checkout announcement', () => {
    let game = createGame(finisherConfig);
    const events = [];
    for (const step of finisherGame) {
      const result = step.type === 'attempt' ? applyGameFinisherAttempt(game, step.success) : applyGameFinisherSkip(game);
      expect(result.state).toMatchObject({ type: 'practice', practiceMode: 'finisher' });
      game = result.state;
      events.push(...result.events);
    }
    const replay = replayGame(finisherConfig, [], [], [], finisherGame);
    expect(game).toEqual(replay.state);
    expect(events).toEqual(replay.events.slice(1));
    expect(replay.events[0]).toEqual({ type: 'finisher_target_started', targetIndex: 0, target: 40 });
  });

  it('reorder players and checkouts and match the replay', () => {
    const playerIds = ['bartek', 'anna'];
    const targets = [121, 40];
    const reordered = applyGameFinisherReorderTargets(
      applyGameFinisherReorderPlayers(createGame(finisherConfig), playerIds).state,
      targets,
    );
    expect(reordered.state).toMatchObject({ type: 'practice', practiceMode: 'finisher', state: { playerIds, targets } });
    const steps: FinisherStep[] = [
      { type: 'reorder_players', playerIds },
      { type: 'reorder_targets', targets },
    ];
    expect(reordered.state).toEqual(replayGame(finisherConfig, [], [], [], steps).state);
  });

  it.each([
    ['match', matchConfig],
    ['casual', casualConfig],
    ['solo_501', solo501Config],
    ['free_run', freeRunConfig],
    ['checkouts', checkoutsConfig],
    ['sniper', sniperConfig],
  ])('reject every step in %s', (_name, config: GameConfig) => {
    const game = createGame(config);
    expectEngineError(() => applyGameFinisherAttempt(game, true), 'wrong_mode');
    expectEngineError(() => applyGameFinisherSkip(game), 'wrong_mode');
    expectEngineError(() => applyGameFinisherReorderPlayers(game, ['bartek', 'anna']), 'wrong_mode');
    expectEngineError(() => applyGameFinisherReorderTargets(game, [121, 40]), 'wrong_mode');
  });

  it('do not let steps of the other modes into finisher practice', () => {
    const game = createGame(finisherConfig);
    expectEngineError(() => applyGameThrow(game, T(20)), 'wrong_mode');
    expectEngineError(() => applyGameCheckoutAttempt(game, true), 'wrong_mode');
    expectEngineError(() => applyGameCheckoutSkip(game), 'wrong_mode');
    expectEngineError(() => applyGameSniperDart(game, true), 'wrong_mode');
    expectEngineError(() => applyGameSniperSkip(game), 'wrong_mode');
    expectEngineError(() => applyGameSniperReorderPlayers(game, ['bartek', 'anna']), 'wrong_mode');
    expectEngineError(() => applyGameSniperReorderTargets(game, [...sniperConfig.targets].reverse()), 'wrong_mode');
  });

  it('give a finisher game no round, darts or open turn and end it after the last player', () => {
    const open = replayGame(finisherConfig, [], [], [], finisherGame.slice(0, -1)).state;
    const finished = replayGame(finisherConfig, [], [], [], finisherGame).state;
    expect(isGameFinished(open)).toBe(false);
    expect(isGameFinished(finished)).toBe(true);
    for (const game of [createGame(finisherConfig), open, finished]) {
      expect(currentRound(game)).toBeNull();
      expect(dartsInCurrentLeg(game)).toBe(0);
      expect(openTurnDarts(game)).toEqual([]);
    }
  });
});

describe('applyGameThrow', () => {
  it.each([
    ['match', matchConfig, { type: 'match' }],
    ['casual', casualConfig, { type: 'casual' }],
    ['solo_501', solo501Config, { type: 'practice', practiceMode: 'solo_501' }],
    ['free_run', freeRunConfig, { type: 'practice', practiceMode: 'free_run' }],
  ])('keeps the %s wrapper and matches the replay', (_name, config: GameConfig, wrapper) => {
    const hits = [T(20), S(5), MISS, T(19)];
    const stepwise = throwAll(createGame(config), hits);
    expect(stepwise.state).toMatchObject(wrapper);
    expect(stepwise).toEqual(replayGame(config, hits));
  });

  it('rejects a throw in checkout practice', () => {
    expectEngineError(() => applyGameThrow(createGame(checkoutsConfig), T(20)), 'wrong_mode');
  });

  it('rejects a throw in sniper practice', () => {
    expectEngineError(() => applyGameThrow(createGame(sniperConfig), T(20)), 'wrong_mode');
  });
});

describe('isGameFinished', () => {
  it('ends a match at match_won', () => {
    expect(isGameFinished(replayGame(matchConfig, leg301.slice(0, -1)).state)).toBe(false);
    expect(isGameFinished(replayGame(matchConfig, leg301).state)).toBe(true);
  });

  it('ends a casual game when the placements are complete', () => {
    expect(isGameFinished(replayGame(casualConfig, leg301.slice(0, -1)).state)).toBe(false);
    expect(isGameFinished(replayGame(casualConfig, leg301).state)).toBe(true);
  });

  it('ends Solo 501 at the checkout', () => {
    expect(isGameFinished(replayGame(solo501Config, nineDarter.slice(0, -1)).state)).toBe(false);
    expect(isGameFinished(replayGame(solo501Config, nineDarter).state)).toBe(true);
  });

  it('never ends Free run', () => {
    expect(isGameFinished(createGame(freeRunConfig))).toBe(false);
    expect(isGameFinished(replayGame(freeRunConfig, nineDarter).state)).toBe(false);
  });

  it('never ends checkout practice', () => {
    expect(isGameFinished(createGame(checkoutsConfig))).toBe(false);
    expect(
      isGameFinished(
        replayGame(
          checkoutsConfig,
          [],
          Array.from({ length: 50 }, () => attempt(true)),
        ).state,
      ),
    ).toBe(false);
  });

  it('ends sniper practice after the last player in the last field', () => {
    expect(isGameFinished(createGame(sniperConfig))).toBe(false);
    expect(isGameFinished(replayGame(sniperConfig, [], [], sniperGame.slice(0, -1)).state)).toBe(false);
    expect(isGameFinished(replayGame(sniperConfig, [], [], sniperGame).state)).toBe(true);
  });
});

describe('currentRound', () => {
  it('is null in Free run', () => {
    expect(currentRound(createGame(freeRunConfig))).toBeNull();
    expect(currentRound(replayGame(freeRunConfig, nineDarter).state)).toBeNull();
  });

  it('is null in checkout practice', () => {
    expect(currentRound(createGame(checkoutsConfig))).toBeNull();
    expect(currentRound(replayGame(checkoutsConfig, [], [attempt(true), skip, attempt(false)]).state)).toBeNull();
  });

  it('is null in sniper practice', () => {
    expect(currentRound(createGame(sniperConfig))).toBeNull();
    expect(currentRound(replayGame(sniperConfig, [], [], sniperGame.slice(0, 2)).state)).toBeNull();
  });

  it.each([
    ['match', matchConfig, leg301, 2],
    ['casual', casualConfig, leg301, 2],
    ['solo_501', solo501Config, nineDarter, 3],
  ])('is null once a %s game is finished', (_name, config: GameConfig, hits, lastRound) => {
    expect(currentRound(replayGame(config, hits.slice(0, -1)).state)).toBe(lastRound);
    expect(currentRound(replayGame(config, hits).state)).toBeNull();
  });
});

describe('dartsInCurrentLeg', () => {
  it('sums both players in a 1v1 and starts at 0 after a leg is won', () => {
    const bestOf3 = { ...matchConfig, legsToWin: 2 } satisfies GameConfig;
    expect(dartsInCurrentLeg(createGame(bestOf3))).toBe(0);
    expect(dartsInCurrentLeg(replayGame(bestOf3, leg301.slice(0, -1)).state)).toBe(8);
    expect(dartsInCurrentLeg(replayGame(bestOf3, leg301).state)).toBe(0);
    expect(dartsInCurrentLeg(replayGame(bestOf3, [...leg301, MISS]).state)).toBe(1);
  });

  it('keeps the darts of the last leg in a finished 1v1', () => {
    const finished = replayGame(matchConfig, leg301).state;
    expect(isGameFinished(finished)).toBe(true);
    expect(dartsInCurrentLeg(finished)).toBe(9);
  });

  it('sums every player in a casual game, also after it is finished', () => {
    expect(dartsInCurrentLeg(createGame(casualConfig))).toBe(0);
    expect(dartsInCurrentLeg(replayGame(casualConfig, leg301.slice(0, 4)).state)).toBe(4);
    expect(dartsInCurrentLeg(replayGame(casualConfig, leg301).state)).toBe(9);
  });

  it('counts the darts of a practice session', () => {
    expect(dartsInCurrentLeg(createGame(solo501Config))).toBe(0);
    expect(dartsInCurrentLeg(replayGame(solo501Config, nineDarter).state)).toBe(9);
    expect(dartsInCurrentLeg(replayGame(freeRunConfig, nineDarter.slice(0, 4)).state)).toBe(4);
  });

  it('is 0 in checkout practice', () => {
    expect(dartsInCurrentLeg(createGame(checkoutsConfig))).toBe(0);
    expect(dartsInCurrentLeg(replayGame(checkoutsConfig, [], [attempt(true), attempt(false), skip, attempt(true)]).state)).toBe(0);
  });

  it('is 0 in sniper practice', () => {
    expect(dartsInCurrentLeg(createGame(sniperConfig))).toBe(0);
    expect(dartsInCurrentLeg(replayGame(sniperConfig, [], [], sniperGame.slice(0, 2)).state)).toBe(0);
  });
});

describe('openTurnDarts', () => {
  it('gives the darts of the open turn in every mode with throws', () => {
    expect(openTurnDarts(createGame(matchConfig))).toEqual([]);
    expect(openTurnDarts(replayGame(matchConfig, [T(20), S(5)]).state)).toEqual([T(20), S(5)]);
    expect(openTurnDarts(replayGame(matchConfig, [T(20), S(5), S(1)]).state)).toEqual([]);
    expect(openTurnDarts(replayGame(casualConfig, [T(20)]).state)).toEqual([T(20)]);
    expect(openTurnDarts(replayGame(solo501Config, [T(20), T(20), T(20), MISS]).state)).toEqual([MISS]);
    expect(openTurnDarts(replayGame(freeRunConfig, [S(1), S(2), S(3), S(4), S(5)]).state)).toEqual([S(4), S(5)]);
  });

  it('is empty after a checkout and in checkout practice', () => {
    expect(openTurnDarts(replayGame(matchConfig, leg301).state)).toEqual([]);
    expect(openTurnDarts(replayGame(solo501Config, nineDarter).state)).toEqual([]);
    expect(openTurnDarts(replayGame(checkoutsConfig, [], [attempt(true)]).state)).toEqual([]);
  });

  it('is empty in sniper practice', () => {
    expect(openTurnDarts(createGame(sniperConfig))).toEqual([]);
    expect(openTurnDarts(replayGame(sniperConfig, [], [], [dart(false)]).state)).toEqual([]);
  });
});
