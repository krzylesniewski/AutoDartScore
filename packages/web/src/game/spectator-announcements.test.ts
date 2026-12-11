import type { LegTurn, SpectatorLeg, SpectatorMatch } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { legTurn, player, publicMatch, snapshot, summary } from '../test/snapshots';
import { spectatorAnnouncement } from './spectator-announcements';

const T20 = { segment: 20, multiplier: 3 } as const;
const S1 = { segment: 1, multiplier: 1 } as const;
const S19 = { segment: 19, multiplier: 1 } as const;
const D20 = { segment: 20, multiplier: 2 } as const;

const OPENING = [
  legTurn('p1', { turnIndex: 0, darts: [T20, T20, T20], points: 180, remainingAfter: 121 }),
  legTurn('p2', { turnIndex: 1, darts: [S1, S1, S1], points: 3, remainingAfter: 298 }),
];
const SECOND = legTurn('p1', { turnIndex: 2, darts: [T20, S1, S1], points: 62, remainingAfter: 59 });
const BUST = legTurn('p2', { turnIndex: 3, darts: [T20, T20], points: 0, remainingAfter: 298, bust: true });
const CHECKOUT = legTurn('p1', { turnIndex: 4, darts: [S19, D20], points: 59, remainingAfter: 0 });

interface Options {
  readonly legs?: SpectatorLeg[];
  readonly winnerId?: string | null;
  readonly legsWon?: readonly [number, number];
  readonly type?: SpectatorMatch['type'];
  readonly placements?: SpectatorMatch['placements'];
}

function state({
  legs = [{ legIndex: 0, winnerId: null, turns: OPENING }],
  winnerId = null,
  legsWon = [0, 0],
  type = 'match',
  placements = [],
}: Options = {}): SpectatorMatch {
  return {
    type,
    tournamentLabel: null,
    match: publicMatch(
      snapshot({
        id: 'm1',
        startingScore: 301,
        legsToWin: type === 'match' ? 1 : null,
        status: winnerId === null ? 'in_progress' : 'finished',
        winnerId,
        players: [player('p1', 'Anna', { legsWon: legsWon[0] }), player('p2', 'Bartek', { legsWon: legsWon[1] })],
      }),
    ),
    placements,
    legIndex: legs.length - 1,
    currentDarts: [],
    legs,
    summary: summary({ matchId: 'm1' }),
  };
}

function leg(turns: LegTurn[], winnerId: string | null = null, legIndex = 0): SpectatorLeg {
  return { legIndex, winnerId, turns };
}

describe('spectatorAnnouncement', () => {
  it('reads nothing on the first load, so the history before joining stays silent', () => {
    expect(spectatorAnnouncement(null, state())).toEqual([]);
  });

  it('reads nothing when no turn closed since the last poll', () => {
    expect(spectatorAnnouncement(state(), state())).toEqual([]);
  });

  it('reads the score of a new closed turn', () => {
    const next = state({ legs: [leg([...OPENING, SECOND])] });
    expect(spectatorAnnouncement(state(), next)).toEqual([
      { type: 'turn_completed', playerId: 'p1', legIndex: 0, turnIndex: 2, darts: [T20, S1, S1], total: 62, remaining: 59 },
    ]);
  });

  it('reads a bust with the score the player returns to', () => {
    const previous = state({ legs: [leg([...OPENING, SECOND])] });
    const next = state({ legs: [leg([...OPENING, SECOND, BUST])] });
    expect(spectatorAnnouncement(previous, next)).toEqual([
      { type: 'bust', playerId: 'p2', legIndex: 0, turnIndex: 3, darts: [T20, T20], remaining: 298 },
    ]);
  });

  it('reads only the last turn when several closed between two polls', () => {
    const next = state({ legs: [leg([...OPENING, SECOND, BUST])] });
    expect(spectatorAnnouncement(state(), next).map((event) => event.type)).toEqual(['bust']);
  });

  it('adds the won leg, then the new leg starts without turns', () => {
    const previous = state({ legs: [leg([...OPENING, SECOND])] });
    const next = state({ legs: [leg([...OPENING, SECOND, CHECKOUT], 'p1'), leg([], null, 1)], legsWon: [1, 0] });
    expect(spectatorAnnouncement(previous, next)).toEqual([
      { type: 'turn_completed', playerId: 'p1', legIndex: 0, turnIndex: 4, darts: [S19, D20], total: 59, remaining: 0 },
      { type: 'leg_won', playerId: 'p1', legIndex: 0, checkout: 59, dartsThrown: 8 },
    ]);
  });

  it('adds the match winner after the last leg', () => {
    const previous = state({ legs: [leg([...OPENING, SECOND])] });
    const next = state({ legs: [leg([...OPENING, SECOND, CHECKOUT], 'p1')], winnerId: 'p1', legsWon: [1, 0] });
    expect(spectatorAnnouncement(previous, next).map((event) => event.type)).toEqual(['turn_completed', 'leg_won', 'match_won']);
    expect(spectatorAnnouncement(previous, next).at(-1)).toEqual({ type: 'match_won', playerId: 'p1', legsWon: { p1: 1, p2: 0 } });
  });

  it('adds the place of a player who finished in a casual game', () => {
    const previous = state({ type: 'casual', legs: [leg([...OPENING, SECOND])] });
    const next = state({ type: 'casual', legs: [leg([...OPENING, SECOND, CHECKOUT])], placements: [{ playerId: 'p1', place: 1 }] });
    expect(spectatorAnnouncement(previous, next).at(-1)).toEqual({
      type: 'player_finished',
      playerId: 'p1',
      legIndex: 0,
      place: 1,
      checkout: 59,
      dartsThrown: 8,
    });
  });

  it('stays silent after an undo, and the next poll compares with the corrected state', () => {
    const previous = state({ legs: [leg([...OPENING, SECOND])] });
    const undone = state();
    expect(spectatorAnnouncement(previous, undone)).toEqual([]);
    const corrected = legTurn('p1', { turnIndex: 2, darts: [T20, T20, S1], points: 121, remainingAfter: 0 });
    expect(spectatorAnnouncement(previous, state({ legs: [leg([...OPENING, corrected])] }))).toEqual([]);
    expect(spectatorAnnouncement(undone, state({ legs: [leg([...OPENING, SECOND])] })).map((event) => event.type)).toEqual([
      'turn_completed',
    ]);
  });

  it('reads nothing when the page switched to another match', () => {
    const other = state({ legs: [leg([...OPENING, SECOND])] });
    const next = { ...other, match: { ...other.match, id: 'm2' } };
    expect(spectatorAnnouncement(state(), next)).toEqual([]);
  });
});
