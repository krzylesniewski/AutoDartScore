import { describe, expect, it } from 'vitest';
import { SpectatorLeg, SpectatorList, SpectatorListItem, SpectatorMatch, SpectatorMatchType } from './index.js';

function paths(result: { error?: { issues: { path: PropertyKey[] }[] } }): PropertyKey[][] {
  return result.error?.issues.map((issue) => issue.path) ?? [];
}

const players = [
  { id: 'p1', name: 'Anna', avatar: '🎯', color: 1, legsWon: 0, remaining: 121 },
  { id: 'p2', name: 'Bartek', avatar: null, color: 7, legsWon: 0, remaining: 301 },
];

const item = {
  id: 'm1',
  type: 'match',
  startingScore: 301,
  legsToWin: 2,
  startedAt: '2026-12-08T18:06:00.000Z',
  lastActivityAt: '2026-12-08T18:07:00.000Z',
  currentPlayerId: 'p2',
  legIndex: 0,
  tournamentLabel: null,
  players,
  placements: [],
};

const turn = { playerId: 'p1', turnIndex: 0, darts: [{ segment: 20, multiplier: 3 }], points: 60, remainingAfter: 241, bust: false };

const match = {
  type: 'match',
  tournamentLabel: 'Finał',
  match: {
    id: 'm1',
    status: 'in_progress',
    startingScore: 301,
    legsToWin: 2,
    createdAt: '2026-12-08T18:05:00.000Z',
    startedAt: '2026-12-08T18:06:00.000Z',
    finishedAt: null,
    pausedMs: 0,
    currentPlayerId: 'p2',
    winnerId: null,
    players,
  },
  placements: [],
  legIndex: 0,
  currentDarts: [{ segment: 5, multiplier: 1 }],
  legs: [{ legIndex: 0, winnerId: null, turns: [turn] }],
  summary: {
    matchId: 'm1',
    type: 'match',
    finished: false,
    eventSeq: 4,
    players: [],
    legs: [],
    lastLegProgress: null,
    checkouts: null,
  },
};

describe('SpectatorMatchType', () => {
  it('accepts a 1v1 match and casual play, not practice', () => {
    expect(SpectatorMatchType.options).toEqual(['match', 'casual']);
    expect(SpectatorMatchType.safeParse('practice').success).toBe(false);
  });
});

describe('SpectatorList', () => {
  it('parses a list with a 1v1 match and casual play', () => {
    const casual = {
      ...item,
      id: 'm2',
      type: 'casual',
      legsToWin: null,
      startedAt: null,
      tournamentLabel: null,
      players: [...players, { id: 'p3', name: 'Celina', avatar: null, color: 3, legsWon: null, remaining: 0 }],
      placements: [{ playerId: 'p3', place: 1 }],
    };
    const list = { matches: [item, casual] };
    expect(SpectatorList.parse(list)).toStrictEqual(list);
  });

  it('rejects a practice game and a single player', () => {
    expect(paths(SpectatorListItem.safeParse({ ...item, type: 'practice' }))).toEqual([['type']]);
    expect(paths(SpectatorListItem.safeParse({ ...item, players: [players[0]] }))).toEqual([['players']]);
  });

  it('rejects a photo avatar', () => {
    const photo = [{ ...players[0], avatar: 'https://example.com/photo.jpg' }, players[1]];
    expect(paths(SpectatorListItem.safeParse({ ...item, players: photo }))).toEqual([['players', 0, 'avatar']]);
  });
});

describe('placements', () => {
  it('accept place 4 and reject place 5 in the list and in the match', () => {
    const placed = (place: number) => ({ placements: [{ playerId: 'p1', place }] });
    expect(SpectatorListItem.safeParse({ ...item, ...placed(4) }).success).toBe(true);
    expect(SpectatorMatch.safeParse({ ...match, ...placed(4) }).success).toBe(true);
    expect(paths(SpectatorListItem.safeParse({ ...item, ...placed(5) }))).toEqual([['placements', 0, 'place']]);
    expect(paths(SpectatorMatch.safeParse({ ...match, ...placed(5) }))).toEqual([['placements', 0, 'place']]);
  });
});

describe('SpectatorMatch', () => {
  it('parses a match in progress with an open turn', () => {
    expect(SpectatorMatch.parse(match)).toStrictEqual(match);
  });

  it('needs at least one leg and at most two darts in the open turn', () => {
    expect(paths(SpectatorMatch.safeParse({ ...match, legs: [] }))).toEqual([['legs']]);
    const darts = Array.from({ length: 3 }, () => ({ segment: 20, multiplier: 1 }));
    expect(paths(SpectatorMatch.safeParse({ ...match, currentDarts: darts }))).toEqual([['currentDarts']]);
  });

  it('keeps the bust rule of a turn', () => {
    const bust = { ...turn, bust: true };
    expect(paths(SpectatorLeg.safeParse({ legIndex: 0, winnerId: null, turns: [bust] }))).toEqual([['turns', 0, 'bust']]);
  });
});
