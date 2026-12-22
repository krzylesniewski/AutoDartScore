import type { PlayerDay } from '@autoscore/schema';
import type { PlayerLeg } from './completed-legs.js';
import { dayKey } from './period.js';
import { doublesPercent, threeDartAverage, type PlayerTotals } from './tally.js';

// Czysta logika statystyk dziennych gracza, bez I/O.

export interface DailyGame {
  readonly createdAt: string;
  readonly legs: readonly PlayerLeg[]; // ukończone legi tego gracza
  readonly totals: PlayerTotals; // zamknięte tury tego gracza, także z gry w trakcie
}

interface DaySum {
  games: number;
  points: number;
  darts: number;
  t20Hits: number;
  t19Hits: number;
  t18Hits: number;
  doubleAttempts: number;
  doublesHit: number;
}

function emptySum(): DaySum {
  return { games: 0, points: 0, darts: 0, t20Hits: 0, t19Hits: 0, t18Hits: 0, doubleAttempts: 0, doublesHit: 0 };
}

// Gra należy do dnia, w którym się zaczęła. Średnia dnia to suma punktów przez sumę rzutek, a nie średnia średnich gier.
export function buildDaily(days: readonly string[], games: readonly DailyGame[]): PlayerDay[] {
  const sums = new Map<string, DaySum>(days.map((date) => [date, emptySum()]));
  for (const game of games) {
    const sum = sums.get(dayKey(Date.parse(game.createdAt)));
    if (sum === undefined) {
      continue;
    }
    sum.games += 1;
    for (const leg of game.legs) {
      sum.points += leg.points;
      sum.darts += leg.darts;
    }
    sum.t20Hits += game.totals.t20Hits;
    sum.t19Hits += game.totals.t19Hits;
    sum.t18Hits += game.totals.t18Hits;
    sum.doubleAttempts += game.totals.doubleAttempts;
    sum.doublesHit += game.totals.doublesHit;
  }
  return days.map((date) => {
    const sum = sums.get(date) ?? emptySum();
    return {
      date,
      games: sum.games,
      average: threeDartAverage(sum.points, sum.darts),
      t20Hits: sum.t20Hits,
      t19Hits: sum.t19Hits,
      t18Hits: sum.t18Hits,
      doubleAttempts: sum.doubleAttempts,
      doublesHit: sum.doublesHit,
      doublesPercent: doublesPercent(sum.doublesHit, sum.doubleAttempts),
    };
  });
}
