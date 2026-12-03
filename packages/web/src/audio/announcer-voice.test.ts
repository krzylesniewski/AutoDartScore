import { afterEach, describe, expect, it } from 'vitest';
import { ANNOUNCER_VOICES, announcerVoice, readAnnouncerVoice, voiceGender, voiceLanguage, writeAnnouncerVoice } from './announcer-voice';

afterEach(() => {
  localStorage.clear();
});

describe('announcer voice', () => {
  it.each([
    ['pl-m', 'pl', 'm'],
    ['pl-f', 'pl', 'f'],
    ['en-m', 'en', 'm'],
    ['en-f', 'en', 'f'],
  ] as const)('splits %s into language and gender and back', (voice, language, gender) => {
    expect(voiceLanguage(voice)).toBe(language);
    expect(voiceGender(voice)).toBe(gender);
    expect(announcerVoice(language, gender)).toBe(voice);
  });

  it('lists the four recorded voices', () => {
    expect(ANNOUNCER_VOICES).toEqual(['pl-m', 'pl-f', 'en-m', 'en-f']);
  });

  it('reads pl-m without a stored value or with an unknown one', () => {
    expect(readAnnouncerVoice()).toBe('pl-m');
    localStorage.setItem('autoscore.announcerVoice', 'pl');
    expect(readAnnouncerVoice()).toBe('pl-m');
  });

  it('reads back a written voice', () => {
    writeAnnouncerVoice('en-f');
    expect(localStorage.getItem('autoscore.announcerVoice')).toBe('en-f');
    expect(readAnnouncerVoice()).toBe('en-f');
  });
});
