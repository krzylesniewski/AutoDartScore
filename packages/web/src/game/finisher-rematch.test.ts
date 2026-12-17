import { describe, expect, it } from 'vitest';
import { finisherPractice, finisherSession, player, sniperPractice } from '../test/snapshots';
import { finisherRematchRequest } from './finisher-rematch';

describe('finisherRematchRequest', () => {
  it('keeps the players and the checkouts in order', () => {
    const state = finisherPractice(
      finisherSession({
        targets: [87, 170, 40],
        players: [
          { playerId: 'p3', results: [] },
          { playerId: 'p1', results: [] },
        ],
      }),
    );
    expect(finisherRematchRequest(state)).toEqual({
      type: 'practice',
      practiceMode: 'finisher',
      playerIds: ['p3', 'p1'],
      finisherTargets: [87, 170, 40],
    });
  });

  it('gives null outside Finisher', () => {
    expect(finisherRematchRequest(sniperPractice())).toBeNull();
    expect(finisherRematchRequest({ practiceMode: 'finisher', players: [player('p1', 'Anna')], finisher: null })).toBeNull();
  });

  it('gives null when the request does not parse', () => {
    expect(finisherRematchRequest(finisherPractice(finisherSession({ targets: [40, 40] })))).toBeNull();
  });
});
