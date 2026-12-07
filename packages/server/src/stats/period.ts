import { STATS_PERIOD_DAYS, STATS_TIME_ZONE, type StatsPeriod } from '@autoscore/schema';

const DAY_MS = 86_400_000;

// Przesunięcie strefy względem UTC w chwili at, w ms (w Polsce 1 albo 2 godziny).
function zoneOffset(at: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value);
  const local = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return local - Math.floor(at / 1000) * 1000;
}

// Północ dnia, w którym przypada now, w strefie timeZone. Drugie przybliżenie poprawia przesunięcie,
// gdy zmiana czasu wypada między północą a now.
export function startOfDay(now: number, timeZone: string): number {
  const offset = zoneOffset(now, timeZone);
  const localMidnight = Math.floor((now + offset) / DAY_MS) * DAY_MS;
  const guess = localMidnight - offset;
  return localMidnight - zoneOffset(guess, timeZone);
}

// Najstarsze created_at gry w okresie, włącznie. null dla all. now to zegar serwera, nie urządzenia.
export function periodStart(period: StatsPeriod, now: number): string | null {
  if (period === 'today') {
    return new Date(startOfDay(now, STATS_TIME_ZONE)).toISOString();
  }
  const days = STATS_PERIOD_DAYS[period];
  if (days === null) {
    return null;
  }
  return new Date(now - days * DAY_MS).toISOString();
}
