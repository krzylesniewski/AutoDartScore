import {
  isThreeDartCheckout,
  type Bust,
  type DomainEvent,
  type LegWon,
  type PlayerFinished,
  type TurnCompleted,
  type TurnStarted,
} from '@autoscore/schema';
import { describe, expect, it, vi } from 'vitest';
import {
  announcementFor,
  en,
  EVENT_CLIPS,
  isRequiredScore,
  pl,
  REQUIRED_PREFIX_CLIP,
  requiredClip,
  requiredScores,
  requiredText,
  spokenNumber,
  spokenNumberEn,
} from './index.js';

const EXCLUDED = [159, 162, 163, 165, 166, 168, 169];

const turn = (total: number): TurnCompleted => ({
  type: 'turn_completed',
  playerId: 'anna',
  legIndex: 0,
  turnIndex: 4,
  darts: [{ segment: 20, multiplier: 3 }],
  total,
  remaining: 141,
});
const started = (remaining: number): TurnStarted => ({ type: 'turn_started', playerId: 'bartek', remaining });
const bust: Bust = {
  type: 'bust',
  playerId: 'anna',
  legIndex: 0,
  turnIndex: 4,
  darts: [{ segment: 20, multiplier: 3 }],
  remaining: 40,
};
const legWon: LegWon = { type: 'leg_won', playerId: 'anna', legIndex: 0, checkout: 40, dartsThrown: 15 };
const finished = (place: number): PlayerFinished => ({
  type: 'player_finished',
  playerId: 'anna',
  legIndex: 0,
  place,
  checkout: 40,
  dartsThrown: 15,
});

const first = () => 0;
const SCORE = { text: 'sto', clip: 'scores/100.mp3' };
const REQUIRED_24 = { text: 'Wymagane dwadzieścia cztery', clip: 'required/24.mp3' };
const REQUIRED_24_PARTS = [
  { text: 'Wymagane', clip: 'events/required_prefix.mp3' },
  { text: 'dwadzieścia cztery', clip: 'scores/24.mp3' },
];

describe('announcementFor with turn_started', () => {
  it('ends with the full Polish sentence by default', () => {
    expect(announcementFor([turn(100), started(24)], [], first)).toEqual({ kind: 'score', parts: [SCORE, REQUIRED_24] });
  });

  it('ends with the full English sentence and the same clip', () => {
    expect(announcementFor([turn(100), started(24)], [], first, { language: 'en' })).toEqual({
      kind: 'score',
      parts: [
        { text: 'one hundred', clip: 'scores/100.mp3' },
        { text: 'Required twenty-four', clip: 'required/24.mp3' },
      ],
    });
  });

  it('joins the intro and the number with requiredSentenceClips false', () => {
    expect(announcementFor([turn(100), started(24)], [], first, { requiredSentenceClips: false })).toEqual({
      kind: 'score',
      parts: [SCORE, ...REQUIRED_24_PARTS],
    });
  });

  it('joins the English intro and number with requiredSentenceClips false', () => {
    expect(announcementFor([turn(100), started(24)], [], first, { requiredSentenceClips: false, language: 'en' })?.parts.slice(1)).toEqual([
      { text: 'Required', clip: 'events/required_prefix.mp3' },
      { text: 'twenty-four', clip: 'scores/24.mp3' },
    ]);
  });

  it.each([
    [2, 'Wymagane dwa'],
    [170, 'Wymagane sto siedemdziesiąt'],
  ])('announces the boundary score %i', (remaining, text) => {
    expect(announcementFor([turn(100), started(remaining)], [], first)?.parts).toEqual([
      SCORE,
      { text, clip: `required/${remaining}.mp3` },
    ]);
  });

  it.each([1, 171, 301, ...EXCLUDED])('does not announce %i', (remaining) => {
    for (const requiredSentenceClips of [true, false]) {
      expect(announcementFor([turn(100), started(remaining)], [], first, { requiredSentenceClips })).toEqual({
        kind: 'score',
        parts: [SCORE],
      });
    }
  });

  it('comes after the achievements', () => {
    expect(announcementFor([turn(100), started(24)], ['turn_record', 'first_100'], first)).toEqual({
      kind: 'score',
      parts: [
        SCORE,
        { text: 'Pierwsza setka', clip: 'events/first_100.mp3' },
        { text: 'Nowy rekord tury', clip: 'events/achievement_turn_record.mp3' },
        REQUIRED_24,
      ],
    });
  });

  it('comes after the zero comment', () => {
    expect(announcementFor([turn(0), started(24)], [], first, { zeroComments: true })).toEqual({
      kind: 'score',
      parts: [{ text: 'zero', clip: 'scores/0.mp3' }, { text: 'Tarcza wisi trochę wyżej', clip: 'events/zero_1.mp3' }, REQUIRED_24],
    });
  });

  it.each<[string, DomainEvent[], string, { text: string; clip: string }]>([
    ['a bust', [bust], 'bust', { text: 'Bust', clip: 'events/bust_1.mp3' }],
    ['the first casual place', [turn(40), finished(1)], 'winner', { text: 'Zwycięzca', clip: 'events/winner_1.mp3' }],
    ['the second casual place', [turn(40), finished(2)], 'game_shot', { text: 'Game shot', clip: 'events/game_shot.mp3' }],
  ])('comes after %s and keeps its kind', (_name, events, kind, main) => {
    expect(announcementFor([...events, started(24)], [], first)).toEqual({ kind, parts: [main, REQUIRED_24] });
    expect(announcementFor([...events, started(24)], [], first, { requiredSentenceClips: false })).toEqual({
      kind,
      parts: [main, ...REQUIRED_24_PARTS],
    });
  });

  it('stays silent about the starting score of the next leg', () => {
    expect(announcementFor([turn(40), legWon, started(301)], [], first)).toEqual({
      kind: 'game_shot',
      parts: [{ text: 'Game shot', clip: 'events/game_shot.mp3' }],
    });
  });

  it('gives the same result without turn_started for both values of the option', () => {
    for (const requiredSentenceClips of [true, false]) {
      expect(announcementFor([turn(100)], ['first_100'], first, { requiredSentenceClips })).toEqual({
        kind: 'score',
        parts: [SCORE, { text: 'Pierwsza setka', clip: 'events/first_100.mp3' }],
      });
      expect(announcementFor([], ['first_100'], first, { requiredSentenceClips })).toBeNull();
    }
  });

  it('gives the kind required without a main part and keeps the achievements silent', () => {
    expect(announcementFor([started(24)], ['first_100'], first)).toEqual({ kind: 'required', parts: [REQUIRED_24] });
    expect(announcementFor([started(24)], [], first, { requiredSentenceClips: false })).toEqual({
      kind: 'required',
      parts: REQUIRED_24_PARTS,
    });
  });

  it('gives null without a main part for a score out of range', () => {
    expect(announcementFor([started(301)], ['first_100'], first)).toBeNull();
  });

  it('never calls random', () => {
    const random = vi.fn(() => 0);
    announcementFor([turn(100), started(24)], [], random);
    announcementFor([turn(100), started(24)], [], random, { requiredSentenceClips: false });
    expect(random).not.toHaveBeenCalled();
  });
});

describe('required-speech', () => {
  it('lists the 162 scores in ascending order', () => {
    const scores = requiredScores();
    expect(scores).toHaveLength(162);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    expect(scores[0]).toBe(2);
    expect(scores.at(-1)).toBe(170);
    for (const score of EXCLUDED) {
      expect(scores).not.toContain(score);
    }
  });

  it('lists the same scores as the Finisher targets', () => {
    expect(requiredScores()).toEqual(Array.from({ length: 201 }, (_, score) => score).filter(isThreeDartCheckout));
  });

  it('accepts exactly the listed scores', () => {
    const accepted = Array.from({ length: 502 }, (_, score) => score).filter(isRequiredScore);
    expect(accepted).toEqual(requiredScores());
    expect(isRequiredScore(-2)).toBe(false);
    expect(isRequiredScore(2.5)).toBe(false);
  });

  it('builds the text from the texts and numbers of the language', () => {
    expect(requiredText(24, pl, spokenNumber)).toBe('Wymagane dwadzieścia cztery');
    expect(requiredText(24, en, spokenNumberEn)).toBe('Required twenty-four');
  });

  it('keeps its clips out of the clips preloaded for every voice', () => {
    expect(EVENT_CLIPS).toHaveLength(16);
    for (const clip of [REQUIRED_PREFIX_CLIP, ...requiredScores().map(requiredClip)]) {
      expect(EVENT_CLIPS).not.toContain(clip);
    }
  });
});
