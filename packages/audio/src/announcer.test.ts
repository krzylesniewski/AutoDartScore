import type { AchievementKind, LiveMessage, MatchSnapshot } from '@autoscore/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { createAnnouncer, type Announcement, type Announcer, type Speaker } from './index.js';
import { afterEach, vi } from 'vitest';
import type { EffectPlayer, SoundEffect } from './index.js';

const MATCH_ID = 'm_1';
// Stały wybór wariantu, żeby nagrania bust i zwycięzcy były przewidywalne.
const firstVariant = () => 0;

class FakeSpeaker implements Speaker {
  calls: string[] = [];

  speak(announcement: Announcement): void {
    this.calls.push(`speak:${announcement.parts.map((part) => `${part.clip ?? ''}|${part.text}`).join(' + ')}`);
  }

  cancel(): void {
    this.calls.push('cancel');
  }
}

// Announcer nie zagląda do snapshotu, więc wystarczy pusta atrapa.
const state = {} as MatchSnapshot;

const stateUpdated = (eventSeq: number): LiveMessage => ({ type: 'state_updated', matchId: MATCH_ID, eventSeq, state });
const throwRegistered = (eventSeq: number): LiveMessage => ({
  type: 'throw_registered',
  matchId: MATCH_ID,
  eventSeq,
  throw: {
    id: `t_${eventSeq}`,
    eventId: `e_${eventSeq}`,
    matchId: MATCH_ID,
    source: 'keypad',
    sequence: eventSeq,
    segment: 20,
    multiplier: 3,
    confidence: 1,
    detectedAt: '2026-10-15T18:30:12.345Z',
    receivedAt: '2026-10-15T18:30:12.345Z',
  },
});
const turnCompleted = (eventSeq: number, total: number): LiveMessage => ({
  type: 'turn_completed',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'anna',
  legIndex: 0,
  turnIndex: 1,
  darts: [{ segment: 20, multiplier: 3 }],
  total,
  remaining: 301,
});
const bust = (eventSeq: number): LiveMessage => ({
  type: 'bust',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'anna',
  legIndex: 0,
  turnIndex: 1,
  darts: [{ segment: 20, multiplier: 3 }],
  remaining: 40,
});

const turnStarted = (eventSeq: number, remaining: number): LiveMessage => ({
  type: 'turn_started',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'bartek',
  remaining,
});

const achievement = (eventSeq: number, kind: AchievementKind): LiveMessage => ({
  type: 'achievement',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'anna',
  kind,
  value: 140,
  previous: kind.startsWith('first_') ? null : 100,
});

function turnBatch(eventSeq: number, total: number): LiveMessage[] {
  return [throwRegistered(eventSeq), turnCompleted(eventSeq, total), stateUpdated(eventSeq)];
}

let speaker: FakeSpeaker;
let announcer: Announcer;

function send(messages: LiveMessage[]): void {
  for (const message of messages) {
    announcer.handle(message);
  }
}

beforeEach(() => {
  speaker = new FakeSpeaker();
  announcer = createAnnouncer(speaker, undefined, firstVariant);
});

describe('createAnnouncer', () => {
  it('speaks a full throw batch once, after state_updated', () => {
    announcer.handle(throwRegistered(5));
    announcer.handle(turnCompleted(5, 100));
    expect(speaker.calls).toEqual([]);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto']);
  });

  it('stays silent on a mid-turn batch', () => {
    send([throwRegistered(5), stateUpdated(5)]);
    expect(speaker.calls).toEqual([]);
  });

  it('stays silent on a connect state_updated', () => {
    announcer.handle(stateUpdated(4));
    expect(speaker.calls).toEqual([]);
  });

  it('drops buffered events when state_updated has another eventSeq', () => {
    send([turnCompleted(5, 100), stateUpdated(6)]);
    expect(speaker.calls).toEqual([]);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual([]);
  });

  it('drops buffered events when events with another eventSeq arrive', () => {
    send([turnCompleted(5, 100), bust(6), stateUpdated(6)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:events/bust_1.mp3|Bust']);
  });

  it('speaks the achievement parts after the main part', () => {
    send([throwRegistered(5), turnCompleted(5, 140), achievement(5, 'first_140'), achievement(5, 'turn_record'), stateUpdated(5)]);
    expect(speaker.calls).toEqual([
      'cancel',
      'speak:scores/140.mp3|sto czterdzieści + events/first_140.mp3|Pierwsze sto czterdzieści + events/achievement_turn_record.mp3|Nowy rekord tury',
    ]);
  });

  it('speaks the zero comment after zero', () => {
    announcer = createAnnouncer(speaker, undefined, firstVariant, { zeroComments: () => true });
    send(turnBatch(5, 0));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/0.mp3|zero + events/zero_1.mp3|Tarcza wisi trochę wyżej']);
  });

  it('speaks only zero without options', () => {
    send(turnBatch(5, 0));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/0.mp3|zero']);
  });

  it('reads the zeroComments getter at each flush', () => {
    let zeroComments = false;
    announcer = createAnnouncer(speaker, undefined, firstVariant, { zeroComments: () => zeroComments });
    send(turnBatch(5, 0));
    zeroComments = true;
    send(turnBatch(6, 0));
    expect(speaker.calls).toEqual([
      'cancel',
      'speak:scores/0.mp3|zero',
      'cancel',
      'speak:scores/0.mp3|zero + events/zero_1.mp3|Tarcza wisi trochę wyżej',
    ]);
  });

  it('reads the language getter at each flush', () => {
    let language: 'pl' | 'en' = 'pl';
    announcer = createAnnouncer(speaker, undefined, firstVariant, { language: () => language });
    send(turnBatch(5, 100));
    language = 'en';
    send(turnBatch(6, 128));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto', 'cancel', 'speak:scores/128.mp3|one hundred and twenty-eight']);
  });

  it('drops an achievement with another eventSeq', () => {
    send([achievement(4, 'turn_record'), throwRegistered(5), turnCompleted(5, 100), achievement(6, 'checkout_record'), stateUpdated(5)]);
    expect(speaker.calls).toEqual([]);
    send(turnBatch(7, 100));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto']);
  });

  it('drops achievements buffered before an event with another eventSeq', () => {
    send([achievement(4, 'turn_record'), throwRegistered(5), turnCompleted(5, 100), stateUpdated(5)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto']);
  });

  it('cancels the running announcement on throw_undone', () => {
    send([turnCompleted(5, 140), achievement(5, 'turn_record'), stateUpdated(5)]);
    announcer.handle({ type: 'throw_undone', matchId: MATCH_ID, eventSeq: 6, throwId: 't_5' });
    expect(speaker.calls).toEqual([
      'cancel',
      'speak:scores/140.mp3|sto czterdzieści + events/achievement_turn_record.mp3|Nowy rekord tury',
      'cancel',
    ]);
  });

  it('does not cancel the running announcement on a later state_updated without an announcement', () => {
    send([turnCompleted(5, 140), achievement(5, 'turn_record'), stateUpdated(5)]);
    send([throwRegistered(6), stateUpdated(6)]);
    send([throwRegistered(7), stateUpdated(7)]);
    expect(speaker.calls).toEqual([
      'cancel',
      'speak:scores/140.mp3|sto czterdzieści + events/achievement_turn_record.mp3|Nowy rekord tury',
    ]);
  });

  it('cancels and drops the buffer on throw_undone', () => {
    announcer.handle(turnCompleted(5, 100));
    announcer.handle({ type: 'throw_undone', matchId: MATCH_ID, eventSeq: 6, throwId: 't_5' });
    expect(speaker.calls).toEqual(['cancel']);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual(['cancel']);
  });

  it('cancels the previous announcement before speaking the next one', () => {
    send(turnBatch(5, 100));
    send([throwRegistered(6), bust(6), stateUpdated(6)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto', 'cancel', 'speak:events/bust_1.mp3|Bust']);
  });

  it('passes the injected random to the clip choice', () => {
    announcer = createAnnouncer(speaker, undefined, () => 0.999);
    send([throwRegistered(5), bust(5), stateUpdated(5)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:events/bust_3.mp3|Bust']);
  });

  it('cancels on stop and still speaks a batch handled after it', () => {
    announcer.handle(turnCompleted(5, 100));
    announcer.stop();
    expect(speaker.calls).toEqual(['cancel']);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual(['cancel']);
    send(turnBatch(6, 45));
    expect(speaker.calls).toEqual(['cancel', 'cancel', 'speak:scores/45.mp3|czterdzieści pięć']);
  });
});

describe('createAnnouncer with the required score', () => {
  const requiredBatch = (eventSeq: number): LiveMessage[] => [
    throwRegistered(eventSeq),
    turnCompleted(eventSeq, 100),
    turnStarted(eventSeq, 24),
    stateUpdated(eventSeq),
  ];
  const SENTENCE = 'speak:scores/100.mp3|sto + required/24.mp3|Wymagane dwadzieścia cztery';
  const JOINED = 'speak:scores/100.mp3|sto + events/required_prefix.mp3|Wymagane + scores/24.mp3|dwadzieścia cztery';

  it('speaks the total and the required score in one announcement', () => {
    send(requiredBatch(5));
    expect(speaker.calls).toEqual(['cancel', SENTENCE]);
  });

  it('reads the requiredSentenceClips getter at each flush', () => {
    let sentenceClips = false;
    announcer = createAnnouncer(speaker, undefined, firstVariant, { requiredSentenceClips: () => sentenceClips });
    send(requiredBatch(5));
    sentenceClips = true;
    send(requiredBatch(6));
    expect(speaker.calls).toEqual(['cancel', JOINED, 'cancel', SENTENCE]);
  });

  it('does not repeat the required score on an undo and speaks it when the turn ends again', () => {
    send(requiredBatch(5));
    send([{ type: 'throw_undone', matchId: MATCH_ID, eventSeq: 6, throwId: 't_5' }, stateUpdated(6)]);
    expect(speaker.calls).toEqual(['cancel', SENTENCE, 'cancel']);
    send(requiredBatch(7));
    expect(speaker.calls).toEqual(['cancel', SENTENCE, 'cancel', 'cancel', SENTENCE]);
  });
});

const reviewed = (eventSeq: number, status: 'pending' | 'confirmed') => ({
  id: `t_${eventSeq}`,
  sequence: eventSeq,
  source: 'camera-1',
  confidence: 0.5,
  reading: { segment: 20, multiplier: 3 } as const,
  value: { segment: 20, multiplier: 3 } as const,
  status,
  scoring: status === 'pending' ? ('waiting' as const) : ('counted' as const),
  review: {
    reason: 'low_confidence' as const,
    flaggedBy: 'system' as const,
    candidates: [],
    resolved: status === 'pending' ? null : { segment: 20, multiplier: 3 as const, by: 'player' as const, at: '2026-10-15T18:31:00.000Z' },
  },
});
const throwFlagged = (eventSeq: number): LiveMessage => ({
  type: 'throw_flagged',
  matchId: MATCH_ID,
  eventSeq,
  throw: reviewed(eventSeq, 'pending'),
});
const throwVerified = (eventSeq: number): LiveMessage => ({
  type: 'throw_verified',
  matchId: MATCH_ID,
  eventSeq,
  throw: reviewed(eventSeq, 'confirmed'),
});

describe('createAnnouncer with throw review', () => {
  it.each([
    ['throw_flagged', throwFlagged],
    ['throw_verified', throwVerified],
  ])('stays silent on %s alone and on its batch without domain events', (_name, message) => {
    announcer.handle(message(5));
    expect(speaker.calls).toEqual([]);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual([]);
  });

  it('does not cancel a running announcement on throw_flagged', () => {
    send(turnBatch(5, 100));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto']);
    send([throwRegistered(7), throwFlagged(7), stateUpdated(7)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto']);
  });

  it('speaks a held turn once, on the state_updated after the verification', () => {
    send([throwRegistered(2), throwFlagged(2), stateUpdated(2)]);
    send([throwRegistered(3), stateUpdated(3)]);
    send([throwRegistered(4), stateUpdated(4)]);
    expect(speaker.calls).toEqual([]);

    announcer.handle(throwVerified(5));
    announcer.handle(turnCompleted(5, 180));
    expect(speaker.calls).toEqual([]);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/180.mp3|sto osiemdziesiąt']);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/180.mp3|sto osiemdziesiąt']);
  });

  it('keeps the buffered events of the same batch on throw_verified', () => {
    send([turnCompleted(6, 60), throwVerified(6), stateUpdated(6)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/60.mp3|sześćdziesiąt']);
  });
});

class FakeEffectPlayer implements EffectPlayer {
  calls: string[] = [];

  constructor(private readonly durationMs: number) {}

  play(effect: SoundEffect): number {
    this.calls.push(`play:${effect}`);
    return this.durationMs;
  }

  stop(): void {
    this.calls.push('stop');
  }
}

const EFFECT_MS = 500;

const legWon = (eventSeq: number): LiveMessage => ({
  type: 'leg_won',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'anna',
  legIndex: 0,
  checkout: 40,
  dartsThrown: 15,
});
const matchWon = (eventSeq: number): LiveMessage => ({
  type: 'match_won',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'anna',
  legsWon: { anna: 2, bartek: 0 },
});
const bustBatch = (eventSeq: number): LiveMessage[] => [throwRegistered(eventSeq), bust(eventSeq), stateUpdated(eventSeq)];

describe('createAnnouncer with effects', () => {
  let effects: FakeEffectPlayer;

  beforeEach(() => {
    vi.useFakeTimers();
    effects = new FakeEffectPlayer(EFFECT_MS);
    announcer = createAnnouncer(speaker, effects, firstVariant);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('plays the effect first and speaks after it ends', () => {
    send(bustBatch(5));
    expect(effects.calls).toEqual(['stop', 'play:bust']);
    expect(speaker.calls).toEqual(['cancel']);
    vi.advanceTimersByTime(EFFECT_MS - 1);
    expect(speaker.calls).toEqual(['cancel']);
    vi.advanceTimersByTime(1);
    expect(speaker.calls).toEqual(['cancel', 'speak:events/bust_1.mp3|Bust']);
  });

  it('plays the long fanfare before Zwycięzca', () => {
    send([throwRegistered(5), turnCompleted(5, 40), legWon(5), matchWon(5), stateUpdated(5)]);
    expect(effects.calls).toEqual(['stop', 'play:fanfare_long']);
    vi.advanceTimersByTime(EFFECT_MS);
    expect(speaker.calls).toEqual(['cancel', 'speak:events/winner_1.mp3|Zwycięzca']);
  });

  it('plays no effect on a plain turn and speaks at once', () => {
    send(turnBatch(5, 100));
    expect(effects.calls).toEqual(['stop']);
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto']);
  });

  it('speaks at once when the player returns 0', () => {
    announcer = createAnnouncer(speaker, new FakeEffectPlayer(0), firstVariant);
    send(bustBatch(5));
    expect(speaker.calls).toEqual(['cancel', 'speak:events/bust_1.mp3|Bust']);
  });

  it('stops the effect and drops the pending speech on throw_undone', () => {
    send(bustBatch(5));
    announcer.handle({ type: 'throw_undone', matchId: MATCH_ID, eventSeq: 6, throwId: 't_5' });
    expect(effects.calls).toEqual(['stop', 'play:bust', 'stop']);
    vi.advanceTimersByTime(EFFECT_MS * 2);
    expect(speaker.calls).toEqual(['cancel', 'cancel']);
  });

  it('stops the effect and drops the pending speech on stop', () => {
    send(bustBatch(5));
    announcer.stop();
    expect(effects.calls).toEqual(['stop', 'play:bust', 'stop']);
    vi.advanceTimersByTime(EFFECT_MS * 2);
    expect(speaker.calls).toEqual(['cancel', 'cancel']);
  });

  it('cancels the pending speech and effect when the next announcement arrives', () => {
    send(bustBatch(5));
    vi.advanceTimersByTime(EFFECT_MS / 2);
    send(turnBatch(6, 45));
    expect(effects.calls).toEqual(['stop', 'play:bust', 'stop']);
    expect(speaker.calls).toEqual(['cancel', 'cancel', 'speak:scores/45.mp3|czterdzieści pięć']);
    vi.advanceTimersByTime(EFFECT_MS * 2);
    expect(speaker.calls).toEqual(['cancel', 'cancel', 'speak:scores/45.mp3|czterdzieści pięć']);
  });

  it('keeps the pending speech and effect through a mid-turn batch', () => {
    send(bustBatch(5));
    send([throwRegistered(6), stateUpdated(6)]);
    expect(effects.calls).toEqual(['stop', 'play:bust']);
    vi.advanceTimersByTime(EFFECT_MS);
    expect(speaker.calls).toEqual(['cancel', 'speak:events/bust_1.mp3|Bust']);
  });
});

const sniperMissed = (eventSeq: number, darts: number): LiveMessage => ({
  type: 'sniper_missed',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'anna',
  targetIndex: 0,
  darts,
});
const sniperHit = (eventSeq: number, darts: number): LiveMessage => ({
  type: 'sniper_hit',
  matchId: MATCH_ID,
  eventSeq,
  playerId: 'anna',
  targetIndex: 0,
  darts,
});
const sniperTargetStarted = (eventSeq: number): LiveMessage => ({
  type: 'sniper_target_started',
  matchId: MATCH_ID,
  eventSeq,
  targetIndex: 1,
  target: { segment: 20, multiplier: 2 },
});
const sniperFinished = (eventSeq: number): LiveMessage => ({
  type: 'sniper_finished',
  matchId: MATCH_ID,
  eventSeq,
  ranking: [{ playerId: 'anna', place: 1, targetsHit: 2, darts: 5 }],
});
const throwUndone = (eventSeq: number): LiveMessage => ({ type: 'throw_undone', matchId: MATCH_ID, eventSeq, throwId: 't_4' });

const SPOKEN_MISS = 'speak:events/sniper_miss_1.mp3|Pudło';

describe('createAnnouncer with Snajper', () => {
  let effects: FakeEffectPlayer;

  beforeEach(() => {
    effects = new FakeEffectPlayer(EFFECT_MS);
    announcer = createAnnouncer(speaker, effects, firstVariant);
  });

  it('speaks a manual miss once', () => {
    send([sniperMissed(5, 1), stateUpdated(5)]);
    expect(speaker.calls).toEqual(['cancel', SPOKEN_MISS]);
  });

  it.each([
    ['throw_registered', throwRegistered],
    ['throw_verified', throwVerified],
  ])('speaks a camera hit batch with %s once, with the three parts in order', (_name, cameraThrow) => {
    send([cameraThrow(5), sniperHit(5, 7), sniperTargetStarted(5), stateUpdated(5)]);
    expect(speaker.calls).toEqual([
      'cancel',
      'speak:events/sniper_hit.mp3|Trafione + scores/7.mp3|siedem + targets/d20.mp3|Double dwadzieścia',
    ]);
  });

  it('speaks Pudło once when a manual step drops a pending camera hit', () => {
    send([throwUndone(5), sniperMissed(6, 1), stateUpdated(6)]);
    expect(speaker.calls).toEqual(['cancel', 'cancel', SPOKEN_MISS]);
  });

  it('speaks nothing new on an undo batch after a spoken miss', () => {
    send([sniperMissed(5, 1), stateUpdated(5)]);
    send([stateUpdated(6)]);
    expect(speaker.calls).toEqual(['cancel', SPOKEN_MISS]);
  });

  it('drops the clips when the sniperClips getter returns false', () => {
    announcer = createAnnouncer(speaker, effects, firstVariant, { sniperClips: () => false });
    send([sniperHit(5, 7), stateUpdated(5)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:|Trafione + |siedem']);
  });

  it('plays no effect for Snajper batches', () => {
    send([sniperMissed(5, 1), stateUpdated(5)]);
    send([throwRegistered(6), sniperHit(6, 2), sniperTargetStarted(6), stateUpdated(6)]);
    send([sniperHit(7, 3), sniperFinished(7), stateUpdated(7)]);
    expect(effects.calls.filter((call) => call.startsWith('play:'))).toEqual([]);
    expect(speaker.calls.filter((call) => call.startsWith('speak:'))).toHaveLength(3);
  });
});

describe('createAnnouncer with Finisher', () => {
  const meta = (eventSeq: number) => ({ matchId: MATCH_ID, eventSeq });
  const failed = (eventSeq: number): LiveMessage => ({
    type: 'finisher_failed',
    ...meta(eventSeq),
    playerId: 'anna',
    targetIndex: 0,
    attempts: 1,
  });
  const closed = (eventSeq: number): LiveMessage => ({
    type: 'finisher_closed',
    ...meta(eventSeq),
    playerId: 'anna',
    targetIndex: 0,
    attempts: 3,
  });
  const skipped = (eventSeq: number): LiveMessage => ({
    type: 'finisher_skipped',
    ...meta(eventSeq),
    playerId: 'anna',
    targetIndex: 0,
    attempts: 1,
  });
  const started = (eventSeq: number): LiveMessage => ({ type: 'finisher_target_started', ...meta(eventSeq), targetIndex: 1, target: 40 });
  const finished = (eventSeq: number): LiveMessage => ({
    type: 'finisher_finished',
    ...meta(eventSeq),
    ranking: [{ playerId: 'anna', place: 1, targetsClosed: 2, attempts: 5 }],
  });
  const SPOKEN_FAILED = 'speak:events/finisher_failed_1.mp3|Nie tym razem';
  let effects: FakeEffectPlayer;

  beforeEach(() => {
    effects = new FakeEffectPlayer(EFFECT_MS);
    announcer = createAnnouncer(speaker, effects, firstVariant);
  });

  it('speaks a success that ends the checkout once, with the three parts in order', () => {
    send([closed(5), started(5), stateUpdated(5)]);
    expect(speaker.calls).toEqual([
      'cancel',
      'speak:events/finisher_closed.mp3|Zamknięte + scores/3.mp3|trzy + required/40.mp3|Wymagane czterdzieści',
    ]);
  });

  it('speaks nothing new on an undo batch after a spoken failed attempt', () => {
    send([failed(5), stateUpdated(5)]);
    send([stateUpdated(6)]);
    expect(speaker.calls).toEqual(['cancel', SPOKEN_FAILED]);
  });

  it('speaks nothing for a skip alone', () => {
    send([skipped(5), stateUpdated(5)]);
    expect(speaker.calls).toEqual([]);
  });

  it('plays no effect for Finisher batches', () => {
    send([failed(5), stateUpdated(5)]);
    send([closed(6), started(6), stateUpdated(6)]);
    send([skipped(7), stateUpdated(7)]);
    send([closed(8), finished(8), stateUpdated(8)]);
    expect(effects.calls.filter((call) => call.startsWith('play:'))).toEqual([]);
    expect(speaker.calls.filter((call) => call.startsWith('speak:'))).toHaveLength(3);
  });
});

describe('createAnnouncer with checkout practice', () => {
  const tripleMiss = (eventSeq: number): LiveMessage => ({ type: 'checkout_triple_miss', matchId: MATCH_ID, eventSeq, playerId: 'anna' });
  let effects: FakeEffectPlayer;

  beforeEach(() => {
    effects = new FakeEffectPlayer(EFFECT_MS);
    announcer = createAnnouncer(speaker, effects, firstVariant);
  });

  it('speaks a triple miss once, without an effect', () => {
    send([tripleMiss(5), stateUpdated(5)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:events/checkout_triple_miss_1.mp3|Potrójne pudło']);
    expect(effects.calls.filter((call) => call.startsWith('play:'))).toEqual([]);
  });

  it('speaks nothing for a plain attempt or an undo', () => {
    send([stateUpdated(5)]);
    send([tripleMiss(6), stateUpdated(6)]);
    send([stateUpdated(7)]);
    expect(speaker.calls.filter((call) => call.startsWith('speak:'))).toEqual(['speak:events/checkout_triple_miss_1.mp3|Potrójne pudło']);
  });

  it('reads the text without a clip when the sniperClips getter returns false', () => {
    announcer = createAnnouncer(speaker, effects, firstVariant, { sniperClips: () => false });
    send([tripleMiss(5), stateUpdated(5)]);
    expect(speaker.calls).toEqual(['cancel', 'speak:|Potrójne pudło']);
  });
});

describe('createAnnouncer.announce', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('speaks the score of a turn passed directly', () => {
    announcer.announce([
      {
        type: 'turn_completed',
        playerId: 'anna',
        legIndex: 0,
        turnIndex: 1,
        darts: [{ segment: 20, multiplier: 3 }],
        total: 100,
        remaining: 201,
      },
    ]);
    expect(speaker.calls).toEqual(['cancel', 'speak:scores/100.mp3|sto']);
  });

  it('speaks Zwycięzca for a finished match after the long fanfare', () => {
    vi.useFakeTimers();
    const effects = new FakeEffectPlayer(EFFECT_MS);
    announcer = createAnnouncer(speaker, effects, firstVariant);
    announcer.announce([
      {
        type: 'turn_completed',
        playerId: 'anna',
        legIndex: 0,
        turnIndex: 4,
        darts: [{ segment: 20, multiplier: 2 }],
        total: 40,
        remaining: 0,
      },
      { type: 'leg_won', playerId: 'anna', legIndex: 0, checkout: 40, dartsThrown: 13 },
      { type: 'match_won', playerId: 'anna', legsWon: { anna: 1 } },
    ]);
    expect(effects.calls).toEqual(['stop', 'play:fanfare_long']);
    vi.advanceTimersByTime(EFFECT_MS);
    expect(speaker.calls).toEqual(['cancel', 'speak:events/winner_1.mp3|Zwycięzca']);
  });

  it('says nothing for an empty list and drops a half-built WebSocket batch', () => {
    announcer.handle(turnCompleted(5, 60));
    announcer.announce([]);
    announcer.handle(stateUpdated(5));
    expect(speaker.calls).toEqual([]);
  });
});
