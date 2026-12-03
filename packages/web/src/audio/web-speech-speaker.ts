import type { AnnouncerLanguage } from '@autoscore/audio';

// Płci głosu Web Speech API nie da się wybrać pewnie, więc dobieramy tylko język.
const LANGS: Readonly<Record<AnnouncerLanguage, string>> = { pl: 'pl-PL', en: 'en-GB' };

function pickVoice(voices: readonly SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | undefined {
  const prefix = lang.slice(0, 2);
  return (
    voices.find((candidate) => candidate.lang.replace('_', '-') === lang) ?? voices.find((candidate) => candidate.lang.startsWith(prefix))
  );
}

// jsdom i starsze przeglądarki nie mają Web Speech API. Wtedy głos milczy zamiast rzucać błąd.
function synthesis(): SpeechSynthesis | null {
  return typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined' ? null : speechSynthesis;
}

// onDone przychodzi raz, gdy odczyt się skończy albo przerwie. Bez Web Speech API od razu, żeby lista części nie stanęła.
export interface TextSpeaker {
  speak(text: string, onDone?: () => void): void;
  cancel(): void;
}

// language jest czytany przy każdym odczycie, więc zmiana lektora działa bez tworzenia speakera od nowa.
export function createWebSpeechSpeaker(language: () => AnnouncerLanguage = () => 'pl'): TextSpeaker {
  // Chrome potrafi zgubić onend wypowiedzi, którą zebrał garbage collector, więc trzymamy bieżącą do końca.
  let current: SpeechSynthesisUtterance | null = null;

  return {
    speak(text, onDone) {
      const speech = synthesis();
      if (!speech) {
        onDone?.();
        return;
      }
      const utterance = new SpeechSynthesisUtterance(text);
      let done = false;
      const finish = () => {
        if (current === utterance) {
          current = null;
        }
        if (done) {
          return;
        }
        done = true;
        onDone?.();
      };
      utterance.onend = finish;
      utterance.onerror = finish;
      current = utterance;
      const lang = LANGS[language()];
      utterance.lang = lang;
      const voice = pickVoice(speech.getVoices(), lang);
      if (voice) {
        utterance.voice = voice;
      }
      speech.speak(utterance);
    },
    // Przeglądarka wywołuje wtedy onerror bieżącej wypowiedzi. Speaker nagrań pomija to dzięki pokoleniom.
    cancel() {
      synthesis()?.cancel();
    },
  };
}
