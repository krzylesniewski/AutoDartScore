import { describe, expect, it } from 'vitest';
import { player, sniperPractice, sniperSession } from '../test/snapshots';
import { sniperRematchRequest } from './sniper-rematch';

const D11 = { segment: 11, multiplier: 2 } as const;
const T19 = { segment: 19, multiplier: 3 } as const;
const OUTER = { segment: 25, multiplier: 1 } as const;

describe('sniperRematchRequest', () => {
  it('keeps the players and the fields in order', () => {
    const state = sniperPractice(
      sniperSession({
        targets: [T19, OUTER, D11],
        players: [
          { playerId: 'p3', results: [] },
          { playerId: 'p1', results: [] },
        ],
      }),
    );
    expect(sniperRematchRequest(state)).toEqual({
      type: 'practice',
      practiceMode: 'sniper',
      playerIds: ['p3', 'p1'],
      sniperTargets: [T19, OUTER, D11],
    });
  });

  it('works for one player', () => {
    const state = sniperPractice(sniperSession({ players: [{ playerId: 'p1', results: [] }] }));
    expect(sniperRematchRequest(state)).toMatchObject({ playerIds: ['p1'] });
  });

  it('gives null outside Snajper', () => {
    expect(sniperRematchRequest({ practiceMode: 'checkouts', players: [player('p1', 'Anna')], sniper: null })).toBeNull();
    expect(sniperRematchRequest({ practiceMode: 'sniper', players: [player('p1', 'Anna')], sniper: null })).toBeNull();
  });

  it('gives null when the request does not parse', () => {
    const state = sniperPractice(sniperSession({ targets: [D11, D11] }));
    expect(sniperRematchRequest(state)).toBeNull();
  });
});
