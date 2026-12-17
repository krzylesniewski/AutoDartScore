import type { DomainEvent, SniperTarget } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import {
  applySniperDart,
  applySniperReorderPlayers,
  applySniperReorderTargets,
  applySniperSkip,
  createSniper,
  EngineError,
  replaySniper,
  sniperMovablePlayers,
  sniperMovableTargets,
  sniperRanking,
  type SniperConfig,
  type SniperState,
  type SniperStep,
} from './index.js';

const D20: SniperTarget = { segment: 20, multiplier: 2 };
const T19: SniperTarget = { segment: 19, multiplier: 3 };
const BULL: SniperTarget = { segment: 25, multiplier: 2 };
const S5: SniperTarget = { segment: 5, multiplier: 1 };

const solo: SniperConfig = { playerIds: ['anna'], targets: [D20, T19] };
const duo: SniperConfig = { playerIds: ['anna', 'bartek'], targets: [D20, T19] };
const trio: SniperConfig = { playerIds: ['anna', 'bartek', 'celina'], targets: [D20, T19] };
const four: SniperConfig = { playerIds: ['anna', 'bartek', 'celina', 'darek'], targets: [D20, T19, BULL] };

const HIT: SniperStep = { type: 'dart', hit: true };
const MISS: SniperStep = { type: 'dart', hit: false };
const TRIPLE: SniperStep = { type: 'dart', hit: false, tripleMiss: true };
const SKIP: SniperStep = { type: 'skip' };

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

function applyStep(state: SniperState, step: SniperStep) {
  switch (step.type) {
    case 'dart':
      return applySniperDart(state, step.hit, step.tripleMiss);
    case 'skip':
      return applySniperSkip(state);
    case 'reorder_players':
      return applySniperReorderPlayers(state, step.playerIds);
    case 'reorder_targets':
      return applySniperReorderTargets(state, step.targets);
  }
}

function stepAll(state: SniperState, steps: readonly SniperStep[]) {
  let current = state;
  const events: DomainEvent[] = [];
  for (const step of steps) {
    const result = applyStep(current, step);
    current = result.state;
    events.push(...result.events);
  }
  return { state: current, events };
}

// n pudeł i trafienie: wynik pola n + 1.
function hitAfter(misses: number): SniperStep[] {
  return [...Array<SniperStep>(misses).fill(MISS), HIT];
}

function skipAfter(misses: number): SniperStep[] {
  return [...Array<SniperStep>(misses).fill(MISS), SKIP];
}

describe('createSniper', () => {
  it('starts in the first field with the first player', () => {
    expect(createSniper(duo)).toEqual({
      config: duo,
      playerIds: ['anna', 'bartek'],
      targets: [D20, T19],
      targetIndex: 0,
      playerIndex: 0,
      currentDarts: 0,
      results: [[], []],
      finished: false,
      ranking: [],
    });
  });

  it.each<[string, SniperConfig]>([
    ['a duplicate target', { playerIds: ['anna'], targets: [D20, { segment: 20, multiplier: 2 }] }],
    ['25 x 3', { playerIds: ['anna'], targets: [D20, { segment: 25, multiplier: 3 } as unknown as SniperTarget] }],
    ['segment 0', { playerIds: ['anna'], targets: [D20, { segment: 0, multiplier: 1 } as unknown as SniperTarget] }],
    ['1 target', { playerIds: ['anna'], targets: [D20] }],
    [
      '7 targets',
      {
        playerIds: ['anna'],
        targets: [1, 2, 3, 4, 5, 6, 7].map((segment): SniperTarget => ({ segment, multiplier: 1 })),
      },
    ],
    ['0 players', { playerIds: [], targets: [D20, T19] }],
    ['7 players', { playerIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], targets: [D20, T19] }],
    ['a duplicate player id', { playerIds: ['anna', 'anna'], targets: [D20, T19] }],
    ['an empty player id', { playerIds: ['anna', ''], targets: [D20, T19] }],
  ])('rejects %s', (_name, config) => {
    expectEngineError(() => createSniper(config), 'invalid_config');
  });

  it('accepts 6 distinct targets and 4 players', () => {
    const targets = [1, 2, 3, 4, 5, 6].map((segment): SniperTarget => ({ segment, multiplier: 1 }));
    expect(createSniper({ playerIds: four.playerIds, targets }).results).toHaveLength(4);
  });
});

describe('applySniperDart', () => {
  it('counts misses until the hit and gives the hit the result', () => {
    const { state, events } = stepAll(createSniper(duo), hitAfter(7));
    expect(state.results[0]).toEqual([{ hit: true, darts: 8 }]);
    expect(events.at(-1)).toEqual({ type: 'sniper_hit', playerId: 'anna', targetIndex: 0, darts: 8 });
    expect(events.slice(0, 7)).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((darts) => ({ type: 'sniper_missed', playerId: 'anna', targetIndex: 0, darts })),
    );
  });

  it('keeps the player on a miss and counts the dart', () => {
    const { state, events } = applySniperDart(createSniper(duo), false);
    expect(state).toMatchObject({ targetIndex: 0, playerIndex: 0, currentDarts: 1, results: [[], []] });
    expect(events).toEqual([{ type: 'sniper_missed', playerId: 'anna', targetIndex: 0, darts: 1 }]);
  });

  it('gives a first-dart hit the result 1 and passes to the next player', () => {
    const { state, events } = applySniperDart(createSniper(duo), true);
    expect(state).toMatchObject({ targetIndex: 0, playerIndex: 1, currentDarts: 0, results: [[{ hit: true, darts: 1 }], []] });
    expect(events).toEqual([{ type: 'sniper_hit', playerId: 'anna', targetIndex: 0, darts: 1 }]);
  });

  it('moves to the next field after the last player and announces it', () => {
    const { state, events } = stepAll(createSniper(duo), [HIT, MISS, HIT]);
    expect(state).toMatchObject({ targetIndex: 1, playerIndex: 0, currentDarts: 0, finished: false });
    expect(events.slice(-2)).toEqual([
      { type: 'sniper_hit', playerId: 'bartek', targetIndex: 0, darts: 2 },
      { type: 'sniper_target_started', targetIndex: 1, target: T19 },
    ]);
  });

  it('keeps the player order in every field', () => {
    const steps = Array.from({ length: 12 }, (_, index) => hitAfter(index % 3)).flat();
    const { events } = replaySniper(four, steps);
    const closers = events.flatMap((event) => (event.type === 'sniper_hit' ? [[event.targetIndex, event.playerId]] : []));
    expect(closers).toEqual([0, 1, 2].flatMap((targetIndex) => four.playerIds.map((playerId) => [targetIndex, playerId])));
  });

  it('rejects a dart after the end with match_finished', () => {
    const { state } = replaySniper(solo, [HIT, HIT]);
    expect(state.finished).toBe(true);
    expectEngineError(() => applySniperDart(state, true), 'match_finished');
    expectEngineError(() => applySniperDart(state, false), 'match_finished');
  });
});

describe('a triple miss', () => {
  it('counts 3 misses in one step and keeps the player', () => {
    const { state, events } = stepAll(createSniper(duo), [MISS, TRIPLE]);
    expect(state).toMatchObject({ playerIndex: 0, targetIndex: 0, currentDarts: 4, results: [[], []] });
    expect(events).toEqual([
      { type: 'sniper_missed', playerId: 'anna', targetIndex: 0, darts: 1 },
      { type: 'sniper_missed', playerId: 'anna', targetIndex: 0, darts: 4, tripleMiss: true },
    ]);
  });

  it('gives the same state as 3 single misses', () => {
    expect(stepAll(createSniper(duo), [TRIPLE]).state).toEqual(stepAll(createSniper(duo), [MISS, MISS, MISS]).state);
  });

  it('counts in the field result, also before a skip', () => {
    const { state } = stepAll(createSniper(duo), [TRIPLE, TRIPLE, HIT, TRIPLE, SKIP]);
    expect(state.results).toEqual([[{ hit: true, darts: 7 }], [{ hit: false, darts: 3 }]]);
  });

  it('locks the order like a miss', () => {
    const { state } = stepAll(createSniper(duo), [TRIPLE]);
    expect(sniperMovablePlayers(state)).toEqual([false, true]);
    expect(sniperMovableTargets(state)).toEqual([false, true]);
  });

  it('replays from the log', () => {
    const steps = [MISS, TRIPLE, HIT];
    const applied = stepAll(createSniper(duo), steps);
    expect(replaySniper(duo, steps).state).toEqual(applied.state);
  });

  it('rejects a triple miss with a hit and one after the end', () => {
    expectEngineError(() => applySniperDart(createSniper(solo), true, true), 'invalid_hit');
    const { state } = stepAll(createSniper(solo), [HIT, HIT]);
    expectEngineError(() => applySniperDart(state, false, true), 'match_finished');
  });
});

describe('applySniperSkip', () => {
  it('records the misses before the skip', () => {
    const { state, events } = stepAll(createSniper(duo), skipAfter(3));
    expect(state).toMatchObject({ playerIndex: 1, currentDarts: 0, results: [[{ hit: false, darts: 3 }], []] });
    expect(events.at(-1)).toEqual({ type: 'sniper_skipped', playerId: 'anna', targetIndex: 0, darts: 3 });
  });

  it('records 0 darts for a skip as the first step', () => {
    const { state, events } = applySniperSkip(createSniper(duo));
    expect(state.results[0]).toEqual([{ hit: false, darts: 0 }]);
    expect(events).toEqual([{ type: 'sniper_skipped', playerId: 'anna', targetIndex: 0, darts: 0 }]);
  });

  it('moves to the next field when the last player skips', () => {
    const { state, events } = stepAll(createSniper(duo), [HIT, SKIP]);
    expect(state).toMatchObject({ targetIndex: 1, playerIndex: 0 });
    expect(events).toEqual([
      { type: 'sniper_hit', playerId: 'anna', targetIndex: 0, darts: 1 },
      { type: 'sniper_skipped', playerId: 'bartek', targetIndex: 0, darts: 0 },
      { type: 'sniper_target_started', targetIndex: 1, target: T19 },
    ]);
  });

  it('ends the game when the last player skips the last field', () => {
    const { state, events } = stepAll(createSniper(solo), [HIT, MISS, SKIP]);
    expect(state).toMatchObject({ finished: true, targetIndex: 1, playerIndex: 0 });
    expect(events.slice(-2)).toEqual([
      { type: 'sniper_skipped', playerId: 'anna', targetIndex: 1, darts: 1 },
      { type: 'sniper_finished', ranking: [{ playerId: 'anna', place: 1, targetsHit: 1, darts: 2 }] },
    ]);
  });

  it('rejects a skip after the end with match_finished', () => {
    const { state } = replaySniper(solo, [SKIP, SKIP]);
    expectEngineError(() => applySniperSkip(state), 'match_finished');
  });
});

describe('full games', () => {
  it('plays a game with 1 player', () => {
    const { state, events } = replaySniper(solo, [...hitAfter(2), ...hitAfter(0)]);
    expect(state).toEqual({
      config: solo,
      playerIds: ['anna'],
      targets: [D20, T19],
      targetIndex: 1,
      playerIndex: 0,
      currentDarts: 0,
      results: [
        [
          { hit: true, darts: 3 },
          { hit: true, darts: 1 },
        ],
      ],
      finished: true,
      ranking: [{ playerId: 'anna', place: 1, targetsHit: 2, darts: 4 }],
    });
    expect(events).toEqual([
      { type: 'sniper_target_started', targetIndex: 0, target: D20 },
      { type: 'sniper_missed', playerId: 'anna', targetIndex: 0, darts: 1 },
      { type: 'sniper_missed', playerId: 'anna', targetIndex: 0, darts: 2 },
      { type: 'sniper_hit', playerId: 'anna', targetIndex: 0, darts: 3 },
      { type: 'sniper_target_started', targetIndex: 1, target: T19 },
      { type: 'sniper_hit', playerId: 'anna', targetIndex: 1, darts: 1 },
      { type: 'sniper_finished', ranking: [{ playerId: 'anna', place: 1, targetsHit: 2, darts: 4 }] },
    ]);
  });

  it('plays a game with 4 players and ends after the last player in the last field', () => {
    const steps = [
      // D20: anna 1, bartek 3, celina pomija po 2, darek 2
      ...hitAfter(0),
      ...hitAfter(2),
      ...skipAfter(2),
      ...hitAfter(1),
      // T19: anna 4, bartek 1, celina 1, darek 2
      ...hitAfter(3),
      ...hitAfter(0),
      ...hitAfter(0),
      ...hitAfter(1),
      // Bull: anna 2, bartek 2, celina 1, darek pomija po 5
      ...hitAfter(1),
      ...hitAfter(1),
      ...hitAfter(0),
      ...skipAfter(5),
    ];
    const { state, events } = replaySniper(four, steps);
    const ranking = [
      { playerId: 'bartek', place: 1, targetsHit: 3, darts: 6 },
      { playerId: 'anna', place: 2, targetsHit: 3, darts: 7 },
      { playerId: 'celina', place: 3, targetsHit: 2, darts: 4 },
      { playerId: 'darek', place: 4, targetsHit: 2, darts: 9 },
    ];
    expect(state.finished).toBe(true);
    expect(state.ranking).toEqual(ranking);
    expect(state.results[3]).toEqual([
      { hit: true, darts: 2 },
      { hit: true, darts: 2 },
      { hit: false, darts: 5 },
    ]);
    expect(events.at(-1)).toEqual({ type: 'sniper_finished', ranking });
    expect(events.filter((event) => event.type === 'sniper_target_started').map((event) => event.targetIndex)).toEqual([0, 1, 2]);
    expect(events.filter((event) => event.type === 'sniper_finished')).toHaveLength(1);
  });

  it('plays a game with 6 players and gives places 1 to 6', () => {
    const six: SniperConfig = { playerIds: ['anna', 'bartek', 'celina', 'darek', 'ela', 'filip'], targets: [D20, T19] };
    // W obu polach każdy kolejny gracz potrzebuje o jedną rzutkę mniej.
    const field = [5, 4, 3, 2, 1, 0].flatMap(hitAfter);
    const { state, events } = replaySniper(six, [...field, ...field]);
    expect(state).toMatchObject({ finished: true, targetIndex: 1, playerIndex: 5 });
    expect(state.ranking).toEqual(
      [...six.playerIds].reverse().map((playerId, index) => ({ playerId, place: index + 1, targetsHit: 2, darts: 2 * (index + 1) })),
    );
    expect(events.at(-1)).toEqual({ type: 'sniper_finished', ranking: state.ranking });
  });

  it('does not finish before the last player in the last field', () => {
    const { state, events } = replaySniper(duo, [HIT, HIT, HIT]);
    expect(state).toMatchObject({ finished: false, targetIndex: 1, playerIndex: 1, ranking: [] });
    expect(events.some((event) => event.type === 'sniper_finished')).toBe(false);
  });
});

describe('sniperRanking', () => {
  it('shares a place on a tie and skips the next place (1, 1, 3)', () => {
    const { state } = replaySniper(trio, [...hitAfter(1), ...hitAfter(0), ...hitAfter(2), ...hitAfter(0), ...hitAfter(1), ...hitAfter(0)]);
    expect(state.ranking).toEqual([
      { playerId: 'anna', place: 1, targetsHit: 2, darts: 3 },
      { playerId: 'bartek', place: 1, targetsHit: 2, darts: 3 },
      { playerId: 'celina', place: 3, targetsHit: 2, darts: 4 },
    ]);
  });

  it('keeps tied players in playerIds order', () => {
    const { state } = replaySniper(trio, [...hitAfter(2), ...hitAfter(0), ...hitAfter(0), ...hitAfter(0), ...hitAfter(0), ...hitAfter(0)]);
    expect(state.ranking.map(({ playerId, place }) => [playerId, place])).toEqual([
      ['bartek', 1],
      ['celina', 1],
      ['anna', 3],
    ]);
  });

  it('ranks a player with a skip below a player with all fields hit, even with fewer darts', () => {
    const { state } = replaySniper(duo, [...hitAfter(9), SKIP, ...hitAfter(9), ...hitAfter(0)]);
    expect(state.ranking).toEqual([
      { playerId: 'anna', place: 1, targetsHit: 2, darts: 20 },
      { playerId: 'bartek', place: 2, targetsHit: 1, darts: 1 },
    ]);
  });

  it('ranks two players with skips by hit fields, then by darts', () => {
    const config: SniperConfig = { playerIds: ['anna', 'bartek', 'celina'], targets: [D20, T19, BULL] };
    const steps = [
      // D20: anna pomija po 1, bartek pomija po 0, celina pomija po 4
      ...skipAfter(1),
      SKIP,
      ...skipAfter(4),
      // T19: anna 2, bartek pomija po 3, celina 1
      ...hitAfter(1),
      ...skipAfter(3),
      ...hitAfter(0),
      // Bull: anna 3, bartek 1, celina 2
      ...hitAfter(2),
      ...hitAfter(0),
      ...hitAfter(1),
    ];
    expect(replaySniper(config, steps).state.ranking).toEqual([
      { playerId: 'anna', place: 1, targetsHit: 2, darts: 6 },
      { playerId: 'celina', place: 2, targetsHit: 2, darts: 7 },
      { playerId: 'bartek', place: 3, targetsHit: 1, darts: 4 },
    ]);
  });

  it('ranks unfinished results, counting a missing player as nothing yet', () => {
    expect(sniperRanking(duo.playerIds, [[{ hit: true, darts: 2 }]])).toEqual([
      { playerId: 'anna', place: 1, targetsHit: 1, darts: 2 },
      { playerId: 'bartek', place: 2, targetsHit: 0, darts: 0 },
    ]);
  });
});

describe('replaySniper', () => {
  it('returns only the first field announcement for no steps', () => {
    const { state, events } = replaySniper(duo, []);
    expect(state).toEqual(createSniper(duo));
    expect(events).toEqual([{ type: 'sniper_target_started', targetIndex: 0, target: D20 }]);
  });

  it('gives the same state as applying the steps one by one, after the first field announcement', () => {
    const steps = [MISS, HIT, ...skipAfter(2), MISS, MISS, HIT, SKIP];
    const replayed = replaySniper(duo, steps);
    const applied = stepAll(createSniper(duo), steps);
    expect(replayed.state).toEqual(applied.state);
    expect(replayed.events).toEqual([{ type: 'sniper_target_started', targetIndex: 0, target: D20 }, ...applied.events]);
    expect(replayed.state.finished).toBe(true);
  });

  it('rejects a bad config', () => {
    expectEngineError(() => replaySniper({ playerIds: ['anna'], targets: [D20] }, []), 'invalid_config');
  });
});

const players = (playerIds: string[]): SniperStep => ({ type: 'reorder_players', playerIds });
const targets = (list: SniperTarget[]): SniperStep => ({ type: 'reorder_targets', targets: list });

describe('applySniperReorderPlayers', () => {
  it('lets every player move before anyone throws in the field', () => {
    const { state, events } = applySniperReorderPlayers(createSniper(trio), ['celina', 'anna', 'bartek']);
    expect(events).toEqual([]);
    expect(state).toMatchObject({ playerIds: ['celina', 'anna', 'bartek'], playerIndex: 0, results: [[], [], []] });
    expect(state.config).toBe(trio);
    expect(applySniperDart(state, true).events).toEqual([{ type: 'sniper_hit', playerId: 'celina', targetIndex: 0, darts: 1 }]);
  });

  it('lets every player move at the start of a later field', () => {
    const { state } = stepAll(createSniper(trio), [HIT, ...hitAfter(1), SKIP, players(['bartek', 'celina', 'anna'])]);
    expect(state).toMatchObject({ targetIndex: 1, playerIndex: 0, playerIds: ['bartek', 'celina', 'anna'] });
    expect(state.results).toEqual([[{ hit: true, darts: 2 }], [{ hit: false, darts: 0 }], [{ hit: true, darts: 1 }]]);
  });

  it('mid-field moves only the players after the current one and the current one with 0 darts', () => {
    const start = stepAll(createSniper(four), [HIT]).state;
    expect(start.playerIndex).toBe(1);
    const { state, events } = applySniperReorderPlayers(start, ['anna', 'darek', 'bartek', 'celina']);
    expect(events).toEqual([]);
    expect(state).toMatchObject({ playerIndex: 1, currentDarts: 0, playerIds: ['anna', 'darek', 'bartek', 'celina'] });
    expect(applySniperDart(state, false).events).toEqual([{ type: 'sniper_missed', playerId: 'darek', targetIndex: 0, darts: 1 }]);
  });

  it('keeps currentDarts and lets players after a thrower with misses move', () => {
    const start = stepAll(createSniper(trio), [MISS, MISS]).state;
    const { state, events } = applySniperReorderPlayers(start, ['anna', 'celina', 'bartek']);
    expect(events).toEqual([]);
    expect(state).toMatchObject({ playerIndex: 0, currentDarts: 2, playerIds: ['anna', 'celina', 'bartek'] });
    const next = stepAll(state, [HIT, HIT]);
    expect(next.events.map((event) => (event.type === 'sniper_hit' ? [event.playerId, event.darts] : null))).toEqual([
      ['anna', 3],
      ['celina', 1],
    ]);
  });

  it('rejects moving a player who already threw in the field, also with misses only', () => {
    expectEngineError(() => stepAll(createSniper(trio), [HIT, players(['bartek', 'anna', 'celina'])]), 'invalid_order');
    expectEngineError(() => stepAll(createSniper(trio), [MISS, players(['bartek', 'anna', 'celina'])]), 'invalid_order');
  });

  it('rejects moving a player who skipped with 0 darts', () => {
    expectEngineError(() => stepAll(createSniper(trio), [SKIP, players(['bartek', 'anna', 'celina'])]), 'invalid_order');
  });

  it.each<[string, string[]]>([
    ['an unknown player', ['anna', 'bartek', 'zenon']],
    ['a duplicate player', ['anna', 'anna', 'bartek']],
    ['too few players', ['bartek', 'anna']],
    ['too many players', ['celina', 'bartek', 'anna', 'darek']],
    ['the unchanged order', ['anna', 'bartek', 'celina']],
  ])('rejects %s', (_name, order) => {
    expectEngineError(() => applySniperReorderPlayers(createSniper(trio), order), 'invalid_order');
  });

  it('compares players by id, also when ids contain separators', () => {
    const state = createSniper({ playerIds: ['a|b', 'c', 'd'], targets: [D20, T19] });
    expectEngineError(() => applySniperReorderPlayers(state, ['a', 'b|c', 'd']), 'invalid_order');
    expectEngineError(() => applySniperReorderPlayers(state, ['c', 'a|b', 'a']), 'invalid_order');
    expect(applySniperReorderPlayers(state, ['d', 'a|b', 'c']).state.playerIds).toEqual(['d', 'a|b', 'c']);
  });

  it('rejects a reorder after the end with match_finished', () => {
    const { state } = replaySniper(duo, [HIT, HIT, HIT, HIT]);
    expect(state.finished).toBe(true);
    expectEngineError(() => applySniperReorderPlayers(state, ['bartek', 'anna']), 'match_finished');
  });

  it('keeps the new order in every later field', () => {
    const steps = [HIT, players(['anna', 'celina', 'bartek']), ...Array<SniperStep>(5).fill(HIT)];
    const { events, state } = replaySniper(trio, steps);
    const closers = events.flatMap((event) => (event.type === 'sniper_hit' ? [[event.targetIndex, event.playerId]] : []));
    expect(closers).toEqual([
      [0, 'anna'],
      [0, 'celina'],
      [0, 'bartek'],
      [1, 'anna'],
      [1, 'celina'],
      [1, 'bartek'],
    ]);
    expect(state.finished).toBe(true);
  });

  it('ranks tied players in the current order', () => {
    const steps = [...hitAfter(2), players(['anna', 'celina', 'bartek']), HIT, HIT, HIT, HIT, HIT];
    const { state } = replaySniper(trio, steps);
    expect(state.ranking).toEqual([
      { playerId: 'celina', place: 1, targetsHit: 2, darts: 2 },
      { playerId: 'bartek', place: 1, targetsHit: 2, darts: 2 },
      { playerId: 'anna', place: 3, targetsHit: 2, darts: 4 },
    ]);
  });
});

describe('applySniperReorderTargets', () => {
  it('moves later fields without an event', () => {
    const start = stepAll(createSniper({ playerIds: ['anna'], targets: [D20, T19, BULL, S5] }), [HIT]).state;
    expect(start.targetIndex).toBe(1);
    const { state, events } = applySniperReorderTargets(start, [D20, T19, S5, BULL]);
    expect(events).toEqual([]);
    expect(state.targets).toEqual([D20, T19, S5, BULL]);
    expect(state.config.targets).toEqual([D20, T19, BULL, S5]);
  });

  it('announces a new current field at targetIndex above 0', () => {
    const start = stepAll(createSniper({ playerIds: ['anna', 'bartek'], targets: [D20, T19, BULL] }), [HIT, HIT]).state;
    const { state, events } = applySniperReorderTargets(start, [D20, BULL, T19]);
    expect(events).toEqual([{ type: 'sniper_target_started', targetIndex: 1, target: BULL }]);
    expect(state).toMatchObject({ targetIndex: 1, playerIndex: 0 });
    expect(applySniperDart(state, true).events).toEqual([{ type: 'sniper_hit', playerId: 'anna', targetIndex: 1, darts: 1 }]);
  });

  it('does not announce the first field when nobody threw in the game', () => {
    const { state, events } = applySniperReorderTargets(createSniper(duo), [T19, D20]);
    expect(events).toEqual([]);
    expect(state.targets).toEqual([T19, D20]);
    expect(replaySniper(duo, [targets([T19, D20])]).events).toEqual([{ type: 'sniper_target_started', targetIndex: 0, target: D20 }]);
  });

  it('announces the next field from the new order when the current one ends', () => {
    const { events } = stepAll(createSniper({ playerIds: ['anna'], targets: [D20, T19, BULL] }), [targets([D20, BULL, T19]), HIT]);
    expect(events.at(-1)).toEqual({ type: 'sniper_target_started', targetIndex: 1, target: BULL });
  });

  it('rejects moving a played field', () => {
    const start = stepAll(createSniper({ playerIds: ['anna'], targets: [D20, T19, BULL] }), [HIT]).state;
    expectEngineError(() => applySniperReorderTargets(start, [T19, D20, BULL]), 'invalid_order');
  });

  it('rejects moving the current field after a dart', () => {
    const start = stepAll(createSniper({ playerIds: ['anna', 'bartek'], targets: [D20, T19, BULL] }), [MISS]).state;
    expectEngineError(() => applySniperReorderTargets(start, [T19, D20, BULL]), 'invalid_order');
    expect(applySniperReorderTargets(start, [D20, BULL, T19]).state.targets).toEqual([D20, BULL, T19]);
  });

  it('rejects moving the current field after a 0-dart skip', () => {
    const start = stepAll(createSniper({ playerIds: ['anna', 'bartek'], targets: [D20, T19, BULL] }), [SKIP]).state;
    expect(start).toMatchObject({ playerIndex: 1, currentDarts: 0 });
    expectEngineError(() => applySniperReorderTargets(start, [T19, D20, BULL]), 'invalid_order');
  });

  it.each<[string, SniperTarget[]]>([
    ['an unknown field', [D20, BULL]],
    ['a duplicate field', [D20, D20]],
    ['too few fields', [T19]],
    ['too many fields', [T19, D20, BULL]],
    ['the unchanged order', [D20, T19]],
  ])('rejects %s', (_name, order) => {
    expectEngineError(() => applySniperReorderTargets(createSniper(duo), order), 'invalid_order');
  });

  it('rejects a reorder after the end with match_finished', () => {
    const { state } = replaySniper(solo, [HIT, HIT]);
    expectEngineError(() => applySniperReorderTargets(state, [T19, D20]), 'match_finished');
  });
});

describe('sniperMovablePlayers and sniperMovableTargets', () => {
  const config: SniperConfig = { playerIds: ['anna', 'bartek', 'celina'], targets: [D20, T19, BULL] };
  const movable = (steps: SniperStep[]) => {
    const { state } = replaySniper(config, steps);
    return { players: sniperMovablePlayers(state), targets: sniperMovableTargets(state) };
  };

  it.each<[string, SniperStep[], boolean[], boolean[]]>([
    ['the start', [], [true, true, true], [true, true, true]],
    ['a miss of the first player', [MISS], [false, true, true], [false, true, true]],
    ['a hit of the first player', [HIT], [false, true, true], [false, true, true]],
    ['a 0-dart skip of the first player', [SKIP], [false, true, true], [false, true, true]],
    ['a miss of the second player', [HIT, MISS], [false, false, true], [false, true, true]],
    ['the start of the second field', [HIT, HIT, HIT], [true, true, true], [false, true, true]],
    ['a dart in the second field', [HIT, HIT, HIT, MISS], [false, true, true], [false, false, true]],
    ['the start of the last field', [...Array<SniperStep>(6).fill(HIT)], [true, true, true], [false, false, true]],
    ['the end', [...Array<SniperStep>(9).fill(HIT)], [false, false, false], [false, false, false]],
  ])('after %s', (_name, steps, expectedPlayers, expectedTargets) => {
    expect(movable(steps)).toEqual({ players: expectedPlayers, targets: expectedTargets });
  });

  it('follow the current order after a reorder', () => {
    const { state } = replaySniper(config, [HIT, players(['anna', 'celina', 'bartek']), targets([D20, BULL, T19])]);
    expect(state.playerIds).toEqual(['anna', 'celina', 'bartek']);
    expect(sniperMovablePlayers(state)).toEqual([false, true, true]);
    expect(sniperMovableTargets(state)).toEqual([false, true, true]);
  });
});

describe('replaySniper with reorders', () => {
  it('gives the same state and events as applying the steps one by one', () => {
    const config: SniperConfig = { playerIds: ['anna', 'bartek', 'celina'], targets: [D20, T19, BULL] };
    const steps = [
      players(['bartek', 'anna', 'celina']),
      MISS,
      HIT,
      players(['bartek', 'celina', 'anna']),
      SKIP,
      HIT,
      targets([D20, BULL, T19]),
      HIT,
      players(['bartek', 'anna', 'celina']),
      ...Array<SniperStep>(5).fill(HIT),
    ];
    const replayed = replaySniper(config, steps);
    const applied = stepAll(createSniper(config), steps);
    expect(replayed.state).toEqual(applied.state);
    expect(replayed.events).toEqual([{ type: 'sniper_target_started', targetIndex: 0, target: D20 }, ...applied.events]);
    expect(replayed.state.finished).toBe(true);
    expect(replayed.state.targets).toEqual([D20, BULL, T19]);
    expect(replayed.events.filter((event) => event.type === 'sniper_target_started')).toEqual([
      { type: 'sniper_target_started', targetIndex: 0, target: D20 },
      { type: 'sniper_target_started', targetIndex: 1, target: T19 },
      { type: 'sniper_target_started', targetIndex: 1, target: BULL },
      { type: 'sniper_target_started', targetIndex: 2, target: T19 },
    ]);
  });
});
