import type { AnnouncerLanguage } from '@autoscore/audio';

export const ANNOUNCER_VOICE_STORAGE_KEY = 'autoscore.announcerVoice';

// Lektor (decyzja autora 2026-12-03): oryginalne nagrania (og) i cztery głosy ElevenLabs,
// pl-m Adam, pl-f Aleksandra, en-m British Podcaster, en-f Amelia.
export const ANNOUNCER_VOICES = ['og', 'pl-m', 'pl-f', 'en-m', 'en-f'] as const;
export type AnnouncerVoice = (typeof ANNOUNCER_VOICES)[number];
// Oryginalne nagrania zostają domyślne, więc nikt nie usłyszy zmiany bez wyboru w ustawieniach.
export const DEFAULT_ANNOUNCER_VOICE: AnnouncerVoice = 'og';

// Zapas na niedostępny localStorage: wybór działa do przeładowania strony.
let memoryVoice: AnnouncerVoice = DEFAULT_ANNOUNCER_VOICE;

function parseVoice(value: string | null): AnnouncerVoice | null {
  return ANNOUNCER_VOICES.find((voice) => voice === value) ?? null;
}

export function voiceLanguage(voice: AnnouncerVoice): AnnouncerLanguage {
  return voice.startsWith('en') ? 'en' : 'pl';
}

// Folder nagrań w public/audio/. Oryginalne nagrania zostały w audio/pl/, nowe głosy mają foldery nazwane jak głos.
export function voiceFolder(voice: AnnouncerVoice): string {
  return voice === 'og' ? 'pl' : voice;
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
