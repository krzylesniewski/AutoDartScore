import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOME_HREF, MATCH_RETURN_STORAGE_KEY, readMatchReturnHref, writeMatchReturnHref } from './match-return';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('readMatchReturnHref', () => {
  it('gives the start screen without an entry', () => {
    expect(readMatchReturnHref()).toBe(HOME_HREF);
  });

  it.each(['#/', '#/history', '#/stats/p%202', '#/tournaments/t1/matches/m1'])('gives the stored %s', (href) => {
    sessionStorage.setItem(MATCH_RETURN_STORAGE_KEY, href);
    expect(readMatchReturnHref()).toBe(href);
  });

  it.each(['', '#', 'history', '/history', 'https://example.com/#/history', '#/matches/m1'])('gives the start screen for %j', (value) => {
    sessionStorage.setItem(MATCH_RETURN_STORAGE_KEY, value);
    expect(readMatchReturnHref()).toBe('#/');
  });

  it('gives the start screen when sessionStorage throws', () => {
    sessionStorage.setItem(MATCH_RETURN_STORAGE_KEY, '#/history');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readMatchReturnHref()).toBe('#/');
  });
});

describe('writeMatchReturnHref', () => {
  it('stores the hash in sessionStorage under autoscore.matchReturn', () => {
    writeMatchReturnHref('#/history');
    expect(sessionStorage.getItem('autoscore.matchReturn')).toBe('#/history');
    expect(localStorage.getItem('autoscore.matchReturn')).toBeNull();
    writeMatchReturnHref('#/');
    expect(sessionStorage.getItem('autoscore.matchReturn')).toBe('#/');
  });

  it('does not throw when sessionStorage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => writeMatchReturnHref('#/history')).not.toThrow();
  });
});
