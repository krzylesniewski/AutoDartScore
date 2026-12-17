import type {
  DomainEvent,
  FinisherClosed,
  FinisherFailed,
  FinisherFinished,
  FinisherSkipped,
  FinisherTargetStarted,
} from '@autoscore/schema';
import { describe, expect, it, vi } from 'vitest';
import {
  announcementFor,
  EVENT_CLIPS,
  FINISHER_CLOSED_CLIP,
  FINISHER_FAILED_CLIPS,
  soundEffectFor,
  type AnnouncementOptions,
} from './index.js';

const failed = (attempts: number): FinisherFailed => ({ type: 'finisher_failed', playerId: 'anna', targetIndex: 1, attempts });
const closed = (attempts: number): FinisherClosed => ({ type: 'finisher_closed', playerId: 'anna', targetIndex: 0, attempts });
const skipped: FinisherSkipped = { type: 'finisher_skipped', playerId: 'anna', targetIndex: 0, attempts: 2 };
const started = (targetIndex: number, target: number): FinisherTargetStarted => ({ type: 'finisher_target_started', targetIndex, target });
const finished: FinisherFinished = {
  type: 'finisher_finished',
  ranking: [{ playerId: 'anna', place: 1, targetsClosed: 2, attempts: 9 }],
};

const CLOSED = { text: 'Zamknięte', clip: 'events/finisher_closed.mp3' };
const CLOSED_EN = { text: 'Checked out', clip: 'events/finisher_closed.mp3' };
const GAME_OVER = { text: 'Koniec gry', clip: 'events/sniper_game_over.mp3' };
const GAME_OVER_EN = { text: 'Game over', clip: 'events/sniper_game_over.mp3' };
const REQUIRED_40 = { text: 'Wymagane czterdzieści', clip: 'required/40.mp3' };
const REQUIRED_40_EN = { text: 'Required forty', clip: 'required/40.mp3' };
const REQUIRED_40_JOINED = [
  { text: 'Wymagane', clip: 'events/required_prefix.mp3' },
  { text: 'czterdzieści', clip: 'scores/40.mp3' },
];

const noRandom = () => 0;

function announce(events: DomainEvent[], options: AnnouncementOptions = {}) {
  return announcementFor(events, [], noRandom, options);
}

describe('announcementFor with Finisher events', () => {
  it.each([
    [1, 'events/finisher_failed_1.mp3'],
    [2, 'events/finisher_failed_2.mp3'],
    [3, 'events/finisher_failed_1.mp3'],
  ])('alternates the clip of a failed attempt: %i gives %s', (attempts, clip) => {
    expect(announce([failed(attempts)])).toEqual({ kind: 'finisher_failed', parts: [{ text: 'Nie tym razem', clip }] });
    expect(announce([failed(attempts)], { language: 'en' })).toEqual({ kind: 'finisher_failed', parts: [{ text: 'Not this time', clip }] });
  });

  it.each([
    [1, 'jeden', 'one', 'scores/1.mp3'],
    [3, 'trzy', 'three', 'scores/3.mp3'],
    [180, 'sto osiemdziesiąt', 'one hundred and eighty', 'scores/180.mp3'],
    [163, 'sto sześćdziesiąt trzy', 'one hundred and sixty-three', null],
    [181, '181', '181', null],
  ])('reads a closed checkout with %i attempts as %s and %s', (attempts, polish, english, clip) => {
    expect(announce([closed(attempts)])).toEqual({ kind: 'finisher_closed', parts: [CLOSED, { text: polish, clip }] });
    expect(announce([closed(attempts)], { language: 'en' })).toEqual({
      kind: 'finisher_closed',
      parts: [CLOSED_EN, { text: english, clip }],
    });
  });

  it('reads the required score of a new checkout as one sentence', () => {
    expect(announce([started(1, 40)])).toEqual({ kind: 'required', parts: [REQUIRED_40] });
    expect(announce([started(1, 40)], { language: 'en' })).toEqual({ kind: 'required', parts: [REQUIRED_40_EN] });
  });

  it('joins the intro and the number with requiredSentenceClips false', () => {
    expect(announce([started(1, 40)], { requiredSentenceClips: false })).toEqual({ kind: 'required', parts: REQUIRED_40_JOINED });
    expect(announce([started(1, 40)], { requiredSentenceClips: false, language: 'en' })).toEqual({
      kind: 'required',
      parts: [
        { text: 'Required', clip: 'events/required_prefix.mp3' },
        { text: 'forty', clip: 'scores/40.mp3' },
      ],
    });
  });

  it('reads closed, the count and the next required score for a success that ends the checkout', () => {
    expect(announce([closed(3), started(1, 40)])).toEqual({
      kind: 'finisher_closed',
      parts: [CLOSED, { text: 'trzy', clip: 'scores/3.mp3' }, REQUIRED_40],
    });
    expect(announce([closed(3), started(1, 40)], { language: 'en' })).toEqual({
      kind: 'finisher_closed',
      parts: [CLOSED_EN, { text: 'three', clip: 'scores/3.mp3' }, REQUIRED_40_EN],
    });
  });

  it('reads closed, the count and game over for the final success', () => {
    expect(announce([closed(3), finished])).toEqual({
      kind: 'finisher_closed',
      parts: [CLOSED, { text: 'trzy', clip: 'scores/3.mp3' }, GAME_OVER],
    });
    expect(announce([closed(3), finished], { language: 'en' })).toEqual({
      kind: 'finisher_closed',
      parts: [CLOSED_EN, { text: 'three', clip: 'scores/3.mp3' }, GAME_OVER_EN],
    });
  });

  it.each(['pl', 'en'] as const)('stays silent for the first checkout and for a skip alone (%s)', (language) => {
    expect(announce([started(0, 40)], { language })).toBeNull();
    expect(announce([skipped], { language })).toBeNull();
  });

  it('reads only the required score after a skip that ends the checkout', () => {
    expect(announce([skipped, started(1, 40)])).toEqual({ kind: 'required', parts: [REQUIRED_40] });
    expect(announce([skipped, started(1, 40)], { language: 'en' })).toEqual({ kind: 'required', parts: [REQUIRED_40_EN] });
  });

  it('reads only game over after a skip that ends the game', () => {
    expect(announce([skipped, finished])).toEqual({ kind: 'finisher_finished', parts: [GAME_OVER] });
    expect(announce([skipped, finished], { language: 'en' })).toEqual({ kind: 'finisher_finished', parts: [GAME_OVER_EN] });
  });

  it('keeps only the required score clips for the original voice', () => {
    expect(announce([closed(3), started(1, 40)], { sniperClips: false, requiredSentenceClips: false })).toEqual({
      kind: 'finisher_closed',
      parts: [{ text: 'Zamknięte', clip: null }, { text: 'trzy', clip: null }, ...REQUIRED_40_JOINED],
    });
  });

  it('keeps the sentence clip of the required score with sniperClips false alone', () => {
    expect(announce([started(1, 40)], { sniperClips: false })).toEqual({ kind: 'required', parts: [REQUIRED_40] });
  });

  it('drops the clip of a failed attempt and of game over with sniperClips false', () => {
    expect(announce([failed(1)], { sniperClips: false })).toEqual({
      kind: 'finisher_failed',
      parts: [{ text: 'Nie tym razem', clip: null }],
    });
    expect(announce([skipped, finished], { sniperClips: false, language: 'en' })).toEqual({
      kind: 'finisher_finished',
      parts: [{ text: 'Game over', clip: null }],
    });
  });

  it('adds no achievements or zero comments and never calls random', () => {
    const random = vi.fn(() => 0.5);
    const batches: DomainEvent[][] = [[failed(1)], [closed(3), started(1, 40)], [closed(3), finished], [skipped], [skipped, finished]];
    for (const events of batches) {
      expect(announcementFor(events, ['turn_record', 'first_100'], random, { zeroComments: true })).toEqual(announce(events));
    }
    expect(random).not.toHaveBeenCalled();
  });
});

describe('Finisher clips and effects', () => {
  it('keeps the Finisher clips out of the preloaded EVENT_CLIPS', () => {
    expect(EVENT_CLIPS).toHaveLength(16);
    for (const clip of [...FINISHER_FAILED_CLIPS, FINISHER_CLOSED_CLIP]) {
      expect(EVENT_CLIPS).not.toContain(clip);
    }
  });

  it.each([[[failed(1)]], [[closed(3), started(1, 40)]], [[closed(3), finished]], [[skipped]]])(
    'gives no sound effect for %o',
    (events) => {
      expect(soundEffectFor(events)).toBeNull();
    },
  );
});
