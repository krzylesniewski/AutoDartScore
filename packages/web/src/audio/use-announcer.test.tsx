import type { LiveMessage, MatchSnapshot } from '@autoscore/schema';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAnnouncer } from './use-announcer';

const { speech, player, createRecordedSpeaker } = vi.hoisted(() => {
  const speech = { speak: vi.fn(), cancel: vi.fn(), preload: vi.fn(), setVoice: vi.fn() };
  return {
    speech,
    player: { play: vi.fn(() => 0), stop: vi.fn(), close: vi.fn() },
    createRecordedSpeaker: vi.fn<(...args: unknown[]) => typeof speech>(() => speech),
  };
});

vi.mock('./recorded-speaker', () => ({ createRecordedSpeaker }));
vi.mock('./web-audio-effect-player', () => ({ createWebAudioEffectPlayer: () => player }));

const MATCH_ID = 'm_1';
// Announcer nie zagląda do snapshotu, więc wystarczy pusta atrapa.
const state = {} as MatchSnapshot;

// Bust daje i efekt, i komunikat głosowy.
const bustBatch: LiveMessage[] = [
  {
    type: 'bust',
    matchId: MATCH_ID,
    eventSeq: 5,
    playerId: 'anna',
    legIndex: 0,
    turnIndex: 1,
    darts: [{ segment: 20, multiplier: 3 }],
    remaining: 40,
  },
  { type: 'state_updated', matchId: MATCH_ID, eventSeq: 5, state },
];

function send(onLiveMessage: (message: LiveMessage) => void): void {
  act(() => {
    for (const message of bustBatch) {
      onLiveMessage(message);
    }
    vi.runAllTimers();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  localStorage.clear();
});

describe('useAnnouncer', () => {
  it('passes a live message after mount to the announcer', () => {
    const { result } = renderHook(useAnnouncer);
    expect(speech.preload).toHaveBeenCalledTimes(1);
    send(result.current.onLiveMessage);
    expect(player.play).toHaveBeenCalledWith('bust');
    expect(speech.speak).toHaveBeenCalledTimes(1);
  });

  it('plays nothing with both switches off', () => {
    localStorage.setItem('autoscore.voice', 'off');
    localStorage.setItem('autoscore.effects', 'off');
    const { result } = renderHook(useAnnouncer);
    send(result.current.onLiveMessage);
    expect(player.play).not.toHaveBeenCalled();
    expect(speech.speak).not.toHaveBeenCalled();
  });

  it('stops the announcer and closes the player on unmount', () => {
    const { unmount } = renderHook(useAnnouncer);
    expect(player.close).not.toHaveBeenCalled();
    unmount();
    expect(speech.cancel).toHaveBeenCalled();
    expect(player.stop).toHaveBeenCalled();
    expect(player.close).toHaveBeenCalledTimes(1);
  });

  it('creates the speaker with the original recordings by default', () => {
    renderHook(useAnnouncer);
    expect(createRecordedSpeaker.mock.calls[0]?.[2]).toBe('og');
  });

  it('creates the speaker with the stored voice', () => {
    localStorage.setItem('autoscore.announcerVoice', 'en-f');
    renderHook(useAnnouncer);
    expect(createRecordedSpeaker.mock.calls[0]?.[2]).toBe('en-f');
  });

  it('switches the voice and the language when the stored voice changes', () => {
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, turnBatch(6, 128));
    expect(speech.setVoice).not.toHaveBeenCalled();
    expect(spokenText()).toBe('sto dwadzieścia osiem');

    localStorage.setItem('autoscore.announcerVoice', 'en-m');
    sendBatch(result.current.onLiveMessage, turnBatch(7, 128));
    expect(speech.setVoice).toHaveBeenCalledExactlyOnceWith('en-m');
    expect(spokenText()).toBe('one hundred and twenty-eight');
  });

  it('reads Snajper with the synthesizer for the original voice', () => {
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, sniperMissBatch(8));
    expect(speech.speak).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'sniper_miss', parts: [{ text: 'Pudło', clip: null }] }),
    );
  });

  it('plays the Snajper clip for a recorded voice', () => {
    localStorage.setItem('autoscore.announcerVoice', 'pl-m');
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, sniperMissBatch(8));
    expect(speech.speak).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'sniper_miss', parts: [{ text: 'Pudło', clip: 'events/sniper_miss_1.mp3' }] }),
    );
  });

  const TOTAL = { text: 'sześćdziesiąt', clip: 'scores/60.mp3' };
  const JOINED = [TOTAL, { text: 'Wymagane', clip: 'events/required_prefix.mp3' }, { text: 'czterdzieści', clip: 'scores/40.mp3' }];
  const SENTENCE = [TOTAL, { text: 'Wymagane czterdzieści', clip: 'required/40.mp3' }];

  it('joins the intro and the number of the required score for the original voice', () => {
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, requiredBatch(9));
    expect(speech.speak).toHaveBeenCalledExactlyOnceWith({ kind: 'score', parts: JOINED });
  });

  it('plays one sentence clip of the required score for a recorded voice', () => {
    localStorage.setItem('autoscore.announcerVoice', 'pl-m');
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, requiredBatch(9));
    expect(speech.speak).toHaveBeenCalledExactlyOnceWith({ kind: 'score', parts: SENTENCE });
  });

  it('switches the form of the required score when the stored voice changes', () => {
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, requiredBatch(9));
    localStorage.setItem('autoscore.announcerVoice', 'pl-m');
    sendBatch(result.current.onLiveMessage, requiredBatch(10));
    expect(speech.speak.mock.calls).toEqual([[{ kind: 'score', parts: JOINED }], [{ kind: 'score', parts: SENTENCE }]]);
  });

  it('reads a failed Finisher attempt with the synthesizer and the required score with clips for the original voice', () => {
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, finisherFailedBatch(11));
    sendBatch(result.current.onLiveMessage, finisherStartedBatch(12));
    expect(speech.speak.mock.calls).toEqual([
      [{ kind: 'finisher_failed', parts: [{ text: 'Nie tym razem', clip: null }] }],
      [{ kind: 'required', parts: JOINED.slice(1) }],
    ]);
  });

  it('plays the Finisher clips for a recorded voice', () => {
    localStorage.setItem('autoscore.announcerVoice', 'pl-m');
    const { result } = renderHook(useAnnouncer);
    sendBatch(result.current.onLiveMessage, finisherFailedBatch(11));
    sendBatch(result.current.onLiveMessage, finisherStartedBatch(12));
    expect(speech.speak.mock.calls).toEqual([
      [{ kind: 'finisher_failed', parts: [{ text: 'Nie tym razem', clip: 'events/finisher_failed_1.mp3' }] }],
      [{ kind: 'required', parts: SENTENCE.slice(1) }],
    ]);
  });
});

function sniperMissBatch(eventSeq: number): LiveMessage[] {
  return [
    { type: 'sniper_missed', matchId: MATCH_ID, eventSeq, playerId: 'anna', targetIndex: 0, darts: 1 },
    { type: 'state_updated', matchId: MATCH_ID, eventSeq, state },
  ];
}

function finisherFailedBatch(eventSeq: number): LiveMessage[] {
  return [
    { type: 'finisher_failed', matchId: MATCH_ID, eventSeq, playerId: 'anna', targetIndex: 0, attempts: 1 },
    { type: 'state_updated', matchId: MATCH_ID, eventSeq, state },
  ];
}

function finisherStartedBatch(eventSeq: number): LiveMessage[] {
  return [
    { type: 'finisher_target_started', matchId: MATCH_ID, eventSeq, targetIndex: 1, target: 40 },
    { type: 'state_updated', matchId: MATCH_ID, eventSeq, state },
  ];
}

function requiredBatch(eventSeq: number): LiveMessage[] {
  return turnBatch(eventSeq, 60, [{ type: 'turn_started', matchId: MATCH_ID, eventSeq, playerId: 'bartek', remaining: 40 }]);
}

function turnBatch(eventSeq: number, total: number, next: LiveMessage[] = []): LiveMessage[] {
  return [
    {
      type: 'turn_completed',
      matchId: MATCH_ID,
      eventSeq,
      playerId: 'anna',
      legIndex: 0,
      turnIndex: 1,
      darts: [{ segment: 20, multiplier: 3 }],
      total,
      remaining: 100,
    },
    ...next,
    { type: 'state_updated', matchId: MATCH_ID, eventSeq, state },
  ];
}

function sendBatch(onLiveMessage: (message: LiveMessage) => void, batch: LiveMessage[]): void {
  act(() => {
    for (const message of batch) {
      onLiveMessage(message);
    }
    vi.runAllTimers();
  });
}

function spokenText(): string | undefined {
  const announcement = speech.speak.mock.lastCall?.[0] as { parts: { text: string }[] } | undefined;
  return announcement?.parts[0]?.text;
}
