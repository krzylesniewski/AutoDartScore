import { en } from './en.js';
import { pl, type AnnouncerTexts } from './pl.js';
import { spokenNumberEn } from './spoken-number-en.js';
import { spokenNumber } from './spoken-number.js';

// Język lektora. Interfejs aplikacji zostaje po polsku niezależnie od niego.
export const ANNOUNCER_LANGUAGES = ['pl', 'en'] as const;
export type AnnouncerLanguage = (typeof ANNOUNCER_LANGUAGES)[number];
export const DEFAULT_ANNOUNCER_LANGUAGE: AnnouncerLanguage = 'pl';

const TEXTS: Readonly<Record<AnnouncerLanguage, AnnouncerTexts>> = { pl, en };

export function announcerTexts(language: AnnouncerLanguage): AnnouncerTexts {
  return TEXTS[language];
}

// Suma tury słownie w języku lektora.
export function spokenTotal(value: number, language: AnnouncerLanguage): string {
  return language === 'en' ? spokenNumberEn(value) : spokenNumber(value);
}
