import { afterEach, describe, expect, it } from 'vitest';
import { ANNOUNCER_VOICES, readAnnouncerVoice, voiceFolder, voiceLanguage, writeAnnouncerVoice } from './announcer-voice';

afterEach(() => {
  localStorage.clear();
});

describe('announcer voice', () => {
  it('lists the original recordings and the four new voices', () => {
    expect(ANNOUNCER_VOICES).toEqual(['og', 'pl-m', 'pl-f', 'en-m', 'en-f']);
  });

  it.each([
    ['og', 'pl', 'pl'],
    ['pl-m', 'pl', 'pl-m'],
    ['pl-f', 'pl', 'pl-f'],
    ['en-m', 'en', 'en-m'],
    ['en-f', 'en', 'en-f'],
  ] as const)('maps %s to the %s texts and the audio/%s folder', (voice, language, folder) => {
    expect(voiceLanguage(voice)).toBe(language);
    expect(voiceFolder(voice)).toBe(folder);
  });

  it('reads the original recordings without a stored value or with an unknown one', () => {
    expect(readAnnouncerVoice()).toBe('og');
    localStorage.setItem('autoscore.announcerVoice', 'de-m');
    expect(readAnnouncerVoice()).toBe('og');
  });

  it('reads back a written voice', () => {
    writeAnnouncerVoice('en-f');
    expect(localStorage.getItem('autoscore.announcerVoice')).toBe('en-f');
    expect(readAnnouncerVoice()).toBe('en-f');
  });
});
