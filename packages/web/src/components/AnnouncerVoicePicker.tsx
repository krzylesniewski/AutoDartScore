import type { AnnouncerLanguage } from '@autoscore/audio';
import type { ReactNode } from 'react';
import { announcerVoice, voiceGender, voiceLanguage, type AnnouncerGender, type AnnouncerVoice } from '../audio/announcer-voice';
import { pl } from '../i18n/pl';

export interface AnnouncerVoicePickerProps {
  voice: AnnouncerVoice;
  onChange(next: AnnouncerVoice): void;
}

const LANGUAGES: readonly { value: AnnouncerLanguage; label: string }[] = [
  { value: 'pl', label: pl.announcerLanguagePl },
  { value: 'en', label: pl.announcerLanguageEn },
];

const GENDERS: readonly { value: AnnouncerGender; label: string }[] = [
  { value: 'f', label: pl.announcerGenderFemale },
  { value: 'm', label: pl.announcerGenderMale },
];

// Wybór lektora na ekranie ustawień: dwie grupy przycisków, każda w karcie jak przełączniki dźwięku obok.
// Stan niesie aria-pressed, a wybrany przycisk ma wypełnienie i grubszy tekst, więc kolor nie jest jedyną wskazówką.
export function AnnouncerVoicePicker({ voice, onChange }: AnnouncerVoicePickerProps) {
  const language = voiceLanguage(voice);
  const gender = voiceGender(voice);
  return (
    <>
      <ChoiceCard legend={pl.announcerLanguage}>
        {LANGUAGES.map((option) => (
          <Choice
            key={option.value}
            selected={language === option.value}
            lang={option.value}
            onSelect={() => onChange(announcerVoice(option.value, gender))}
          >
            {option.label}
          </Choice>
        ))}
      </ChoiceCard>
      <ChoiceCard legend={pl.announcerGender}>
        {GENDERS.map((option) => (
          <Choice key={option.value} selected={gender === option.value} onSelect={() => onChange(announcerVoice(language, option.value))}>
            {option.label}
          </Choice>
        ))}
      </ChoiceCard>
    </>
  );
}

function ChoiceCard({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col rounded-(--radius-card) bg-(--color-surface-softer) px-5 py-4 shadow-(--shadow-inset-line) lg:px-6 lg:py-5">
      <legend className="float-left mb-3 w-full font-display text-2xl leading-none font-bold text-(--color-text) lg:text-[30px]">
        {legend}
      </legend>
      <div className="sc-seg clear-both min-w-0">{children}</div>
    </fieldset>
  );
}

function Choice({ selected, lang, onSelect, children }: { selected: boolean; lang?: string; onSelect(): void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} lang={lang} onClick={onSelect} className="min-w-0 flex-1 px-3 whitespace-nowrap">
      {children}
    </button>
  );
}
