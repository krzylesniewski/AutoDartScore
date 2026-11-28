import type { DomainEvent, Hit } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { EMPTY_TOTALS, mergeTotals, tallyGame, toStatLine, winRatePercent } from './tally.js';

const S = (segment: number): Hit => ({ segment, multiplier: 1 });
const D = (segment: number): Hit => ({ segment, multiplier: 2 });
const T = (segment: number): Hit => ({ segment, multiplier: 3 });
const MISS = { segment: 0, multiplier: 0 } as Hit;

function turn(playerId: string, legIndex: number, darts: Hit[], total: number, remaining: number): DomainEvent {
  return { type: 'turn_completed', playerId, legIndex, turnIndex: 0, darts, total, remaining };
}

function bust(playerId: string, legIndex: number, darts: Hit[], remaining: number): DomainEvent {
  return { type: 'bust', playerId, legIndex, turnIndex: 0, darts, remaining };
}

function legWon(playerId: string, legIndex: number, checkout: number, dartsThrown: number): DomainEvent {
  return { type: 'leg_won', playerId, legIndex, checkout, dartsThrown };
}

function line(type: Parameters<typeof tallyGame>[0], playerIds: string[], events: DomainEvent[], playerId: string) {
  return toStatLine(tallyGame(type, playerIds, events).players.get(playerId) ?? EMPTY_TOTALS);
}

// LEG_301 z test-helpers.ts: Anna 180, Bartek trzy pudła, Anna 121 (T20 T17 D5).
const leg301: DomainEvent[] = [
  turn('anna', 0, [T(20), T(20), T(20)], 180, 121),
  turn('bartek', 0, [MISS, MISS, MISS], 0, 301),
  turn('anna', 0, [T(20), T(17), D(5)], 121, 0),
  legWon('anna', 0, 121, 6),
  { type: 'match_won', playerId: 'anna', legsWon: { anna: 1, bartek: 0 } },
];

describe('tallyGame', () => {
  it('counts the LEG_301 match for both players', () => {
    const tally = tallyGame('match', ['anna', 'bartek'], leg301);
    expect(toStatLine(tally.players.get('anna') ?? EMPTY_TOTALS)).toEqual({
      dartsThrown: 6,
      points: 301,
      average: 150.5,
      first9Average: 150.5,
      scores180: 1,
      scores140: 0,
      scores100: 1,
      scores60: 0,
      t20Hits: 4,
      highestCheckout: 121,
      doubleAttempts: 1,
      doublesHit: 1,
      doublesPercent: 100,
      bestLegDarts: 6,
      legsWon: 1,
    });
    expect(toStatLine(tally.players.get('bartek') ?? EMPTY_TOTALS)).toEqual({
      dartsThrown: 3,
      points: 0,
      average: 0,
      first9Average: 0,
      scores180: 0,
      scores140: 0,
      scores100: 0,
      scores60: 0,
      t20Hits: 0,
      highestCheckout: null,
      doubleAttempts: 0,
      doublesHit: 0,
      doublesPercent: null,
      bestLegDarts: null,
      legsWon: 0,
    });
    expect(tally.players.get('anna')?.highestTurn).toBe(180);
    expect(tally.players.get('bartek')?.highestTurn).toBe(0);
    expect(tally.winnerId).toBe('anna');
    expect(tally.legs).toEqual([
      {
        legIndex: 0,
        winnerId: 'anna',
        checkout: 121,
        dartsThrown: 6,
        averages: [
          { playerId: 'anna', average: 150.5 },
          { playerId: 'bartek', average: 0 },
        ],
      },
    ]);
  });

  it('counts a Solo 501 checkout without a won leg', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [T(20), T(20), T(20)], 180, 321),
      turn('anna', 0, [T(20), T(20), T(20)], 180, 141),
      turn('anna', 0, [T(20), T(19), D(12)], 141, 0),
      legWon('anna', 0, 141, 9),
    ];
    const tally = tallyGame('practice', ['anna'], events);
    expect(toStatLine(tally.players.get('anna') ?? EMPTY_TOTALS)).toMatchObject({
      dartsThrown: 9,
      average: 167,
      first9Average: 167,
      scores180: 2,
      scores140: 1,
      highestCheckout: 141,
      doubleAttempts: 1,
      doublesHit: 1,
      bestLegDarts: 9,
      legsWon: 0,
    });
    expect(tally.winnerId).toBeNull();
    expect(tally.legs).toHaveLength(1);
  });

  it('counts two double attempts and no hit for a bust from 40', () => {
    const stats = line('practice', ['anna'], [bust('anna', 0, [S(20), S(19)], 40)], 'anna');
    expect(stats).toMatchObject({ doubleAttempts: 2, doublesHit: 0, doublesPercent: 0, dartsThrown: 2, points: 0, average: 0 });
  });

  it('takes the first 9 from the first three turns of the leg', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [T(20), S(20), S(20)], 100, 401),
      turn('anna', 0, [S(20), S(20), S(20)], 60, 341),
      turn('anna', 0, [S(20), S(20), S(5)], 45, 296),
      turn('anna', 0, [T(20), T(20), T(20)], 180, 116),
    ];
    expect(line('practice', ['anna'], events, 'anna')).toMatchObject({ first9Average: 68.33, average: 96.25 });
  });

  it('counts a bust turn as one of the first three turns', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [T(20), T(20), T(20)], 180, 141),
      bust('anna', 0, [T(20), T(20), T(20)], 141),
      turn('anna', 0, [T(20), S(1), MISS], 61, 80),
      turn('anna', 0, [T(20), S(20), MISS], 80, 0),
    ];
    expect(line('practice', ['anna'], events, 'anna').first9Average).toBe(80.33);
  });

  it('uses fewer darts for the first 9 when the leg ends before the third turn', () => {
    const events: DomainEvent[] = [
      // Leg 0: Anna kończy w drugiej turze, Bartek ma tylko jedną.
      turn('anna', 0, [T(20), T(20), T(20)], 180, 121),
      turn('bartek', 0, [S(20), S(20), S(20)], 60, 241),
      turn('anna', 0, [T(20), T(17), D(5)], 121, 0),
      legWon('anna', 0, 121, 6),
      // Leg 1: pierwsze trzy tury Bartka liczą się od nowa.
      turn('bartek', 1, [T(20), T(20), T(20)], 180, 121),
      turn('anna', 1, [S(1), S(1), S(1)], 3, 298),
    ];
    const tally = tallyGame('match', ['anna', 'bartek'], events);
    const bartek = tally.players.get('bartek') ?? EMPTY_TOTALS;
    expect(bartek).toMatchObject({ first9Points: 240, first9Darts: 6 });
    expect(toStatLine(bartek).first9Average).toBe(120);
    expect(tally.legs[0]?.averages).toEqual([
      { playerId: 'anna', average: 150.5 },
      { playerId: 'bartek', average: 60 },
    ]);
  });

  it('counts the leg-closing turn with its full total as the highest turn', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [S(20), S(20), S(20)], 60, 241),
      turn('anna', 0, [T(20), S(20), S(20)], 100, 141),
      turn('anna', 0, [T(20), T(19), D(12)], 141, 0),
      legWon('anna', 0, 141, 9),
    ];
    expect(tallyGame('match', ['anna'], events).players.get('anna')?.highestTurn).toBe(141);
  });

  it('leaves a bust out of the highest turn', () => {
    const events: DomainEvent[] = [turn('anna', 0, [S(20), S(20), S(5)], 45, 56), bust('anna', 0, [T(20)], 56)];
    expect(tallyGame('match', ['anna'], events).players.get('anna')?.highestTurn).toBe(45);
  });

  it('ignores darts of an open turn because it has no event yet', () => {
    expect(line('match', ['anna', 'bartek'], [], 'anna')).toMatchObject({ dartsThrown: 0, average: null, first9Average: null, t20Hits: 0 });
  });

  it('counts T20 in a closed turn and in a bust turn', () => {
    const events: DomainEvent[] = [turn('anna', 0, [T(20), S(20), T(20)], 140, 61), bust('anna', 0, [T(20)], 61)];
    expect(line('practice', ['anna'], events, 'anna').t20Hits).toBe(3);
  });

  it('counts only T20, not T19, D20, S20, 25 or Bull', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [T(19), D(20), S(20)], 117, 384),
      turn('anna', 0, [S(25), { segment: 25, multiplier: 2 }, T(20)], 135, 249),
    ];
    expect(line('practice', ['anna'], events, 'anna').t20Hits).toBe(1);
  });

  it('counts T19, T18, T5 and T1 apart, also in a bust turn, and not singles or doubles', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [T(19), T(19), T(18)], 168, 333),
      turn('anna', 0, [T(5), T(1), T(1)], 21, 312),
      turn('anna', 0, [S(19), D(18), S(5)], 60, 252),
      bust('anna', 0, [T(1), T(5), T(20)], 6),
    ];
    expect(tallyGame('practice', ['anna'], events).players.get('anna')).toMatchObject({
      t20Hits: 1,
      t19Hits: 2,
      t18Hits: 1,
      t5Hits: 2,
      t1Hits: 3,
    });
  });

  it('counts Bull and Outer Bull apart, also in a bust turn', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [{ segment: 25, multiplier: 2 }, S(25), S(25)], 100, 401),
      turn('anna', 0, [{ segment: 25, multiplier: 2 }, T(20), S(5)], 115, 286),
      bust('anna', 0, [S(25), { segment: 25, multiplier: 2 }, T(20)], 6),
    ];
    expect(tallyGame('practice', ['anna'], events).players.get('anna')).toMatchObject({
      bullHits: 3,
      outerBullHits: 3,
      t5Hits: 0,
    });
  });

  it('keeps the shortest and the longest won leg', () => {
    const events: DomainEvent[] = [
      legWon('anna', 0, 40, 21),
      legWon('bartek', 1, 32, 45),
      legWon('anna', 2, 40, 12),
      legWon('anna', 3, 16, 33),
    ];
    const players = tallyGame('match', ['anna', 'bartek'], events).players;
    expect(players.get('anna')).toMatchObject({ bestLegDarts: 12, longestLegDarts: 33 });
    expect(players.get('bartek')).toMatchObject({ bestLegDarts: 45, longestLegDarts: 45 });
    expect(tallyGame('match', ['anna', 'bartek'], []).players.get('anna')?.longestLegDarts).toBeNull();
  });

  it('counts T20 per player', () => {
    expect(tallyGame('match', ['anna', 'bartek'], leg301).players.get('bartek')?.t20Hits).toBe(0);
  });

  it('keeps the score buckets apart', () => {
    const totals = [180, 179, 140, 139, 100, 99, 60, 59].map((total) => turn('anna', 0, [T(20)], total, 200));
    expect(line('practice', ['anna'], totals, 'anna')).toMatchObject({ scores180: 1, scores140: 2, scores100: 2, scores60: 2 });
  });

  it('counts a Bull finish as a double attempt', () => {
    const events: DomainEvent[] = [turn('anna', 0, [S(10), { segment: 25, multiplier: 2 }], 60, 0)];
    // Przed pierwszą rzutką zostaje 60 (nie do zamknięcia jedną rzutką), przed drugą 50 (Bull).
    expect(line('practice', ['anna'], events, 'anna').doubleAttempts).toBe(1);
  });

  it('adds 1st place in a casual game to legsWon, but not 2nd place', () => {
    const events: DomainEvent[] = [
      turn('anna', 0, [T(20), D(20)], 100, 0),
      { type: 'player_finished', playerId: 'anna', legIndex: 0, place: 1, checkout: 100, dartsThrown: 2 },
      turn('bartek', 0, [D(16)], 32, 0),
      { type: 'player_finished', playerId: 'bartek', legIndex: 0, place: 2, checkout: 32, dartsThrown: 1 },
      {
        type: 'casual_finished',
        placements: [
          { playerId: 'anna', place: 1 },
          { playerId: 'bartek', place: 2 },
          { playerId: 'celina', place: 3 },
        ],
      },
    ];
    const tally = tallyGame('casual', ['anna', 'bartek', 'celina'], events);
    expect(toStatLine(tally.players.get('anna') ?? EMPTY_TOTALS)).toMatchObject({ legsWon: 1, doublesHit: 1, highestCheckout: 100 });
    expect(toStatLine(tally.players.get('bartek') ?? EMPTY_TOTALS)).toMatchObject({
      legsWon: 0,
      doublesHit: 1,
      highestCheckout: 32,
      bestLegDarts: 1,
    });
    expect(tally.winnerId).toBe('anna');
    expect(tally.legs).toEqual([]);
  });
});

describe('mergeTotals', () => {
  it('adds counts and keeps the best checkout and leg', () => {
    const a = { ...EMPTY_TOTALS, points: 100, darts: 3, highestCheckout: 40, bestLegDarts: 15, legsWon: 1 };
    const b = { ...EMPTY_TOTALS, points: 60, darts: 6, highestCheckout: 121, bestLegDarts: 18, legsWon: 2 };
    expect(mergeTotals(a, b)).toMatchObject({ points: 160, darts: 9, highestCheckout: 121, bestLegDarts: 15, legsWon: 3 });
    expect(mergeTotals(EMPTY_TOTALS, a)).toEqual(a);
    expect(mergeTotals(a, EMPTY_TOTALS)).toEqual(a);
  });

  it('adds the other treble hits and keeps the longest leg', () => {
    const a = { ...EMPTY_TOTALS, t19Hits: 1, t18Hits: 2, t5Hits: 3, t1Hits: 4, longestLegDarts: 30 };
    const b = { ...EMPTY_TOTALS, t19Hits: 10, t18Hits: 20, t5Hits: 30, t1Hits: 40, longestLegDarts: 24 };
    expect(mergeTotals(a, b)).toMatchObject({ t19Hits: 11, t18Hits: 22, t5Hits: 33, t1Hits: 44, longestLegDarts: 30 });
    expect(mergeTotals(EMPTY_TOTALS, b).longestLegDarts).toBe(24);
  });

  it('adds Bull and Outer Bull hits', () => {
    const a = { ...EMPTY_TOTALS, bullHits: 2, outerBullHits: 5 };
    expect(mergeTotals(a, { bullHits: 3, outerBullHits: 1 })).toMatchObject({ bullHits: 5, outerBullHits: 6 });
  });

  it('adds T20 hits', () => {
    expect(mergeTotals({ ...EMPTY_TOTALS, t20Hits: 4 }, { ...EMPTY_TOTALS, t20Hits: 7 }).t20Hits).toBe(11);
    expect(mergeTotals({ ...EMPTY_TOTALS, t20Hits: 4 }, {}).t20Hits).toBe(4);
  });

  it('keeps the higher highest turn and treats null as no value', () => {
    const a = { ...EMPTY_TOTALS, highestTurn: 100 };
    expect(mergeTotals(a, { ...EMPTY_TOTALS, highestTurn: 140 }).highestTurn).toBe(140);
    expect(mergeTotals(a, { ...EMPTY_TOTALS, highestTurn: 0 }).highestTurn).toBe(100);
    expect(mergeTotals(a, EMPTY_TOTALS).highestTurn).toBe(100);
    expect(mergeTotals(EMPTY_TOTALS, { highestTurn: 0 }).highestTurn).toBe(0);
    expect(mergeTotals(EMPTY_TOTALS, EMPTY_TOTALS).highestTurn).toBeNull();
  });
});

describe('winRatePercent', () => {
  it.each([
    [0, 0, null],
    [2, 3, 66.7],
    [0, 3, 0],
    [3, 3, 100],
  ])('gives %i won of %i played as %s', (won, played, expected) => {
    expect(winRatePercent(won, played)).toBe(expected);
  });
});
