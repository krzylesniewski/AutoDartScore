import { MatchType } from '@autoscore/schema';

export const HISTORY_FILTER_STORAGE_KEY = 'autoscore.historyFilter';

// Brak wpisu, nieznana wartość albo niedostępny sessionStorage oznacza „Wszystkie”.
export function readHistoryFilter(): MatchType | null {
  try {
    const parsed = MatchType.safeParse(sessionStorage.getItem(HISTORY_FILTER_STORAGE_KEY));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeHistoryFilter(type: MatchType | null): void {
  try {
    if (type === null) {
      sessionStorage.removeItem(HISTORY_FILTER_STORAGE_KEY);
    } else {
      sessionStorage.setItem(HISTORY_FILTER_STORAGE_KEY, type);
    }
  } catch {
    // Wybór zostaje tylko do wyjścia z ekranu.
  }
}
