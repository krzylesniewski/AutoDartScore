import type { DomainEvent } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import {
  applyFinisherAttempt,
  applyFinisherReorderPlayers,
  applyFinisherReorderTargets,
  applyFinisherSkip,
  createFinisher,
  EngineError,
  finisherMovablePlayers,
  finisherMovableTargets,
  finisherRanking,
  replayFinisher,
  type FinisherConfig,
  type FinisherState,
  type FinisherStep,
} from './index.js';

const solo: FinisherConfig = { playerIds: ['anna'], targets: [40, 121] };
const duo: FinisherConfig = { playerIds: ['anna', 'bartek'], targets: [40, 121] };
const trio: FinisherConfig = { playerIds: ['anna', 'bartek', 'celina'], targets: [40, 121, 170] };
const six: FinisherConfig = { playerIds: ['anna', 'bartek', 'celina', 'darek', 'ela', 'filip'], targets: [40, 121] };

const CLOSE: FinisherStep = { type: 'attempt', success: true };
const FAIL: FinisherStep = { type: 'attempt', success: false };
const SKIP: FinisherStep = { type: 'skip' };
const players = (playerIds: string[]): FinisherStep => ({ type: 'reorder_players', playerIds });
const targets = (list: number[]): FinisherStep => ({ type: 'reorder_targets', targets: list });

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

function applyStep(state: FinisherState, step: FinisherStep) {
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

function stepAll(state: FinisherState, steps: readonly FinisherStep[]) {
  let current = state;
  const events: DomainEvent[] = [];
  for (const step of steps) {
    const result = applyStep(current, step);
    current = result.state;
    events.push(...result.events);
  }
  return { state: current, events };
}

// Zamknięcie po n nieudanych próbach: wynik checkoutu n + 1.
function closeAfter(failures: number): FinisherStep[] {
  return [...Array<FinisherStep>(failures).fill(FAIL), CLOSE];
}

function skipAfter(failures: number): FinisherStep[] {
  return [...Array<FinisherStep>(failures).fill(FAIL), SKIP];
}

describe('createFinisher', () => {
  it('starts at the first checkout with the first player', () => {
    const state = createFinisher(duo);
    expect(state).toEqual({
      config: duo,
      playerIds: ['anna', 'bartek'],
      targets: [40, 121],
      targetIndex: 0,
      playerIndex: 0,
      currentAttempts: 0,
      results: [[], []],
      finished: false,
      ranking: [],
    });
    expect(state.config).toBe(duo);
  });

  it.each<[string, FinisherConfig]>([
    ['0 players', { playerIds: [], targets: [40, 121] }],
    ['7 players', { playerIds: [...six.playerIds, 'gosia'], targets: [40, 121] }],
    ['a duplicate player id', { playerIds: ['anna', 'anna'], targets: [40, 121] }],
    ['an empty player id', { playerIds: ['anna', ''], targets: [40, 121] }],
    ['1 target', { playerIds: ['anna'], targets: [40] }],
    ['7 targets', { playerIds: ['anna'], targets: [2, 3, 4, 5, 6, 7, 8] }],
    ['a duplicate target', { playerIds: ['anna'], targets: [40, 121, 40] }],
    ['target 1', { playerIds: ['anna'], targets: [40, 1] }],
    ['target 171', { playerIds: ['anna'], targets: [40, 171] }],
    ['a fractional target', { playerIds: ['anna'], targets: [40, 2.5] }],
    ['a target that three darts cannot close', { playerIds: ['anna'], targets: [40, 169] }],
  ])('rejects %s', (_name, config) => {
    expectEngineError(() => createFinisher(config), 'invalid_config');
  });

  it('names the game and the limit in the error', () => {
    expect(() => createFinisher({ playerIds: [], targets: [40, 121] })).toThrow('Finisher practice takes 1 to 6 players: 0');
    expect(() => createFinisher({ playerIds: ['anna'], targets: [40, 169] })).toThrow('Invalid finisher target: 169');
  });

  it('accepts 6 players and 6 targets', () => {
    expect(createFinisher({ ...six, targets: [2, 40, 81, 100, 121, 170] }).results).toHaveLength(6);
  });
});

describe('applyFinisherAttempt', () => {
  it('gives a close in the first attempt the result 1 and passes to the next player', () => {
    const { state, events } = applyFinisherAttempt(createFinisher(duo), true);
    expect(state).toMatchObject({ targetIndex: 0, playerIndex: 1, currentAttempts: 0, results: [[{ closed: true, attempts: 1 }], []] });
    expect(events).toEqual([{ type: 'finisher_closed', playerId: 'anna', targetIndex: 0, attempts: 1 }]);
  });

  it('keeps the player on a failure and counts it in the result', () => {
    const failed = applyFinisherAttempt(createFinisher(duo), false);
    expect(failed.state).toMatchObject({ targetIndex: 0, playerIndex: 0, currentAttempts: 1, results: [[], []] });
    expect(failed.events).toEqual([{ type: 'finisher_failed', playerId: 'anna', targetIndex: 0, attempts: 1 }]);

    const { state, events } = stepAll(failed.state, [FAIL, CLOSE]);
    expect(state.results[0]).toEqual([{ closed: true, attempts: 3 }]);
    expect(events).toEqual([
      { type: 'finisher_failed', playerId: 'anna', targetIndex: 0, attempts: 2 },
      { type: 'finisher_closed', playerId: 'anna', targetIndex: 0, attempts: 3 },
    ]);
  });

  it('has no limit of attempts', () => {
    expect(stepAll(createFinisher(duo), closeAfter(200)).state.results[0]).toEqual([{ closed: true, attempts: 201 }]);
  });

  it('moves to the next checkout after the last player and announces it', () => {
    const { state, events } = stepAll(createFinisher(duo), [CLOSE, FAIL, CLOSE]);
    expect(state).toMatchObject({ targetIndex: 1, playerIndex: 0, currentAttempts: 0, finished: false, ranking: [] });
    expect(events.slice(-2)).toEqual([
      { type: 'finisher_closed', playerId: 'bartek', targetIndex: 0, attempts: 2 },
      { type: 'finisher_target_started', targetIndex: 1, target: 121 },
    ]);
  });
});

describe('applyFinisherSkip', () => {
  it('records 0 attempts for a skip as the first step', () => {
    const { state, events } = applyFinisherSkip(createFinisher(duo));
    expect(state).toMatchObject({ playerIndex: 1, results: [[{ closed: false, attempts: 0 }], []] });
    expect(events).toEqual([{ type: 'finisher_skipped', playerId: 'anna', targetIndex: 0, attempts: 0 }]);
  });

  it('records the failed attempts before the skip', () => {
    const { state, events } = stepAll(createFinisher(duo), skipAfter(3));
    expect(state).toMatchObject({ playerIndex: 1, currentAttempts: 0, results: [[{ closed: false, attempts: 3 }], []] });
    expect(events.at(-1)).toEqual({ type: 'finisher_skipped', playerId: 'anna', targetIndex: 0, attempts: 3 });
  });

  it('moves to the next checkout when the last player skips and ends the game at the last one', () => {
    const next = stepAll(createFinisher(duo), [CLOSE, SKIP]);
    expect(next.state).toMatchObject({ targetIndex: 1, playerIndex: 0 });
    expect(next.events.at(-1)).toEqual({ type: 'finisher_target_started', targetIndex: 1, target: 121 });

    const end = stepAll(next.state, [CLOSE, ...skipAfter(1)]);
    expect(end.state).toMatchObject({ finished: true, targetIndex: 1, playerIndex: 1, currentAttempts: 0 });
    expect(end.events.at(-1)).toEqual({
      type: 'finisher_finished',
      ranking: [
        { playerId: 'anna', place: 1, targetsClosed: 2, attempts: 2 },
        { playerId: 'bartek', place: 2, targetsClosed: 0, attempts: 1 },
      ],
    });
  });
});

describe('full games', () => {
  it('plays a game with 1 player', () => {
    const { state, events } = replayFinisher(solo, [...closeAfter(2), ...closeAfter(0)]);
    const ranking = [{ playerId: 'anna', place: 1, targetsClosed: 2, attempts: 4 }];
    expect(state).toEqual({
      config: solo,
      playerIds: ['anna'],
      targets: [40, 121],
      targetIndex: 1,
      playerIndex: 0,
      currentAttempts: 0,
      results: [
        [
          { closed: true, attempts: 3 },
          { closed: true, attempts: 1 },
        ],
      ],
      finished: true,
      ranking,
    });
    expect(events).toEqual([
      { type: 'finisher_target_started', targetIndex: 0, target: 40 },
      { type: 'finisher_failed', playerId: 'anna', targetIndex: 0, attempts: 1 },
      { type: 'finisher_failed', playerId: 'anna', targetIndex: 0, attempts: 2 },
      { type: 'finisher_closed', playerId: 'anna', targetIndex: 0, attempts: 3 },
      { type: 'finisher_target_started', targetIndex: 1, target: 121 },
      { type: 'finisher_closed', playerId: 'anna', targetIndex: 1, attempts: 1 },
      { type: 'finisher_finished', ranking },
    ]);
  });

  it('plays a game with 6 players in the same order at every checkout and gives places 1 to 6', () => {
    const round = [5, 4, 3, 2, 1, 0].flatMap(closeAfter);
    const { state, events } = replayFinisher(six, [...round, ...round]);
    const closers = events.flatMap((event) => (event.type === 'finisher_closed' ? [[event.targetIndex, event.playerId]] : []));
    expect(closers).toEqual([0, 1].flatMap((targetIndex) => six.playerIds.map((playerId) => [targetIndex, playerId])));
    expect(state).toMatchObject({ finished: true, targetIndex: 1, playerIndex: 5, currentAttempts: 0 });
    expect(state.ranking).toEqual(
      [...six.playerIds].reverse().map((playerId, index) => ({ playerId, place: index + 1, targetsClosed: 2, attempts: 2 * (index + 1) })),
    );
    expect(events.filter((event) => event.type === 'finisher_finished')).toEqual([{ type: 'finisher_finished', ranking: state.ranking }]);
  });

  it.each<[string, FinisherStep]>([
    ['a closed attempt', CLOSE],
    ['a failed attempt', FAIL],
    ['a skip', SKIP],
    ['a player reorder', players(['bartek', 'anna'])],
    ['a target reorder', targets([121, 40])],
  ])('rejects %s after the end with match_finished', (_name, step) => {
    const { state } = replayFinisher(duo, [CLOSE, CLOSE, CLOSE, CLOSE]);
    expect(state.finished).toBe(true);
    expectEngineError(() => applyStep(state, step), 'match_finished');
  });
});

describe('finisherRanking', () => {
  it('shares a place on a tie, skips the next place (1, 1, 3) and keeps tied players in playerIds order', () => {
    const results = [
      [{ closed: true, attempts: 4 }],
      [
        { closed: true, attempts: 1 },
        { closed: true, attempts: 2 },
      ],
      [
        { closed: true, attempts: 2 },
        { closed: true, attempts: 1 },
      ],
    ];
    expect(finisherRanking(trio.playerIds, results)).toEqual([
      { playerId: 'bartek', place: 1, targetsClosed: 2, attempts: 3 },
      { playerId: 'celina', place: 1, targetsClosed: 2, attempts: 3 },
      { playerId: 'anna', place: 3, targetsClosed: 1, attempts: 4 },
    ]);
  });

  it('ranks a player with a skip below a player with every checkout closed, even with fewer attempts', () => {
    const { state } = replayFinisher(duo, [...closeAfter(9), SKIP, ...closeAfter(9), CLOSE]);
    expect(state.ranking).toEqual([
      { playerId: 'anna', place: 1, targetsClosed: 2, attempts: 20 },
      { playerId: 'bartek', place: 2, targetsClosed: 1, attempts: 1 },
    ]);
  });

  it('counts the failed attempts of skipped checkouts', () => {
    const steps = [
      ...skipAfter(3),
      ...skipAfter(1),
      ...skipAfter(0),
      ...Array<FinisherStep>(3).fill(CLOSE),
      ...Array<FinisherStep>(3).fill(CLOSE),
    ];
    expect(replayFinisher(trio, steps).state.ranking).toEqual([
      { playerId: 'celina', place: 1, targetsClosed: 2, attempts: 2 },
      { playerId: 'bartek', place: 2, targetsClosed: 2, attempts: 3 },
      { playerId: 'anna', place: 3, targetsClosed: 2, attempts: 5 },
    ]);
  });

  it('counts a player without results as nothing yet', () => {
    expect(finisherRanking(duo.playerIds, [[{ closed: true, attempts: 2 }]])).toEqual([
      { playerId: 'anna', place: 1, targetsClosed: 1, attempts: 2 },
      { playerId: 'bartek', place: 2, targetsClosed: 0, attempts: 0 },
    ]);
  });
});

describe('applyFinisherReorderPlayers', () => {
  it('moves every player before the first attempt, without events', () => {
    const { state, events } = applyFinisherReorderPlayers(createFinisher(trio), ['celina', 'anna', 'bartek']);
    expect(events).toEqual([]);
    expect(state).toMatchObject({ playerIds: ['celina', 'anna', 'bartek'], playerIndex: 0 });
    expect(state.config).toBe(trio);
    expect(applyFinisherAttempt(state, true).events).toEqual([
      { type: 'finisher_closed', playerId: 'celina', targetIndex: 0, attempts: 1 },
    ]);
  });

  it('moves the results with the players', () => {
    const { state } = stepAll(createFinisher(trio), [CLOSE, ...closeAfter(1), SKIP, players(['bartek', 'celina', 'anna'])]);
    expect(state).toMatchObject({ targetIndex: 1, playerIndex: 0, playerIds: ['bartek', 'celina', 'anna'] });
    expect(state.results).toEqual([[{ closed: true, attempts: 2 }], [{ closed: false, attempts: 0 }], [{ closed: true, attempts: 1 }]]);
  });

  it('keeps the attempts of the current player when the players after them move', () => {
    const { state } = stepAll(createFinisher(trio), [FAIL, FAIL, players(['anna', 'celina', 'bartek'])]);
    expect(state).toMatchObject({ playerIndex: 0, currentAttempts: 2, playerIds: ['anna', 'celina', 'bartek'] });
  });

  it.each<[string, FinisherStep]>([
    ['closed', CLOSE],
    ['failed', FAIL],
    ['skipped with 0 attempts', SKIP],
  ])('rejects moving a player who %s', (_name, step) => {
    expectEngineError(() => stepAll(createFinisher(trio), [step, players(['bartek', 'anna', 'celina'])]), 'invalid_order');
  });

  it.each<[string, string[]]>([
    ['an unknown player', ['anna', 'bartek', 'zenon']],
    ['a duplicate player', ['anna', 'anna', 'bartek']],
    ['too few players', ['bartek', 'anna']],
    ['too many players', ['celina', 'bartek', 'anna', 'darek']],
    ['the unchanged order', ['anna', 'bartek', 'celina']],
  ])('rejects %s', (_name, order) => {
    expectEngineError(() => applyFinisherReorderPlayers(createFinisher(trio), order), 'invalid_order');
  });

  it('ranks tied players in the current order', () => {
    const { state } = replayFinisher(duo, [players(['bartek', 'anna']), CLOSE, CLOSE, CLOSE, CLOSE]);
    expect(state.ranking.map(({ playerId, place }) => [playerId, place])).toEqual([
      ['bartek', 1],
      ['anna', 1],
    ]);
  });
});

describe('applyFinisherReorderTargets', () => {
  it('does not announce the first checkout before the first attempt', () => {
    const { state, events } = applyFinisherReorderTargets(createFinisher(trio), [170, 40, 121]);
    expect(events).toEqual([]);
    expect(state.targets).toEqual([170, 40, 121]);
    expect(state.config.targets).toEqual([40, 121, 170]);
  });

  it('announces a changed current checkout at targetIndex above 0', () => {
    const { state } = stepAll(createFinisher(trio), [CLOSE, CLOSE, CLOSE]);
    const { state: next, events } = applyFinisherReorderTargets(state, [40, 170, 121]);
    expect(events).toEqual([{ type: 'finisher_target_started', targetIndex: 1, target: 170 }]);
    expect(next).toMatchObject({ targetIndex: 1, playerIndex: 0, targets: [40, 170, 121] });
  });

  it('moves later checkouts without an event and uses the new order', () => {
    const config: FinisherConfig = { playerIds: ['anna'], targets: [40, 121, 170] };
    const { state, events } = stepAll(createFinisher(config), [FAIL, targets([40, 170, 121])]);
    expect(events).toEqual([{ type: 'finisher_failed', playerId: 'anna', targetIndex: 0, attempts: 1 }]);
    expect(applyFinisherAttempt(state, true).events.at(-1)).toEqual({ type: 'finisher_target_started', targetIndex: 1, target: 170 });
  });

  it.each<[string, FinisherStep]>([
    ['a failed attempt', FAIL],
    ['a close', CLOSE],
    ['a skip with 0 attempts', SKIP],
  ])('rejects moving the current checkout after %s', (_name, step) => {
    expectEngineError(() => stepAll(createFinisher(trio), [step, targets([121, 40, 170])]), 'invalid_order');
  });

  it.each<[string, number[]]>([
    ['an unknown checkout', [40, 121, 100]],
    ['a duplicate checkout', [40, 40, 121]],
    ['too few checkouts', [121, 40]],
    ['too many checkouts', [121, 40, 170, 100]],
    ['the unchanged order', [40, 121, 170]],
  ])('rejects %s', (_name, order) => {
    expectEngineError(() => applyFinisherReorderTargets(createFinisher(trio), order), 'invalid_order');
  });
});

describe('finisherMovablePlayers and finisherMovableTargets', () => {
  it.each<[string, FinisherStep[], boolean[], boolean[]]>([
    ['the start', [], [true, true, true], [true, true, true]],
    ['a failure of the first player', [FAIL], [false, true, true], [false, true, true]],
    ['a close of the first player', [CLOSE], [false, true, true], [false, true, true]],
    ['a 0-attempt skip of the first player', [SKIP], [false, true, true], [false, true, true]],
    ['a failure of the second player', [CLOSE, FAIL], [false, false, true], [false, true, true]],
    ['the start of the second checkout', [CLOSE, CLOSE, CLOSE], [true, true, true], [false, true, true]],
    ['the start of the last checkout', Array<FinisherStep>(6).fill(CLOSE), [true, true, true], [false, false, true]],
    ['the end', Array<FinisherStep>(9).fill(CLOSE), [false, false, false], [false, false, false]],
  ])('after %s', (_name, steps, expectedPlayers, expectedTargets) => {
    const { state } = replayFinisher(trio, steps);
    expect(finisherMovablePlayers(state)).toEqual(expectedPlayers);
    expect(finisherMovableTargets(state)).toEqual(expectedTargets);
  });
});

describe('replayFinisher', () => {
  it('returns only the first checkout announcement for no steps', () => {
    const { state, events } = replayFinisher(duo, []);
    expect(state).toEqual(createFinisher(duo));
    expect(events).toEqual([{ type: 'finisher_target_started', targetIndex: 0, target: 40 }]);
  });

  it('gives the same state and events as applying the steps one by one, with reorders', () => {
    const steps = [
      players(['bartek', 'anna', 'celina']),
      targets([121, 40, 170]),
      FAIL,
      CLOSE,
      players(['bartek', 'celina', 'anna']),
      SKIP,
      CLOSE,
      targets([121, 170, 40]),
      CLOSE,
      ...skipAfter(2),
      ...Array<FinisherStep>(4).fill(CLOSE),
    ];
    const replayed = replayFinisher(trio, steps);
    const applied = stepAll(createFinisher(trio), steps);
    expect(replayed.state).toEqual(applied.state);
    expect(replayed.state.finished).toBe(true);
    expect(replayed.events).toEqual([{ type: 'finisher_target_started', targetIndex: 0, target: 40 }, ...applied.events]);
  });

  it('rejects a bad config', () => {
    expectEngineError(() => replayFinisher({ playerIds: ['anna'], targets: [40] }, []), 'invalid_config');
  });
});
