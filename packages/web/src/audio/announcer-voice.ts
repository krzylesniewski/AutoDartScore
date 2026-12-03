import type { AnnouncerLanguage } from '@autoscore/audio';

export const ANNOUNCER_VOICE_STORAGE_KEY = 'autoscore.announcerVoice';

export type AnnouncerGender = 'f' | 'm';
// Głos lektora to język i płeć. Nagrania głosu leżą w public/audio/<głos>/, na przykład audio/en-f/scores/100.mp3.
export type AnnouncerVoice = `${AnnouncerLanguage}-${AnnouncerGender}`;

export const ANNOUNCER_VOICES: readonly AnnouncerVoice[] = ['pl-m', 'pl-f', 'en-m', 'en-f'];
export const DEFAULT_ANNOUNCER_VOICE: AnnouncerVoice = 'pl-m';

// Zapas na niedostępny localStorage: wybór działa do przeładowania strony.
let memoryVoice: AnnouncerVoice = DEFAULT_ANNOUNCER_VOICE;

function parseVoice(value: string | null): AnnouncerVoice | null {
  return ANNOUNCER_VOICES.find((voice) => voice === value) ?? null;
}

export function announcerVoice(language: AnnouncerLanguage, gender: AnnouncerGender): AnnouncerVoice {
  return `${language}-${gender}`;
}

export function voiceLanguage(voice: AnnouncerVoice): AnnouncerLanguage {
  return voice.startsWith('en') ? 'en' : 'pl';
}

export function voiceGender(voice: AnnouncerVoice): AnnouncerGender {
  return voice.endsWith('-f') ? 'f' : 'm';
}

// Brak wpisu albo nieznana wartość oznacza głos domyślny.
export function readAnnouncerVoice(): AnnouncerVoice {
  try {
    return parseVoice(localStorage.getItem(ANNOUNCER_VOICE_STORAGE_KEY)) ?? DEFAULT_ANNOUNCER_VOICE;
  } catch {
    return memoryVoice;
  }
}

export function writeAnnouncerVoice(voice: AnnouncerVoice): void {
  memoryVoice = voice;
  try {
    localStorage.setItem(ANNOUNCER_VOICE_STORAGE_KEY, voice);
  } catch {
    // Wybór zostaje tylko w pamięci.
  }
}
