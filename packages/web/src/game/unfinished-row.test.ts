import { describe, expect, it } from 'vitest';
import { checkoutHistory, checkoutPractice, checkoutSession, finisherPractice, finisherSession, player, snapshot } from '../test/snapshots';
import { unfinishedRow } from './unfinished-row';

describe('unfinishedRow', () => {
  it('describes a 1v1 with the leg and the legs score', () => {
    const game = snapshot({
      startingScore: 701,
      legsToWin: 2,
      legIndex: 1,
      players: [player('p1', 'Anna', { legsWon: 1 }), player('p2', 'Bartek', { legsWon: 0 })],
    });
    expect(unfinishedRow(game)).toEqual({ title: 'Anna vs Bartek', detail: 'Mecz 1v1 · 701 · leg 2 z 3', state: '1 : 0' });
  });

  it('counts Best of 5 legs', () => {
    expect(unfinishedRow(snapshot({ legsToWin: 3 })).detail).toBe('Mecz 1v1 · 501 · leg 1 z 5');
  });

  it('names the casual leader among the players without a place', () => {
    const game = snapshot({
      type: 'casual',
      legsToWin: null,
      players: [
        player('p1', 'Anna', { remaining: 0, place: 1 }),
        player('p2', 'Bartek', { remaining: 87 }),
        player('p3', 'Celina', { remaining: 87 }),
        player('p4', 'Darek', { remaining: 140 }),
      ],
    });
    expect(unfinishedRow(game)).toEqual({ title: 'Zabawa, 4 graczy', detail: '501 · prowadzi Bartek (87)', state: '3 os.' });
  });

  it('shows what is left in Solo 501', () => {
    const game = snapshot({
      type: 'practice',
      practiceMode: 'solo_501',
      legsToWin: null,
      players: [player('p1', 'Anna', { remaining: 132 })],
    });
    expect(unfinishedRow(game)).toEqual({ title: 'Trening: Solo 501', detail: 'Anna · zostało 132', state: '132' });
  });

  it('shows darts and the average in Free run', () => {
    const game = snapshot({
      type: 'practice',
      practiceMode: 'free_run',
      startingScore: null,
      legsToWin: null,
      players: [player('p1', 'Anna', { remaining: null })],
      freeRun: { dartsThrown: 22, totalPoints: 500, average: 68.18 },
    });
    expect(unfinishedRow(game)).toEqual({ title: 'Trening: Free run', detail: 'Anna · 22 rzutki', state: '68,18' });
  });

  it('shows the successes, attempts and percent of checkout practice', () => {
    const results = [true, true, false, true, false, true, false, true, false, true, true, false];
    const game = checkoutPractice(checkoutSession(checkoutHistory(results), { range: '2-50' }));
    expect(unfinishedRow(game)).toEqual({ title: 'Trening: Końcówki 2-50', detail: 'Anna · 7/12', state: '58%' });
  });

  it('shows 0/0 and no percent before the first checkout attempt', () => {
    const game = checkoutPractice(checkoutSession([], { range: '51-100' }));
    expect(unfinishedRow(game)).toEqual({ title: 'Trening: Końcówki 51-100', detail: 'Anna · 0/0', state: '—' });
  });
});

describe('unfinishedRow Snajper', () => {
  it('gives the field number, the thrower and the field label', () => {
    const game = snapshot({
      type: 'practice',
      practiceMode: 'sniper',
      startingScore: null,
      legsToWin: null,
      currentPlayerId: 'p2',
      players: [player('p1', 'Anna'), player('p2', 'Kasia')],
      sniper: {
        targets: [
          { segment: 20, multiplier: 2 },
          { segment: 6, multiplier: 2 },
          { segment: 11, multiplier: 2 },
          { segment: 25, multiplier: 2 },
        ],
        targetIndex: 1,
        currentDarts: 3,
        players: [
          {
            playerId: 'p1',
            results: [
              { hit: true, darts: 2 },
              { hit: true, darts: 1 },
            ],
          },
          { playerId: 'p2', results: [{ hit: true, darts: 4 }] },
        ],
        ranking: [],
        movablePlayers: [false, false],
        movableTargets: [false, false, true, true],
      },
    });
    expect(unfinishedRow(game)).toEqual({ title: 'Trening: Snajper', detail: 'Pole 2 z 4 · rzuca Kasia', state: 'D6' });
  });
});

describe('unfinishedRow Finisher', () => {
  it('gives the checkout number, the thrower and the checkout', () => {
    const game = finisherPractice(finisherSession({ targets: [40, 121, 87, 170], targetIndex: 1 }), {
      currentPlayerId: 'p2',
      players: [player('p1', 'Anna'), player('p2', 'Kasia')],
    });
    expect(unfinishedRow(game)).toEqual({ title: 'Trening: Finisher', detail: 'Zakończenie 2 z 4 · rzuca Kasia', state: '121' });
  });
});
