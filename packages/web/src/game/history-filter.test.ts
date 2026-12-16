import { afterEach, describe, expect, it, vi } from 'vitest';
import { HISTORY_FILTER_STORAGE_KEY, readHistoryFilter, writeHistoryFilter } from './history-filter';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('readHistoryFilter', () => {
  it('gives every type without an entry', () => {
    expect(readHistoryFilter()).toBeNull();
  });

  it.each(['match', 'casual', 'practice'] as const)('gives the stored %s', (type) => {
    sessionStorage.setItem(HISTORY_FILTER_STORAGE_KEY, type);
    expect(readHistoryFilter()).toBe(type);
  });

  it.each(['', 'null', 'tournament'])('gives every type for %j', (value) => {
    sessionStorage.setItem(HISTORY_FILTER_STORAGE_KEY, value);
    expect(readHistoryFilter()).toBeNull();
  });

  it('gives every type when sessionStorage throws', () => {
    sessionStorage.setItem(HISTORY_FILTER_STORAGE_KEY, 'match');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readHistoryFilter()).toBeNull();
  });
});

describe('writeHistoryFilter', () => {
  it('stores the type in sessionStorage under autoscore.historyFilter', () => {
    writeHistoryFilter('casual');
    expect(sessionStorage.getItem('autoscore.historyFilter')).toBe('casual');
    expect(localStorage.getItem('autoscore.historyFilter')).toBeNull();
  });

  it('removes the entry for null', () => {
    writeHistoryFilter('match');
    writeHistoryFilter(null);
    expect(sessionStorage.getItem('autoscore.historyFilter')).toBeNull();
  });

  it('does not throw when sessionStorage throws', () => {
    const fail = () => {
      throw new Error('blocked');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(fail);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(fail);
    expect(() => writeHistoryFilter('match')).not.toThrow();
    expect(() => writeHistoryFilter(null)).not.toThrow();
  });
});
