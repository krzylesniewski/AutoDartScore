import type {
  DomainEvent,
  SniperFinished,
  SniperHit,
  SniperMissed,
  SniperSkipped,
  SniperTarget,
  SniperTargetStarted,
} from '@autoscore/schema';
import { describe, expect, it, vi } from 'vitest';
import { announcementFor, type AnnouncementOptions } from './index.js';

const D6: SniperTarget = { segment: 6, multiplier: 2 };

const missed = (darts: number): SniperMissed => ({ type: 'sniper_missed', playerId: 'anna', targetIndex: 1, darts });
const hit = (darts: number): SniperHit => ({ type: 'sniper_hit', playerId: 'anna', targetIndex: 1, darts });
const skipped: SniperSkipped = { type: 'sniper_skipped', playerId: 'anna', targetIndex: 1, darts: 2 };
const started = (targetIndex: number, target: SniperTarget = D6): SniperTargetStarted => ({
  type: 'sniper_target_started',
  targetIndex,
  target,
});
const finished: SniperFinished = {
  type: 'sniper_finished',
  ranking: [{ playerId: 'anna', place: 1, targetsHit: 2, darts: 9 }],
};

const noRandom = () => 0;

function partsOf(events: DomainEvent[], options: AnnouncementOptions = {}) {
  const announcement = announcementFor(events, [], noRandom, options);
  return announcement && { kind: announcement.kind, parts: announcement.parts };
}

describe('announcementFor with Snajper events', () => {
  it.each([
    [1, 'events/sniper_miss_1.mp3'],
    [2, 'events/sniper_miss_2.mp3'],
    [3, 'events/sniper_miss_1.mp3'],
  ])('alternates the miss clip by dart count: %i gives %s', (darts, clip) => {
    expect(partsOf([missed(darts)])).toEqual({ kind: 'sniper_miss', parts: [{ text: 'Pudło', clip }] });
    expect(partsOf([missed(darts)], { language: 'en' })).toEqual({ kind: 'sniper_miss', parts: [{ text: 'Miss', clip }] });
  });

  it.each([
    [3, 'events/checkout_triple_miss_1.mp3'],
    [6, 'events/checkout_triple_miss_2.mp3'],
    [9, 'events/checkout_triple_miss_1.mp3'],
  ])('reads a triple miss once and alternates the clip: %i darts give %s', (darts, clip) => {
    const triple: SniperMissed = { ...missed(darts), tripleMiss: true };
    expect(partsOf([triple])).toEqual({ kind: 'sniper_miss', parts: [{ text: 'Potrójne pudło', clip }] });
    expect(partsOf([triple], { language: 'en' })).toEqual({ kind: 'sniper_miss', parts: [{ text: 'Triple miss', clip }] });
    expect(partsOf([triple], { sniperClips: false })).toEqual({ kind: 'sniper_miss', parts: [{ text: 'Potrójne pudło', clip: null }] });
  });

  it.each([
    [7, 'siedem', 'seven'],
    [1, 'jeden', 'one'],
    [180, 'sto osiemdziesiąt', 'one hundred and eighty'],
  ])('reads a hit after %i darts with the score clip', (darts, polish, english) => {
    const clip = `scores/${darts}.mp3`;
    expect(partsOf([hit(darts)])).toEqual({
      kind: 'sniper_hit',
      parts: [
        { text: 'Trafione', clip: 'events/sniper_hit.mp3' },
        { text: polish, clip },
      ],
    });
    expect(partsOf([hit(darts)], { language: 'en' })).toEqual({
      kind: 'sniper_hit',
      parts: [
        { text: 'Hit', clip: 'events/sniper_hit.mp3' },
        { text: english, clip },
      ],
    });
  });

  it('reads 163 darts without a clip, because three darts never score 163', () => {
    expect(partsOf([hit(163)])?.parts[1]).toEqual({ text: 'sto sześćdziesiąt trzy', clip: null });
    expect(partsOf([hit(163)], { language: 'en' })?.parts[1]).toEqual({ text: 'one hundred and sixty-three', clip: null });
  });

  it('reads more than 180 darts as digits without a clip', () => {
    expect(partsOf([hit(181)])?.parts[1]).toEqual({ text: '181', clip: null });
    expect(partsOf([hit(181)], { language: 'en' })?.parts[1]).toEqual({ text: '181', clip: null });
  });

  it('reads the hit, the count and the next field for a hit that ends the field', () => {
    expect(partsOf([hit(7), started(1)])).toEqual({
      kind: 'sniper_hit',
      parts: [
        { text: 'Trafione', clip: 'events/sniper_hit.mp3' },
        { text: 'siedem', clip: 'scores/7.mp3' },
        { text: 'Double sześć', clip: 'targets/d6.mp3' },
      ],
    });
    expect(partsOf([hit(7), started(1)], { language: 'en' })).toEqual({
      kind: 'sniper_hit',
      parts: [
        { text: 'Hit', clip: 'events/sniper_hit.mp3' },
        { text: 'seven', clip: 'scores/7.mp3' },
        { text: 'Double six', clip: 'targets/d6.mp3' },
      ],
    });
  });

  it('reads the hit, the count and game over for the final hit', () => {
    expect(partsOf([hit(7), finished])).toEqual({
      kind: 'sniper_hit',
      parts: [
        { text: 'Trafione', clip: 'events/sniper_hit.mp3' },
        { text: 'siedem', clip: 'scores/7.mp3' },
        { text: 'Koniec gry', clip: 'events/sniper_game_over.mp3' },
      ],
    });
    expect(partsOf([hit(7), finished], { language: 'en' })).toEqual({
      kind: 'sniper_hit',
      parts: [
        { text: 'Hit', clip: 'events/sniper_hit.mp3' },
        { text: 'seven', clip: 'scores/7.mp3' },
        { text: 'Game over', clip: 'events/sniper_game_over.mp3' },
      ],
    });
  });

  it.each(['pl', 'en'] as const)('stays silent on a skip in the middle of a field (%s)', (language) => {
    expect(announcementFor([skipped], [], noRandom, { language })).toBeNull();
  });

  it('reads only the next field after a skip that ends the field', () => {
    const bull = started(2, { segment: 25, multiplier: 2 });
    expect(partsOf([skipped, bull])).toEqual({ kind: 'sniper_target', parts: [{ text: 'Bull', clip: 'targets/bull.mp3' }] });
    expect(partsOf([skipped, started(1)], { language: 'en' })).toEqual({
      kind: 'sniper_target',
      parts: [{ text: 'Double six', clip: 'targets/d6.mp3' }],
    });
  });

  it('reads only game over after a skip that ends the game', () => {
    expect(partsOf([skipped, finished])).toEqual({
      kind: 'sniper_finished',
      parts: [{ text: 'Koniec gry', clip: 'events/sniper_game_over.mp3' }],
    });
    expect(partsOf([skipped, finished], { language: 'en' })).toEqual({
      kind: 'sniper_finished',
      parts: [{ text: 'Game over', clip: 'events/sniper_game_over.mp3' }],
    });
  });

  it.each(['pl', 'en'] as const)('never calls the first field (%s)', (language) => {
    expect(announcementFor([started(0)], [], noRandom, { language })).toBeNull();
  });

  it.each(['pl', 'en'] as const)('keeps the texts and drops every clip with sniperClips false (%s)', (language) => {
    const batches: DomainEvent[][] = [[missed(2)], [hit(7), started(1)], [hit(180), finished], [skipped, started(3)]];
    for (const events of batches) {
      const recorded = announcementFor(events, [], noRandom, { language });
      const synthesized = announcementFor(events, [], noRandom, { language, sniperClips: false });
      expect(synthesized?.kind).toBe(recorded?.kind);
      expect(synthesized?.parts).toEqual(recorded?.parts.map((part) => ({ text: part.text, clip: null })));
    }
  });

  it('never calls random for a Snajper batch', () => {
    const random = vi.fn(() => 0.5);
    const batches: DomainEvent[][] = [[missed(1)], [hit(7), started(1)], [hit(3), finished], [skipped], [skipped, finished]];
    for (const events of batches) {
      announcementFor(events, ['turn_record'], random, { zeroComments: true });
      announcementFor(events, [], random, { language: 'en', sniperClips: false });
    }
    expect(random).not.toHaveBeenCalled();
  });
});
