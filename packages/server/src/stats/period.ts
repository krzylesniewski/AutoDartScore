import { STATS_PERIOD_DAYS, STATS_TIME_ZONE, TREND_DAYS, type StatsPeriod } from '@autoscore/schema';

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

function localDate(at: number): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: STATS_TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value);
  return { year: part('year'), month: part('month'), day: part('day') };
}

// Południe UTC dnia kalendarzowego wypada w Polsce tego samego dnia, więc pewnie wskazuje dzień dla startOfDay.
function trendNoons(now: number): number[] {
  const { year, month, day } = localDate(now);
  return Array.from({ length: TREND_DAYS }, (_, index) => Date.UTC(year, month - 1, day - (TREND_DAYS - 1 - index), 12));
}

// Dzień kalendarzowy chwili at w strefie STATS_TIME_ZONE jako YYYY-MM-DD.
export function dayKey(at: number): string {
  const { year, month, day } = localDate(at);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// Dni okna formy od najstarszego, ostatni to dzisiaj według zegara serwera.
export function trendDays(now: number): string[] {
  return trendNoons(now).map((noon) => dayKey(noon));
}

// Północ najstarszego dnia okna, włącznie. Nie startOfDay(now) minus 6 dób, bo zmiana czasu w oknie przesuwa to o godzinę.
export function trendStart(now: number): string {
  const [oldest = now] = trendNoons(now);
  return new Date(startOfDay(oldest, STATS_TIME_ZONE)).toISOString();
}
