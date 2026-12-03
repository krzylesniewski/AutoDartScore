import { ANNOUNCER_VOICES, type AnnouncerVoice } from '../audio/announcer-voice';
import { pl } from '../i18n/pl';

export interface AnnouncerVoicePickerProps {
  voice: AnnouncerVoice;
  onChange(next: AnnouncerVoice): void;
}

// Wybór lektora na ekranie ustawień: pięć głosów w karcie jak przełączniki dźwięku obok.
// Stan niesie aria-pressed, a wybrany przycisk ma wypełnienie, więc kolor nie jest jedyną wskazówką.
export function AnnouncerVoicePicker({ voice, onChange }: AnnouncerVoicePickerProps) {
  return (
    <fieldset className="flex min-w-0 flex-col rounded-(--radius-card) bg-(--color-surface-softer) px-5 py-4 shadow-(--shadow-inset-line) lg:px-6 lg:py-5">
      <legend className="float-left mb-3 w-full font-display text-2xl leading-none font-bold text-(--color-text) lg:text-[30px]">
        {pl.announcer}
      </legend>
      <div className="sc-seg clear-both grid min-w-0 grid-cols-1 sm:grid-cols-2">
        {ANNOUNCER_VOICES.map((option) => {
          const { name, detail } = pl.announcerVoices[option];
          return (
            <button
              key={option}
              type="button"
              aria-pressed={voice === option}
              // Nazwa i opis to dwa wiersze; etykieta czyta je jako jedno zdanie z przecinkiem.
              aria-label={`${name}, ${detail}`}
              onClick={() => onChange(option)}
              className="flex h-auto! min-h-14 min-w-0 flex-col items-start justify-center gap-0.5 px-4! py-2 text-left"
            >
              <span>{name}</span>
              <span className="text-sm font-medium opacity-75">{detail}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
