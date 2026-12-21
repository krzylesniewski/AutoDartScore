import { z } from 'zod';
import { LegWon } from './domain-events.js';
import { Hit, MISS_SEGMENT, Multiplier, Segment } from './hit.js';
import { CheckoutSession, LegTurn } from './match-api.js';
import { LegsToWin, MatchType, StartingScore } from './match.js';
import { PlayerColor, PlayerId } from './player.js';

// Statystyki liczone na żądanie z logu rzutek. Liczą się tylko zamknięte tury.

// practice to Solo 501, bo Free run nigdy nie wchodzi do statystyk.
// tournament to tylko mecze 1v1 z turniejów, a match obejmuje je razem z pozostałymi meczami 1v1.
export const StatsFilter = z.enum(['all', 'match', 'casual', 'practice', 'tournament']);
export type StatsFilter = z.infer<typeof StatsFilter>;

// Okres liczony wstecz od zegara serwera. Gra wchodzi, gdy createdAt >= teraz minus N dni. all nie ma granicy.
// today to dzień kalendarzowy: od północy w strefie STATS_TIME_ZONE, a nie ostatnie 24 godziny.
export const StatsPeriod = z.enum(['today', '7d', '30d', 'all']);
export type StatsPeriod = z.infer<typeof StatsPeriod>;

export const STATS_PERIOD_DAYS: Record<Exclude<StatsPeriod, 'today'>, number | null> = { '7d': 7, '30d': 30, all: null };

// Strefa, w której zaczyna się „dzisiaj”. Aplikacja jest po polsku, a serwer może chodzić w UTC.
export const STATS_TIME_ZONE = 'Europe/Warsaw';

export const PlayerStatsQuery = z.object({
  type: StatsFilter.default('all'),
  period: StatsPeriod.default('all'),
});
export type PlayerStatsQuery = z.infer<typeof PlayerStatsQuery>;

const Count = z.int().min(0);
const Average = z.number().min(0).nullable(); // null, gdy nie ma rzutek

export const PlayerStatLine = z.object({
  dartsThrown: Count,
  points: Count,
  average: Average, // w PlayerStats tylko ukończone legi, w MatchSummary wszystkie zamknięte tury gry
  first9Average: Average,
  scores180: Count,
  scores140: Count,
  scores100: Count,
  scores60: Count,
  t20Hits: Count, // T20 w zamkniętych turach, także z bustem
  highestCheckout: LegWon.shape.checkout.nullable(),
  doubleAttempts: Count,
  doublesHit: Count,
  doublesPercent: z.number().min(0).max(100).nullable(),
  bestLegDarts: LegWon.shape.dartsThrown.nullable(),
  legsWon: Count,
});
export type PlayerStatLine = z.infer<typeof PlayerStatLine>;

export const PlayerStats = PlayerStatLine.extend({
  playerId: PlayerId,
  filter: StatsFilter,
  period: StatsPeriod,
  matchesPlayed: Count,
  matchesWon: Count,
  winRate: z.number().min(0).max(100).nullable(), // procent wygranych z rozegranych, null bez rozegranych gier
});
export type PlayerStats = z.infer<typeof PlayerStats>;

export const MatchSummaryLeg = z.object({
  legIndex: z.int().min(0),
  winnerId: PlayerId,
  checkout: LegWon.shape.checkout,
  dartsThrown: LegWon.shape.dartsThrown, // rzutki zwycięzcy
  averages: z.array(z.object({ playerId: PlayerId, average: Average })),
  durationMs: z.int().min(0), // od pierwszej do zamykającej rzutki lega, bez przerw
});
export type MatchSummaryLeg = z.infer<typeof MatchSummaryLeg>;

export const MatchSummaryPlayer = PlayerStatLine.extend({ playerId: PlayerId });
export type MatchSummaryPlayer = z.infer<typeof MatchSummaryPlayer>;

// Pozostały wynik gracza po każdej rzutce lega, tylko z zamkniętych tur.
export const LegProgressPoint = z.object({
  dart: z.int().min(1), // numer rzutki gracza w legu, od 1, z pudłami i rzutkami tury z bustem
  remaining: z.int().min(0), // wynik po tej rzutce
  bust: z.boolean(), // true tylko na rzutce, która dała bust
});
export type LegProgressPoint = z.infer<typeof LegProgressPoint>;

export const LegProgressPlayer = z.object({
  playerId: PlayerId,
  points: z.array(LegProgressPoint),
});
export type LegProgressPlayer = z.infer<typeof LegProgressPlayer>;

export const LegProgress = z.object({
  legIndex: z.int().min(0),
  startingScore: StartingScore,
  players: z.array(LegProgressPlayer), // w kolejności playerIds
});
export type LegProgress = z.infer<typeof LegProgress>;

export const MatchSummary = z.object({
  matchId: z.string().min(1),
  type: MatchType,
  finished: z.boolean(),
  eventSeq: z.int().min(0), // seq ostatniego wpisu w logu, jak w MatchSnapshot
  players: z.array(MatchSummaryPlayer), // w kolejności playerIds
  legs: z.array(MatchSummaryLeg), // jeden na leg_won, więc w zabawie lista jest pusta
  lastLegProgress: LegProgress.nullable(), // null w treningu i gdy ostatni leg nie ma jeszcze zamkniętej tury
  checkouts: CheckoutSession.nullable(), // tylko w treningu checkoutów
});
export type MatchSummary = z.infer<typeof MatchSummary>;

// Rzutki i średnia z zamkniętych tur gracza w legu. Bust liczy rzutki za 0 punktów.
export const MatchLegPlayer = z.object({
  playerId: PlayerId,
  darts: Count,
  average: Average,
});
export type MatchLegPlayer = z.infer<typeof MatchLegPlayer>;

// Leg bez zwycięzcy to leg w trakcie albo pusty leg na początku meczu.
export const MatchLeg = z
  .object({
    legIndex: z.int().min(0),
    starterId: PlayerId,
    winnerId: PlayerId.nullable(),
    checkout: LegWon.shape.checkout.nullable(),
    dartsThrown: LegWon.shape.dartsThrown.nullable(), // rzutki zwycięzcy
    players: z.array(MatchLegPlayer), // w kolejności playerIds
    turns: z.array(LegTurn), // tylko zamknięte tury, otwarta tura jest w currentDarts stanu gry
  })
  .refine((leg) => (leg.winnerId === null) === (leg.checkout === null) && (leg.winnerId === null) === (leg.dartsThrown === null), {
    message: 'A leg has a winner, a checkout and darts thrown together or none of them',
    path: ['winnerId'],
  });
export type MatchLeg = z.infer<typeof MatchLeg>;

// Historia legów meczu 1v1, od legu 0 do bieżącego.
export const MatchLegs = z.object({
  matchId: z.string().min(1),
  finished: z.boolean(),
  eventSeq: z.int().min(0), // seq ostatniego wpisu w logu, jak w MatchSnapshot
  startingScore: StartingScore,
  legsToWin: LegsToWin,
  players: z.array(PlayerId), // w kolejności playerIds
  legs: z.array(MatchLeg),
});
export type MatchLegs = z.infer<typeof MatchLegs>;

// Ranking graczy. Średnia liczy tylko ukończone legi, a pozycję dostaje gracz z co najmniej MIN_LEGS_FOR_AVERAGE legami.
export const MIN_LEGS_FOR_AVERAGE = 3;

// Do rankingu wygranych wchodzi gracz z co najmniej tyloma ukończonymi grami (1v1 albo zabawa) w filtrze i okresie.
export const MIN_GAMES_FOR_WIN_RATE = 3;

// Do rankingu skuteczności na double wchodzi gracz z co najmniej tyloma rzutkami na double w filtrze i okresie.
export const MIN_DOUBLE_ATTEMPTS_FOR_RANKING = 10;

export const RankingsQuery = z.object({ type: StatsFilter.default('all'), period: StatsPeriod.default('all') });
export type RankingsQuery = z.infer<typeof RankingsQuery>;

const ListedPlayer = z.object({
  playerId: PlayerId,
  name: z.string().min(1),
  avatar: z.string().nullable(),
  color: PlayerColor,
});

export const RankedPlayer = ListedPlayer.extend({
  position: z.int().min(1).nullable(), // null poniżej MIN_LEGS_FOR_AVERAGE ukończonych legów
  average: Average, // tylko ukończone legi
  legs: Count, // ukończone legi
});
export type RankedPlayer = z.infer<typeof RankedPlayer>;

// Remis daje tę samą pozycję, a następna pozycja jest pomijana (1, 1, 3).
export const RankingEntry = ListedPlayer.extend({
  position: z.int().min(1),
  value: z.number().min(0),
});
export type RankingEntry = z.infer<typeof RankingEntry>;

export const StatsRankings = z.object({
  filter: StatsFilter,
  period: StatsPeriod,
  games: Count,
  legs: Count,
  players: z.array(RankedPlayer),
  bestLegAverage: z.array(RankingEntry),
  highestCheckout: z.array(RankingEntry),
  shortestLeg: z.array(RankingEntry),
  highestTurn: z.array(RankingEntry), // tylko mecze 1v1
  winRate: z.array(RankingEntry), // pusta dla filtra practice
  t20Hits: z.array(RankingEntry), // bez graczy z 0 trafień
  t19Hits: z.array(RankingEntry), // jak t20Hits, tak samo t18Hits, t5Hits i t1Hits
  t18Hits: z.array(RankingEntry),
  t5Hits: z.array(RankingEntry),
  t1Hits: z.array(RankingEntry),
  bullHits: z.array(RankingEntry), // Bull za 50, bez graczy z 0 trafień
  outerBullHits: z.array(RankingEntry), // Outer Bull za 25, bez graczy z 0 trafień
  doublesPercent: z.array(RankingEntry), // procent 0-100, gracze z co najmniej MIN_DOUBLE_ATTEMPTS_FOR_RANKING próbami
  longestLeg: z.array(RankingEntry), // najwięcej rzutek w wygranym legu, te same legi co shortestLeg
});
export type StatsRankings = z.infer<typeof StatsRankings>;

// Overall: wszystkie gry liczone do statystyk razem, bez filtra po typie.
export const OverallQuery = z.object({ period: StatsPeriod.default('all') });
export type OverallQuery = z.infer<typeof OverallQuery>;

export const OverallPlayer = ListedPlayer.extend({
  darts: Count, // każda zamknięta tura, także z nieukończonych legów i z bustem
  legs: Count, // ukończone legi
  average: Average, // tylko ukończone legi
  difference: z.number().nullable(), // średnia gracza minus średnia ogólna, null bez średniej
});
export type OverallPlayer = z.infer<typeof OverallPlayer>;

export const StatsOverall = z.object({
  period: StatsPeriod,
  games: Count,
  legs: Count,
  darts: Count, // tylko zapisani gracze, bez gości
  average: Average, // średnia ze średnich graczy, każdy gracz waży tyle samo
  players: z.array(OverallPlayer),
});
export type StatsOverall = z.infer<typeof StatsOverall>;

// Bilans dwóch graczy z ukończonych meczów 1v1, także turniejowych. Porzucona gra nie ma zwycięzcy, więc nie wchodzi do bilansu.
export const HeadToHeadQuery = z.object({ period: StatsPeriod.default('all') });
export type HeadToHeadQuery = z.infer<typeof HeadToHeadQuery>;

export const HeadToHead = z.object({
  playerId: PlayerId,
  opponentId: PlayerId,
  period: StatsPeriod,
  matchesPlayed: Count,
  matchesWon: Count,
  opponentMatchesWon: Count,
  legsWon: Count,
  opponentLegsWon: Count,
  average: Average, // tylko ukończone legi tych meczów
  opponentAverage: Average,
  lastPlayedAt: z.iso.datetime().nullable(),
});
export type HeadToHead = z.infer<typeof HeadToHead>;

// Okno formy i statystyk dziennych: dzisiaj i poprzednie dni kalendarzowe w strefie STATS_TIME_ZONE.
export const TREND_DAYS = 7;

// Forma gracza: średnia na 3 rzutki z ukończonych legów każdej gry z ostatnich TREND_DAYS dni.
export const PlayerFormQuery = z.object({ type: StatsFilter.default('all') });
export type PlayerFormQuery = z.infer<typeof PlayerFormQuery>;

export const PlayerFormPoint = z.object({
  matchId: z.string().min(1),
  type: MatchType,
  createdAt: z.iso.datetime(),
  average: z.number().min(0),
  legs: z.int().min(1), // ukończone legi gracza w tej grze
});
export type PlayerFormPoint = z.infer<typeof PlayerFormPoint>;

export const PlayerForm = z.object({
  playerId: PlayerId,
  filter: StatsFilter,
  points: z.array(PlayerFormPoint), // od najstarszej gry
});
export type PlayerForm = z.infer<typeof PlayerForm>;

// Statystyki gracza dzień po dniu z ostatnich TREND_DAYS dni.
export const PlayerDailyStatsQuery = z.object({ type: StatsFilter.default('all') });
export type PlayerDailyStatsQuery = z.infer<typeof PlayerDailyStatsQuery>;

export const PlayerDay = z.object({
  date: z.iso.date(), // dzień kalendarzowy w strefie STATS_TIME_ZONE
  games: Count,
  average: Average, // tylko ukończone legi tego dnia
  t20Hits: Count,
  t19Hits: Count,
  t18Hits: Count,
  doubleAttempts: Count,
  doublesHit: Count,
  doublesPercent: z.number().min(0).max(100).nullable(),
});
export type PlayerDay = z.infer<typeof PlayerDay>;

export const PlayerDailyStats = z.object({
  playerId: PlayerId,
  filter: StatsFilter,
  days: z.array(PlayerDay).length(TREND_DAYS), // od najstarszego dnia, ostatni to dzisiaj
});
export type PlayerDailyStats = z.infer<typeof PlayerDailyStats>;

// Najczęstsze trafienia gracza z zamkniętych tur gier liczonych do statystyk, bez Miss.
export const FREQUENT_HITS_LIMIT = 6;

export const FrequentHit = z
  .object({
    segment: Segment,
    multiplier: Multiplier,
    count: z.int().min(1),
  })
  .refine((hit) => Hit.safeParse(hit).success && hit.segment !== MISS_SEGMENT, {
    message: 'Invalid segment and multiplier combination',
    path: ['multiplier'],
  });
export type FrequentHit = z.infer<typeof FrequentHit>;

export const FrequentHitsResponse = z.object({
  playerId: PlayerId,
  hits: z.array(FrequentHit).max(FREQUENT_HITS_LIMIT), // od najczęstszego
});
export type FrequentHitsResponse = z.infer<typeof FrequentHitsResponse>;

// Double, którymi gracze zamykają legi, z gier liczonych do statystyk. Rzutka zamykająca to ostatnia rzutka tury,
// która zeszła do zera, a w X01 jest nią zawsze double albo Bull (segment 25). Bez playerId liczą się wszyscy
// zapisani gracze bez gości, jak w rankingu.
export const FinishingDoublesQuery = z.object({
  type: StatsFilter.default('all'),
  period: StatsPeriod.default('all'),
  playerId: PlayerId.optional(),
});
export type FinishingDoublesQuery = z.infer<typeof FinishingDoublesQuery>;

export const FinishingDouble = z.object({
  segment: Segment.refine((segment) => segment !== MISS_SEGMENT, { message: 'A leg is never finished with a miss' }),
  count: z.int().min(1),
});
export type FinishingDouble = z.infer<typeof FinishingDouble>;

export const FinishingDoubles = z.object({
  filter: StatsFilter,
  period: StatsPeriod,
  playerId: PlayerId.nullable(),
  finishes: Count, // suma count ze wszystkich double
  doubles: z.array(FinishingDouble), // wszystkie użyte double, od najczęstszego; przy remisie wyższy segment, Bull pierwszy
});
export type FinishingDoubles = z.infer<typeof FinishingDoubles>;
