import { STATS_TIME_ZONE } from '@autoscore/schema';
import { pl } from '../i18n/pl';

const dayParts = new Intl.DateTimeFormat('en-US', { timeZone: STATS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

function pad(value: string | undefined, length: number): string {
  return (value ?? '').padStart(length, '0');
}

// Dzień kalendarzowy jako YYYY-MM-DD w strefie statystyk, a nie urządzenia, tak jak dni serwera.
export function statsDayKey(at: string | number): string {
  const parts = dayParts.formatToParts(new Date(at));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((entry) => entry.type === type)?.value;
  return `${pad(part('year'), 4)}-${pad(part('month'), 2)}-${pad(part('day'), 2)}`;
}

// Etykieta dnia na wykresie: „dziś” albo DD.MM.
export function formatStatsDay(key: string, todayKey: string): string {
  if (key === todayKey) {
    return pl.chartToday;
  }
  const [, month = '', day = ''] = key.split('-');
  return `${pad(day, 2)}.${pad(month, 2)}`;
}
