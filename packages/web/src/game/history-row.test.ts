import { describe, expect, it } from 'vitest';
import { checkoutHistory, checkoutSession, finisherSession, listItem, player } from '../test/snapshots';
import { historyRow } from './history-row';

const now = new Date(2026, 9, 18, 21, 0);

describe('historyRow', () => {
  it('describes a finished 1v1 with the legs and the winner', () => {
    const game = listItem({
      startingScore: 301,
      status: 'finished',
      currentPlayerId: null,
      winnerId: 'p2',
      players: [player('p1', 'Anna', { legsWon: 1 }), player('p2', 'Bartek', { legsWon: 2 })],
      updatedAt: new Date(2026, 9, 18, 20, 15).toISOString(),
    });
    expect(historyRow(game, now)).toEqual({
      type: 'Mecz 1v1 · 301',
      result: 'Anna 1 : 2 Bartek',
      status: 'finished',
      statusLabel: 'Wygrywa Bartek',
      date: 'dziś 20:15',
    });
  });

  it('lists the casual players by place, then those still playing', () => {
    const game = listItem({
      type: 'casual',
      legsToWin: null,
      status: 'abandoned',
      players: [player('p1', 'Anna'), player('p2', 'Bartek'), player('p3', 'Celina'), player('p4', 'Darek')],
      placements: [
        { playerId: 'p3', place: 1 },
        { playerId: 'p1', place: 2 },
      ],
    });
    expect(historyRow(game, now)).toMatchObject({
      type: 'Zabawa · 501',
      result: '1. Celina · 2. Anna · Bartek · Darek',
      status: 'abandoned',
      statusLabel: 'Porzucony',
    });
  });

  it('names the casual winner when the game is finished', () => {
    const game = listItem({
      type: 'casual',
      status: 'finished',
      players: [player('p1', 'Anna'), player('p2', 'Bartek')],
      placements: [
        { playerId: 'p2', place: 1 },
        { playerId: 'p1', place: 2 },
      ],
    });
    expect(historyRow(game, now)).toMatchObject({ result: '1. Bartek · 2. Anna', statusLabel: 'Wygrywa Bartek' });
  });

  it('names the Solo 501 player and says finished without a winner', () => {
    const game = listItem({
      type: 'practice',
      practiceMode: 'solo_501',
      startingScore: 501,
      legsToWin: null,
      status: 'finished',
      winnerId: 'p1',
      players: [player('p1', 'Anna')],
    });
    expect(historyRow(game, now)).toMatchObject({
      type: 'Trening · Solo 501',
      result: 'Anna',
      status: 'finished',
      statusLabel: 'Ukończony',
    });
  });

  it('gives the darts and the average of an ended Free run', () => {
    const game = listItem({
      type: 'practice',
      practiceMode: 'free_run',
      startingScore: null,
      legsToWin: null,
      status: 'ended',
      players: [player('p1', 'Anna', { remaining: null })],
      freeRun: { dartsThrown: 12, totalPoints: 180, average: 45 },
      endedAt: '2026-10-17T19:00:00.000Z',
      updatedAt: new Date(2026, 9, 17, 19, 0).toISOString(),
    });
    expect(historyRow(game, now)).toEqual({
      type: 'Trening · Free run',
      result: 'Anna · 12 rzutek · średnia 45,00',
      status: 'ended',
      statusLabel: 'Zakończony',
      date: 'wczoraj',
    });
  });

  it('gives the successes, attempts and percent of ended checkout practice', () => {
    const results = [true, true, false, true, false, true, false, true, false, true, true, false];
    const game = listItem({
      type: 'practice',
      practiceMode: 'checkouts',
      startingScore: null,
      legsToWin: null,
      status: 'ended',
      players: [player('p1', 'Anna', { remaining: null })],
      checkouts: checkoutSession(checkoutHistory(results), { range: '2-50' }),
      endedAt: '2026-10-17T19:00:00.000Z',
      updatedAt: new Date(2026, 9, 17, 19, 0).toISOString(),
    });
    expect(historyRow(game, now)).toEqual({
      type: 'Trening · Końcówki 2-50',
      result: 'Anna · 7/12 · 58%',
      status: 'ended',
      statusLabel: 'Zakończony',
      date: 'wczoraj',
    });
  });

  it('gives 0/0 and no percent before the first checkout attempt', () => {
    const game = listItem({
      type: 'practice',
      practiceMode: 'checkouts',
      startingScore: null,
      legsToWin: null,
      players: [player('p1', 'Anna', { remaining: null })],
      checkouts: checkoutSession([], { range: '2-50' }),
    });
    expect(historyRow(game, now)).toMatchObject({ type: 'Trening · Końcówki 2-50', result: 'Anna · 0/0 · —' });
  });

  it('marks a game in progress', () => {
    expect(historyRow(listItem(), now)).toMatchObject({ result: 'Anna 0 : 0 Bartek', status: 'in_progress', statusLabel: 'W trakcie' });
  });
});

describe('historyRow Snajper', () => {
  const D20 = { segment: 20, multiplier: 2 } as const;
  const BULL = { segment: 25, multiplier: 2 } as const;
  const session = { targets: [D20, BULL], targetIndex: 1, currentDarts: 0, ranking: [] };

  function sniperGame(overrides: Parameters<typeof listItem>[0] = {}) {
    return listItem({
      type: 'practice',
      practiceMode: 'sniper',
      startingScore: null,
      legsToWin: null,
      status: 'finished',
      currentPlayerId: null,
      players: [player('p1', 'Anna'), player('p2', 'Bartek'), player('p3', 'Celina')],
      sniper: {
        ...session,
        players: [
          { playerId: 'p1', results: [] },
          { playerId: 'p2', results: [] },
          { playerId: 'p3', results: [] },
        ],
        movablePlayers: [false, false, false],
        movableTargets: [false, false],
      },
      ...overrides,
    });
  }

  it('names the type, the places and the winner of a finished game', () => {
    const game = sniperGame({
      winnerId: 'p2',
      placements: [
        { playerId: 'p2', place: 1 },
        { playerId: 'p1', place: 2 },
        { playerId: 'p3', place: 3 },
      ],
    });
    expect(historyRow(game, now)).toMatchObject({
      type: 'Trening · Snajper',
      result: '1. Bartek · 2. Anna · 3. Celina',
      status: 'finished',
      statusLabel: 'Wygrywa Bartek',
    });
  });

  it('says Ex aequo on a shared first place', () => {
    const game = sniperGame({
      winnerId: null,
      placements: [
        { playerId: 'p1', place: 1 },
        { playerId: 'p3', place: 1 },
        { playerId: 'p2', place: 3 },
      ],
    });
    expect(historyRow(game, now)).toMatchObject({ result: '1. Anna · 1. Celina · 3. Bartek', statusLabel: 'Ex aequo' });
  });

  it('lists the players without places while the game runs', () => {
    const game = sniperGame({ status: 'in_progress', currentPlayerId: 'p1' });
    expect(historyRow(game, now)).toMatchObject({ result: 'Anna · Bartek · Celina', statusLabel: 'W trakcie' });
  });

  it('names the only player and says finished in a one-player game', () => {
    const game = sniperGame({
      players: [player('p1', 'Anna')],
      winnerId: 'p1',
      placements: [{ playerId: 'p1', place: 1 }],
      sniper: { ...session, players: [{ playerId: 'p1', results: [] }], movablePlayers: [false], movableTargets: [false, false] },
    });
    expect(historyRow(game, now)).toMatchObject({ type: 'Trening · Snajper', result: 'Anna', statusLabel: 'Ukończony' });
  });

  it('never calls Snajper Free run', () => {
    expect(JSON.stringify(historyRow(sniperGame(), now))).not.toContain('Free run');
  });
});

describe('historyRow Finisher', () => {
  function finisherGame(overrides: Parameters<typeof listItem>[0] = {}) {
    return listItem({
      type: 'practice',
      practiceMode: 'finisher',
      startingScore: null,
      legsToWin: null,
      status: 'finished',
      currentPlayerId: null,
      players: [player('p1', 'Anna'), player('p2', 'Bartek')],
      winnerId: 'p2',
      placements: [
        { playerId: 'p2', place: 1 },
        { playerId: 'p1', place: 2 },
      ],
      finisher: finisherSession(),
      ...overrides,
    });
  }

  it('names the type, the places and the winner of a finished game', () => {
    expect(historyRow(finisherGame(), now)).toMatchObject({
      type: 'Trening · Finisher',
      result: '1. Bartek · 2. Anna',
      statusLabel: 'Wygrywa Bartek',
    });
  });

  it('says Ex aequo on a shared first place', () => {
    const game = finisherGame({
      winnerId: null,
      placements: [
        { playerId: 'p1', place: 1 },
        { playerId: 'p2', place: 1 },
      ],
    });
    expect(historyRow(game, now)).toMatchObject({ result: '1. Anna · 1. Bartek', statusLabel: 'Ex aequo' });
  });

  it('names the only player and says finished in a one-player game', () => {
    const game = finisherGame({ players: [player('p1', 'Anna')], winnerId: 'p1', placements: [{ playerId: 'p1', place: 1 }] });
    expect(historyRow(game, now)).toMatchObject({ result: 'Anna', statusLabel: 'Ukończony' });
  });
});
