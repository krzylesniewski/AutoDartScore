import { describe, expect, it } from 'vitest';
import { DomainEvent } from './index.js';

describe('DomainEvent', () => {
  it('parses each event type', () => {
    const events = [
      {
        type: 'turn_completed',
        playerId: 'p1',
        legIndex: 0,
        turnIndex: 0,
        darts: [{ segment: 20, multiplier: 3 }],
        total: 60,
        remaining: 441,
      },
      { type: 'bust', playerId: 'p1', legIndex: 0, turnIndex: 5, darts: [{ segment: 20, multiplier: 1 }], remaining: 16 },
      { type: 'turn_started', playerId: 'p1', remaining: 2 },
      { type: 'leg_won', playerId: 'p1', legIndex: 0, checkout: 40, dartsThrown: 15 },
      { type: 'match_won', playerId: 'p1', legsWon: { p1: 2, p2: 1 } },
      { type: 'player_finished', playerId: 'p1', legIndex: 0, place: 1, checkout: 40, dartsThrown: 18 },
      {
        type: 'casual_finished',
        placements: [
          { playerId: 'p1', place: 1 },
          { playerId: 'p2', place: 2 },
          { playerId: 'p3', place: 3 },
        ],
      },
    ];
    for (const event of events) {
      expect(DomainEvent.parse(event)).toEqual(event);
    }
  });

  it('rejects an unknown event type', () => {
    expect(DomainEvent.safeParse({ type: 'unknown', playerId: 'p1', legIndex: 0 }).success).toBe(false);
  });

  it('rejects a turn with more than 3 darts', () => {
    const dart = { segment: 1, multiplier: 1 };
    expect(
      DomainEvent.safeParse({
        type: 'turn_completed',
        playerId: 'p1',
        legIndex: 0,
        turnIndex: 0,
        darts: [dart, dart, dart, dart],
        total: 4,
        remaining: 497,
      }).success,
    ).toBe(false);
  });

  it.each([
    ['remaining 0', { type: 'turn_started', playerId: 'p1', remaining: 0 }],
    ['remaining 1', { type: 'turn_started', playerId: 'p1', remaining: 1 }],
    ['a fractional remaining', { type: 'turn_started', playerId: 'p1', remaining: 2.5 }],
    ['no playerId', { type: 'turn_started', remaining: 40 }],
  ])('rejects turn_started with %s', (_name, event) => {
    expect(DomainEvent.safeParse(event).success).toBe(false);
  });

  it.each([0, 5])('rejects player_finished with place %i', (place) => {
    expect(
      DomainEvent.safeParse({ type: 'player_finished', playerId: 'p1', legIndex: 0, place, checkout: 40, dartsThrown: 18 }).success,
    ).toBe(false);
  });

  it('rejects casual_finished with a single placement', () => {
    expect(DomainEvent.safeParse({ type: 'casual_finished', placements: [{ playerId: 'p1', place: 1 }] }).success).toBe(false);
  });

  it('parses each Snajper event', () => {
    const events = [
      { type: 'sniper_target_started', targetIndex: 0, target: { segment: 20, multiplier: 2 } },
      { type: 'sniper_missed', playerId: 'p1', targetIndex: 1, darts: 1 },
      { type: 'sniper_missed', playerId: 'p1', targetIndex: 1, darts: 4, tripleMiss: true },
      { type: 'sniper_hit', playerId: 'p1', targetIndex: 1, darts: 8 },
      { type: 'sniper_skipped', playerId: 'p2', targetIndex: 5, darts: 0 },
      { type: 'sniper_finished', ranking: [{ playerId: 'p1', place: 1, targetsHit: 2, darts: 9 }] },
      {
        type: 'sniper_finished',
        ranking: [
          { playerId: 'p1', place: 1, targetsHit: 2, darts: 3 },
          { playerId: 'p2', place: 1, targetsHit: 2, darts: 3 },
          { playerId: 'p3', place: 3, targetsHit: 1, darts: 1 },
        ],
      },
    ];
    for (const event of events) {
      expect(DomainEvent.parse(event)).toEqual(event);
    }
  });

  it.each([
    ['a target index past the last field', { type: 'sniper_hit', playerId: 'p1', targetIndex: 6, darts: 1 }],
    ['a hit with 0 darts', { type: 'sniper_hit', playerId: 'p1', targetIndex: 0, darts: 0 }],
    ['a miss with 0 darts', { type: 'sniper_missed', playerId: 'p1', targetIndex: 0, darts: 0 }],
    ['a skip with negative darts', { type: 'sniper_skipped', playerId: 'p1', targetIndex: 0, darts: -1 }],
    ['a treble Bull target', { type: 'sniper_target_started', targetIndex: 0, target: { segment: 25, multiplier: 3 } }],
    ['an empty ranking', { type: 'sniper_finished', ranking: [] }],
  ])('rejects a Snajper event with %s', (_name, event) => {
    expect(DomainEvent.safeParse(event).success).toBe(false);
  });

  it('rejects casual_finished with place 5', () => {
    const placements = [
      { playerId: 'p1', place: 1 },
      { playerId: 'p2', place: 5 },
    ];
    expect(DomainEvent.safeParse({ type: 'casual_finished', placements }).success).toBe(false);
  });

  it('parses each Finisher event', () => {
    const events = [
      { type: 'finisher_target_started', targetIndex: 0, target: 170 },
      { type: 'finisher_failed', playerId: 'p1', targetIndex: 1, attempts: 1 },
      { type: 'finisher_closed', playerId: 'p1', targetIndex: 1, attempts: 3 },
      { type: 'finisher_skipped', playerId: 'p2', targetIndex: 5, attempts: 0 },
      {
        type: 'finisher_finished',
        ranking: [1, 2, 3, 4, 5, 6].map((place) => ({ playerId: `p${place}`, place, targetsClosed: 2, attempts: place + 1 })),
      },
    ];
    for (const event of events) {
      expect(DomainEvent.parse(event)).toEqual(event);
    }
  });

  it.each([
    ['a target index past the last checkout', { type: 'finisher_closed', playerId: 'p1', targetIndex: 6, attempts: 1 }],
    ['a close with 0 attempts', { type: 'finisher_closed', playerId: 'p1', targetIndex: 0, attempts: 0 }],
    ['a failure with 0 attempts', { type: 'finisher_failed', playerId: 'p1', targetIndex: 0, attempts: 0 }],
    ['a skip with negative attempts', { type: 'finisher_skipped', playerId: 'p1', targetIndex: 0, attempts: -1 }],
    ['an impossible target', { type: 'finisher_target_started', targetIndex: 0, target: 169 }],
    ['an empty ranking', { type: 'finisher_finished', ranking: [] }],
    [
      '7 players in the ranking',
      {
        type: 'finisher_finished',
        ranking: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ playerId: `p${n}`, place: 1, targetsClosed: 2, attempts: 2 })),
      },
    ],
  ])('rejects a Finisher event with %s', (_name, event) => {
    expect(DomainEvent.safeParse(event).success).toBe(false);
  });

  it('parses checkout_triple_miss with only the player id', () => {
    const event = { type: 'checkout_triple_miss', playerId: 'p1' };
    expect(DomainEvent.parse(event)).toEqual(event);
    expect(DomainEvent.parse({ ...event, target: 40 })).toEqual(event);
  });

  it('rejects checkout_triple_miss without a player', () => {
    expect(DomainEvent.safeParse({ type: 'checkout_triple_miss' }).success).toBe(false);
    expect(DomainEvent.safeParse({ type: 'checkout_triple_miss', playerId: '' }).success).toBe(false);
  });
});
