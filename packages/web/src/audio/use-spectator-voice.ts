import { createAnnouncer, type Announcer } from '@autoscore/audio';
import type { DomainEvent } from '@autoscore/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readAnnouncerVoice, voiceLanguage, type AnnouncerVoice } from './announcer-voice';
import { createRecordedSpeaker, type RecordedSpeaker } from './recorded-speaker';
import { readEffectsEnabled, readZeroCommentsEnabled } from './use-announcer';
import { createWebAudioEffectPlayer, type WebAudioEffectPlayer } from './web-audio-effect-player';
import { createWebSpeechSpeaker } from './web-speech-speaker';

// Osobny klucz niż głos ekranu gry: kibic włącza głos sam, a gra przy tarczy ma swój przełącznik.
export const SPECTATOR_VOICE_STORAGE_KEY = 'autoscore.spectatorVoice';

export interface UseSpectatorVoice {
  readonly enabled: boolean;
  setEnabled(next: boolean): void;
  announce(events: readonly DomainEvent[]): void;
}

// Domyślnie wyłączony, żeby kilka telefonów w sali nie mówiło naraz. Tylko zapisane 'on' go włącza.
export function readSpectatorVoiceEnabled(): boolean {
  try {
    return localStorage.getItem(SPECTATOR_VOICE_STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

function writeSpectatorVoiceEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SPECTATOR_VOICE_STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // Ustawienie zostaje tylko do przeładowania strony.
  }
}

interface AudioOutput {
  readonly announcer: Announcer;
  readonly speech: RecordedSpeaker;
  readonly player: WebAudioEffectPlayer;
  voice: AnnouncerVoice;
}

// Lektor z Ustawień tego urządzenia, efekty według ich przełącznika, ale tylko przy włączonym głosie kibica.
// Wyjście audio powstaje dopiero przy włączeniu (kliknięcie odblokowuje dźwięk w przeglądarce), więc wyłączony głos
// nie pobiera nagrań. Zapisane 'on' tworzy je od razu po wejściu na stronę.
export function useSpectatorVoice(): UseSpectatorVoice {
  const [enabled, setEnabledState] = useState(readSpectatorVoiceEnabled);
  const enabledRef = useRef(enabled);
  const audio = useRef<AudioOutput | null>(null);

  const ensureAudio = useCallback((): AudioOutput => {
    if (audio.current !== null) {
      return audio.current;
    }
    const voice = readAnnouncerVoice();
    const output: { current: AudioOutput | null } = { current: null };
    const language = () => voiceLanguage(output.current?.voice ?? voice);
    const speech = createRecordedSpeaker(createWebSpeechSpeaker(language), undefined, voice);
    const player = createWebAudioEffectPlayer();
    const announcer = createAnnouncer(
      speech,
      {
        play(effect) {
          return readEffectsEnabled() ? player.play(effect) : 0;
        },
        stop() {
          player.stop();
        },
      },
      Math.random,
      { zeroComments: readZeroCommentsEnabled, language },
    );
    output.current = { announcer, speech, player, voice };
    audio.current = output.current;
    speech.preload();
    return output.current;
  }, []);

  useEffect(() => {
    if (enabledRef.current) {
      ensureAudio();
    }
    return () => {
      audio.current?.announcer.stop();
      audio.current?.player.close();
      audio.current = null;
    };
  }, [ensureAudio]);

  const setEnabled = useCallback(
    (next: boolean) => {
      writeSpectatorVoiceEnabled(next);
      enabledRef.current = next;
      if (next) {
        ensureAudio();
      } else {
        audio.current?.announcer.stop();
      }
      setEnabledState(next);
    },
    [ensureAudio],
  );

  const announce = useCallback(
    (events: readonly DomainEvent[]) => {
      if (!enabledRef.current || events.length === 0) {
        return;
      }
      const output = ensureAudio();
      // Lektora zmienia się w Ustawieniach, więc czytamy go przy każdym odczycie, jak ekran gry.
      const voice = readAnnouncerVoice();
      if (voice !== output.voice) {
        output.voice = voice;
        output.speech.setVoice(voice);
      }
      output.announcer.announce(events);
    },
    [ensureAudio],
  );

  return { enabled, setEnabled, announce };
}
