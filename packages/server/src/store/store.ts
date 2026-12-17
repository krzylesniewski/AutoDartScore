import { randomBytes, randomUUID } from 'node:crypto';
import type { Insertable, Kysely, Selectable } from 'kysely';
import {
  Hit,
  HitReview,
  ReviewActor,
  ReviewReason,
  TournamentConfig,
  TournamentEvent,
  TournamentFormat,
  type CheckoutRange,
  type CheckoutRule,
  type CreatePlayerRequest,
  type FinisherTarget,
  type MatchType,
  type Player,
  type PracticeMode,
  type SniperTarget,
  type ThrowRecord,
  type UpdatePlayerRequest,
} from '@autoscore/schema';
import type {
  Database,
  MatchEventsTable,
  MatchesTable,
  PlayerChangesTable,
  PlayersTable,
  ThrowsTable,
  TournamentEventsTable,
  TournamentsTable,
} from '../db/database.js';
import { playerNameTaken } from '../errors.js';
import { formatFinisherTargets, parseFinisherTargetList } from '../finisher-targets.js';
import { formatSniperTargets, parseSniperTargetLabels } from '../sniper-targets.js';
import { defaultPlayerColor } from './player-color.js';
import { normalizePlayerName } from './player-name.js';

// Kysely dotyka tylko ten moduł i camera-store.ts. Ten tylko wstawia i czyta: nic nie jest nadpisywane ani usuwane.
// Wiersze aktualizuje jedynie camera-store.ts, bo to ewidencja telefonów, a nie log gry.
// Gracz to wiersz players z nałożoną ostatnią zmianą z player_changes, więc każdy odczyt widzi aktualny profil.

export interface StoredMatch {
  readonly id: string;
  readonly type: MatchType;
  readonly practiceMode: PracticeMode | null;
  readonly startingScore: number | null;
  readonly legsToWin: number | null;
  readonly firstPlayerIndex: number | null;
  readonly countsToStats: boolean;
  readonly checkoutRange: CheckoutRange | null;
  readonly checkoutSeed: number | null; // nie wychodzi poza serwer
  readonly checkoutRule: CheckoutRule | null; // nie wychodzi poza serwer
  // Surowy tekst kolumny. Parsuje go dopiero gameConfig, żeby uszkodzona wartość psuła tylko tę grę.
  readonly sniperTargets: string | null;
  readonly finisherTargets: string | null; // surowy tekst jak sniperTargets
  readonly createdAt: string;
  readonly players: readonly Player[]; // w kolejności position
  readonly tournament: MatchTournamentLink | null;
}

export interface MatchTournamentLink {
  readonly id: string;
  readonly name: string;
  readonly format: TournamentFormat;
  readonly fixtureId: string;
}

// Powiązanie z turniejem zapisuje tylko startFixture.
export type NewMatch = Omit<StoredMatch, 'id' | 'createdAt' | 'players' | 'tournament'> & { readonly playerIds: readonly string[] };

export interface StoredTournament {
  readonly id: string;
  readonly name: string;
  readonly format: TournamentFormat;
  readonly config: TournamentConfig;
  readonly players: readonly Player[]; // w kolejności zgłoszenia, z aktualnymi profilami
  readonly createdAt: string;
}

export type TournamentLogEntry = TournamentEvent & { readonly seq: number; readonly createdAt: string };

export type LogEntry =
  | { readonly seq: number; readonly type: 'throw' | 'undo'; readonly throwId: string; readonly createdAt: string }
  | {
      readonly seq: number;
      readonly type: 'match_abandoned';
      readonly playerId: string;
      readonly reason: string | null;
      readonly createdAt: string;
    }
  | { readonly seq: number; readonly type: 'match_resumed' | 'practice_ended'; readonly createdAt: string }
  | {
      readonly seq: number;
      readonly type: 'checkout_attempt';
      readonly success: boolean;
      readonly tripleMiss: boolean;
      readonly createdAt: string;
    }
  | {
      readonly seq: number;
      readonly type: 'checkout_attempt_undone' | 'checkout_skipped' | 'checkout_skip_undone';
      readonly createdAt: string;
    }
  | {
      readonly seq: number;
      readonly type: 'sniper_dart';
      readonly hit: boolean;
      readonly tripleMiss: boolean; // trzy pudła jednym wpisem, tylko z ręki
      readonly throwId: string | null; // odczyt kamery, z którego powstała rzutka, albo null dla wpisu ręcznego
      readonly createdAt: string;
    }
  | { readonly seq: number; readonly type: 'sniper_skipped' | 'sniper_step_undone'; readonly createdAt: string }
  | {
      readonly seq: number;
      readonly type: 'sniper_players_reordered';
      readonly playerIds: readonly string[];
      readonly createdAt: string;
    }
  | {
      readonly seq: number;
      readonly type: 'sniper_targets_reordered';
      readonly targets: readonly SniperTarget[];
      readonly createdAt: string;
    }
  | { readonly seq: number; readonly type: 'finisher_attempt'; readonly success: boolean; readonly createdAt: string }
  | { readonly seq: number; readonly type: 'finisher_skipped' | 'finisher_step_undone'; readonly createdAt: string }
  | {
      readonly seq: number;
      readonly type: 'finisher_players_reordered';
      readonly playerIds: readonly string[];
      readonly createdAt: string;
    }
  | {
      readonly seq: number;
      readonly type: 'finisher_targets_reordered';
      readonly targets: readonly FinisherTarget[];
      readonly createdAt: string;
    }
  | {
      readonly seq: number;
      readonly type: 'throw_flagged';
      readonly throwId: string;
      readonly reason: ReviewReason;
      readonly actor: ReviewActor;
      readonly createdAt: string;
    }
  | {
      readonly seq: number;
      readonly type: 'throw_verified';
      readonly throwId: string;
      readonly hit: Hit;
      readonly actor: ReviewActor;
      readonly createdAt: string;
    };

export interface ThrowFlag {
  readonly reason: ReviewReason;
  readonly actor: ReviewActor;
}

// Trafienie albo pudło w bieżące pole, a przy niepewnym odczycie oznaczenie do weryfikacji.
export type SniperHitOutcome = { readonly success: boolean } | { readonly flag: ThrowFlag };

export type SniperOrder = { readonly playerIds: readonly string[] } | { readonly targets: readonly SniperTarget[] };

export type FinisherOrder = { readonly playerIds: readonly string[] } | { readonly targets: readonly FinisherTarget[] };

export interface MatchLog {
  readonly entries: readonly LogEntry[];
  readonly throws: ReadonlyMap<string, ThrowRecord>;
}

export type NewThrow = Omit<ThrowRecord, 'id' | 'receivedAt'>;

export interface MatchFilter {
  readonly createdFrom?: string | null | undefined;
  readonly types?: readonly MatchType[] | undefined;
  readonly playerId?: string | undefined;
  readonly countsToStats?: boolean | undefined;
  readonly tournamentId?: string | undefined;
  readonly inTournament?: boolean | undefined;
}

export interface Store {
  createPlayer(request: CreatePlayerRequest): Promise<Player>;
  // Bez gości, od ostatnio aktywnego. Gracze bez gier na końcu. Zarchiwizowani tylko z includeArchived.
  listPlayers(options: { readonly includeArchived: boolean }): Promise<Player[]>;
  findPlayers(ids: readonly string[]): Promise<Player[]>;
  // null dla nieznanego gracza.
  // createPlayer i updatePlayer odrzucają imię zajęte przez innego aktywnego, zapisanego gracza.
  updatePlayer(id: string, request: UpdatePlayerRequest): Promise<Player | null>;
  createMatch(match: NewMatch): Promise<string>;
  findMatch(id: string): Promise<StoredMatch | null>;
  // Gry w kolejności utworzenia. Gry gracza, które wchodzą do statystyk, to filtr z playerId, types i countsToStats: true.
  // createdFrom to najstarsze dozwolone created_at (ISO, włącznie). null albo brak znaczy bez dolnej granicy.
  // inTournament true to tylko gry z dowolnego turnieju, false tylko gry spoza turniejów, brak to obie.
  listMatches(filter?: MatchFilter): Promise<StoredMatch[]>;
  loadLog(matchId: string): Promise<MatchLog>;
  // Najwyższy seq w logu każdej gry, 0 dla gry bez wpisów.
  lastSeqs(matchIds: readonly string[]): Promise<Map<string, number>>;
  // Uszkodzony wpis zamienia w Error tylko log swojej gry.
  loadLogs(matchIds: readonly string[]): Promise<Map<string, MatchLog | Error>>;
  findThrowByEventId(eventId: string): Promise<ThrowRecord | null>;
  // Z flag zapisuje też oznaczenie do weryfikacji w tej samej transakcji. seq to ostatni zapisany wpis.
  appendThrow(hit: NewThrow, flag: ThrowFlag | null): Promise<{ throw: ThrowRecord; seq: number }>;
  // Wszystkie rzutki albo żadna, z kolejnymi seq w kolejności hits.
  appendThrows(hits: readonly NewThrow[]): Promise<{ throws: ThrowRecord[]; seqs: number[] }>;
  appendFlag(matchId: string, throwId: string, reason: ReviewReason, actor: ReviewActor): Promise<number>;
  appendVerify(matchId: string, throwId: string, hit: Hit, actor: ReviewActor): Promise<number>;
  appendUndo(matchId: string, throwId: string): Promise<number>;
  appendAbandon(matchId: string, playerId: string, reason: string | null): Promise<number>;
  appendResume(matchId: string): Promise<number>;
  appendPracticeEnd(matchId: string): Promise<number>;
  appendCheckoutAttempt(matchId: string, success: boolean, tripleMiss?: boolean): Promise<number>;
  appendCheckoutUndo(matchId: string): Promise<number>;
  appendCheckoutSkip(matchId: string): Promise<number>;
  appendCheckoutSkipUndo(matchId: string): Promise<number>;
  appendSniperDart(matchId: string, hit: boolean, tripleMiss?: boolean): Promise<number>;
  appendSniperSkip(matchId: string): Promise<number>;
  appendSniperUndo(matchId: string): Promise<number>;
  appendSniperOrder(matchId: string, order: SniperOrder): Promise<number>;
  appendFinisherAttempt(matchId: string, success: boolean): Promise<number>;
  appendFinisherSkip(matchId: string): Promise<number>;
  appendFinisherUndo(matchId: string): Promise<number>;
  appendFinisherOrder(matchId: string, order: FinisherOrder): Promise<number>;
  // Trafienie kamery w Snajperze: wiersz throws i w tej samej transakcji sniper_dart albo oznaczenie, bez wpisu throw.
  appendSniperHit(hit: NewThrow, outcome: SniperHitOutcome): Promise<{ throw: ThrowRecord; seq: number }>;
  // throw_verified i sniper_dart tej samej rzutki w jednej transakcji. Zwraca seq wpisu sniper_dart.
  appendSniperVerify(matchId: string, throwId: string, hit: Hit, success: boolean): Promise<number>;
  // Turniej, jego gracze i pierwsze losowanie (seq 1) w jednej transakcji.
  createTournament(config: TournamentConfig, order: readonly string[]): Promise<string>;
  findTournament(id: string): Promise<StoredTournament | null>;
  // W kolejności utworzenia.
  listTournaments(): Promise<StoredTournament[]>;
  loadTournamentLog(id: string): Promise<TournamentLogEntry[]>;
  appendTournamentEvent(id: string, event: TournamentEvent): Promise<number>;
  // Mecz, jego gracze i wpis fixture_started w jednej transakcji, więc nie ma meczu bez wpisu ani wpisu bez meczu.
  startFixture(tournamentId: string, fixtureId: string, match: NewMatch): Promise<{ matchId: string; seq: number }>;
  // Porzucenie każdego z meczów przez wycofanego gracza i wpis player_withdrawn w jednej transakcji. Zwraca seq turnieju.
  withdrawPlayer(tournamentId: string, playerId: string, abandonMatchIds: readonly string[]): Promise<number>;
}

// Najwyżej tyle wartości w jednym in (...), żeby zapytanie mieściło się w limicie parametrów SQLite i PostgreSQL.
const IN_LIST_CHUNK = 500;

function chunks<T>(values: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < values.length; start += IN_LIST_CHUNK) {
    result.push(values.slice(start, start + IN_LIST_CHUNK));
  }
  return result;
}

function now(): string {
  return new Date().toISOString();
}

type PlayerRow = Pick<Selectable<PlayersTable>, 'id' | 'name' | 'avatar' | 'color' | 'guest' | 'created_at'>;
type PlayerChange = Selectable<PlayerChangesTable>;

// createdAt zawsze z players, reszta z ostatniej zmiany, jeśli jakaś jest. Bez zapisanego koloru kolor wynika z id.
function toPlayer(row: PlayerRow, change: PlayerChange | undefined): Player {
  const current = change ?? { ...row, archived_at: null };
  return {
    id: row.id,
    name: current.name,
    avatar: current.avatar,
    color: current.color ?? defaultPlayerColor(row.id),
    guest: current.guest === 1,
    archivedAt: current.archived_at,
    createdAt: row.created_at,
  };
}

// Daty ISO w UTC porównują się jak tekst.
function later(a: string | null, b: string | null): string | null {
  if (a === null) {
    return b;
  }
  return b === null || a > b ? a : b;
}

function storedReview(row: Selectable<ThrowsTable>): HitReview | null {
  if (row.review === null) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(row.review);
  } catch {
    throw new Error(`Corrupt throw ${row.id}: review is not JSON`);
  }
  const parsed = HitReview.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Corrupt throw ${row.id}: invalid review`);
  }
  return parsed.data;
}

function toThrow(row: Selectable<ThrowsTable>): ThrowRecord {
  const review = storedReview(row);
  return {
    id: row.id,
    matchId: row.match_id,
    eventId: row.event_id,
    source: row.source,
    sequence: row.sequence,
    segment: row.segment,
    multiplier: row.multiplier,
    confidence: row.confidence,
    detectedAt: row.detected_at,
    receivedAt: row.received_at,
    ...(review === null ? {} : { review }),
    ...(row.photo_id === null ? {} : { photoId: row.photo_id }),
  } as ThrowRecord; // segment i mnożnik zapisał serwer po walidacji HitEvent
}

type MatchRow = Selectable<MatchesTable> & { tournament_name: string | null; tournament_format: string | null };

function toTournamentLink(row: MatchRow): MatchTournamentLink | null {
  if (row.tournament_id === null) {
    return null;
  }
  if (row.fixture_id === null || row.tournament_name === null || row.tournament_format === null) {
    throw new Error(`Corrupt match ${row.id}: tournament ${row.tournament_id} without a fixture`);
  }
  return {
    id: row.tournament_id,
    name: row.tournament_name,
    format: TournamentFormat.parse(row.tournament_format),
    fixtureId: row.fixture_id,
  };
}

function toMatch(row: MatchRow, players: readonly Player[]): StoredMatch {
  return {
    id: row.id,
    type: row.type as MatchType,
    practiceMode: row.practice_mode as PracticeMode | null,
    startingScore: row.starting_score,
    legsToWin: row.legs_to_win,
    firstPlayerIndex: row.first_player_index,
    countsToStats: row.counts_to_stats === 1,
    checkoutRange: row.checkout_range as CheckoutRange | null,
    checkoutSeed: row.checkout_seed,
    checkoutRule: row.checkout_rule as CheckoutRule | null,
    sniperTargets: row.sniper_targets,
    finisherTargets: row.finisher_targets,
    createdAt: row.created_at,
    players,
    tournament: toTournamentLink(row),
  };
}

// name, format i gracze mają własne kolumny i tabelę, więc config trzyma tylko resztę pól.
function storedConfig({ startingScore, advance, thirdPlaceMatch, consolation, legsToWin, sharing }: TournamentConfig): string {
  return JSON.stringify({ startingScore, advance, thirdPlaceMatch, consolation, legsToWin, sharing });
}

function toTournament(row: Selectable<TournamentsTable>, players: readonly Player[]): StoredTournament {
  const config = TournamentConfig.parse({
    ...(JSON.parse(row.config) as object),
    name: row.name,
    format: row.format,
    playerIds: players.map((player) => player.id),
  });
  return { id: row.id, name: config.name, format: config.format, config, players, createdAt: row.created_at };
}

type TournamentEventColumns = Omit<Insertable<TournamentEventsTable>, 'tournament_id' | 'seq' | 'created_at'>;

function tournamentEventColumns(event: TournamentEvent): TournamentEventColumns {
  switch (event.type) {
    case 'draw':
      return { type: event.type, draw_order: JSON.stringify(event.order) };
    case 'fixture_started':
      return { type: event.type, fixture_id: event.fixtureId, match_id: event.matchId };
    case 'player_withdrawn':
      return { type: event.type, player_id: event.playerId };
    case 'result_corrected':
      return { type: event.type, fixture_id: event.fixtureId, legs_first: event.legs[0], legs_second: event.legs[1] };
    case 'sharing_changed':
      return { type: event.type, sharing: event.sharing ? 1 : 0 };
    case 'archived':
      return { type: event.type };
  }
}

function parseOrder(text: string | null): unknown {
  if (text === null) {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function toTournamentLogEntry(row: Selectable<TournamentEventsTable>): TournamentLogEntry {
  const parsed = TournamentEvent.safeParse({
    type: row.type,
    order: parseOrder(row.draw_order),
    fixtureId: row.fixture_id ?? undefined,
    matchId: row.match_id ?? undefined,
    playerId: row.player_id ?? undefined,
    legs: row.legs_first === null || row.legs_second === null ? undefined : [row.legs_first, row.legs_second],
    sharing: row.sharing === null ? undefined : row.sharing === 1,
  });
  if (!parsed.success) {
    throw new Error(`Corrupt tournament log: ${row.type} at seq ${row.seq} of tournament ${row.tournament_id} is invalid`);
  }
  return { ...parsed.data, seq: row.seq, createdAt: row.created_at };
}

// 128 losowych bitów, bo to samo id posłuży za publiczny link do turnieju. Nie może wynikać z czasu ani licznika.
function newTournamentId(): string {
  return `t_${randomBytes(16).toString('base64url')}`;
}

function throwRow(hit: NewThrow, receivedAt: string): Selectable<ThrowsTable> {
  return {
    id: randomUUID(),
    match_id: hit.matchId,
    event_id: hit.eventId,
    source: hit.source,
    sequence: hit.sequence,
    segment: hit.segment,
    multiplier: hit.multiplier,
    confidence: hit.confidence,
    detected_at: hit.detectedAt,
    received_at: receivedAt,
    review: hit.review === undefined ? null : JSON.stringify(hit.review),
    photo_id: hit.photoId ?? null,
  };
}

// Potrójne pudło to zwykły wpis checkout_attempt albo sniper_dart z success 0 i tym powodem, bez migracji.
export const TRIPLE_MISS_REASON = 'triple_miss';

const LOG_COLUMNS = [
  'seq',
  'type',
  'throw_id',
  'player_id',
  'reason',
  'success',
  'segment',
  'multiplier',
  'actor',
  'sniper_order',
  'finisher_order',
  'created_at',
] as const;

type LogRow = Pick<Selectable<MatchEventsTable>, (typeof LOG_COLUMNS)[number]>;

function logThrowId(row: LogRow): string {
  if (row.throw_id === null) {
    throw new Error(`Corrupt log: ${row.type} at seq ${row.seq} has no throw_id`);
  }
  return row.throw_id;
}

function logActor(row: LogRow): ReviewActor {
  const parsed = ReviewActor.safeParse(row.actor);
  if (!parsed.success) {
    throw new Error(`Corrupt log: ${row.type} at seq ${row.seq} has an invalid actor`);
  }
  return parsed.data;
}

function logOrder<T>(row: LogRow, column: 'sniper_order' | 'finisher_order', parse: (text: string) => T | null): T {
  const text = row[column];
  const parsed = text ? parse(text) : null;
  if (parsed === null) {
    throw new Error(`Corrupt log: ${row.type} at seq ${row.seq} has an invalid ${column}`);
  }
  return parsed;
}

function parsePlayerOrder(text: string): string[] | null {
  const ids = text.split(',');
  return ids.every((id) => id !== '') ? ids : null;
}

function toLogEntry(row: LogRow): LogEntry {
  const { seq, type, created_at: createdAt } = row;
  switch (type) {
    case 'throw':
    case 'undo':
      return { seq, type, throwId: logThrowId(row), createdAt };
    case 'throw_flagged': {
      const reason = ReviewReason.safeParse(row.reason);
      if (!reason.success) {
        throw new Error(`Corrupt log: throw_flagged at seq ${seq} has an invalid reason`);
      }
      return { seq, type, throwId: logThrowId(row), reason: reason.data, actor: logActor(row), createdAt };
    }
    case 'throw_verified': {
      const hit = Hit.safeParse({ segment: row.segment, multiplier: row.multiplier });
      if (!hit.success) {
        throw new Error(`Corrupt log: throw_verified at seq ${seq} has an invalid hit`);
      }
      return { seq, type, throwId: logThrowId(row), hit: hit.data, actor: logActor(row), createdAt };
    }
    case 'match_abandoned':
      if (row.player_id === null) {
        throw new Error(`Corrupt log: match_abandoned at seq ${seq} has no player_id`);
      }
      return { seq, type, playerId: row.player_id, reason: row.reason, createdAt };
    case 'match_resumed':
    case 'practice_ended':
    case 'checkout_attempt_undone':
    case 'checkout_skipped':
    case 'checkout_skip_undone':
    case 'sniper_skipped':
    case 'sniper_step_undone':
    case 'finisher_skipped':
    case 'finisher_step_undone':
      return { seq, type, createdAt };
    case 'checkout_attempt':
      if (row.success === null) {
        throw new Error(`Corrupt log: checkout_attempt at seq ${seq} has no success`);
      }
      if (row.reason !== null && (row.reason !== TRIPLE_MISS_REASON || row.success !== 0)) {
        throw new Error(`Corrupt log: checkout_attempt at seq ${seq} has an invalid reason`);
      }
      return { seq, type, success: row.success === 1, tripleMiss: row.reason !== null, createdAt };
    case 'sniper_dart':
      if (row.success === null) {
        throw new Error(`Corrupt log: sniper_dart at seq ${seq} has no success`);
      }
      if (row.reason !== null && (row.reason !== TRIPLE_MISS_REASON || row.success !== 0)) {
        throw new Error(`Corrupt log: sniper_dart at seq ${seq} has an invalid reason`);
      }
      return { seq, type, hit: row.success === 1, tripleMiss: row.reason !== null, throwId: row.throw_id, createdAt };
    case 'sniper_players_reordered':
      return { seq, type, playerIds: logOrder(row, 'sniper_order', parsePlayerOrder), createdAt };
    case 'sniper_targets_reordered':
      return { seq, type, targets: logOrder(row, 'sniper_order', parseSniperTargetLabels), createdAt };
    case 'finisher_attempt':
      if (row.success === null) {
        throw new Error(`Corrupt log: finisher_attempt at seq ${seq} has no success`);
      }
      return { seq, type, success: row.success === 1, createdAt };
    case 'finisher_players_reordered':
      return { seq, type, playerIds: logOrder(row, 'finisher_order', parsePlayerOrder), createdAt };
    case 'finisher_targets_reordered':
      return { seq, type, targets: logOrder(row, 'finisher_order', parseFinisherTargetList), createdAt };
  }
}

export function createStore(db: Kysely<Database>): Store {
  // Wywoływane w transakcji. Kolejność w logu nadaje serwer, a nie pole sequence od klienta.
  async function nextSeq(trx: Kysely<Database>, matchId: string): Promise<number> {
    const row = await trx
      .selectFrom('match_events')
      .select((eb) => eb.fn.max('seq').as('seq'))
      .where('match_id', '=', matchId)
      .executeTakeFirst();
    return Number(row?.seq ?? 0) + 1;
  }

  async function nextTournamentSeq(trx: Kysely<Database>, tournamentId: string): Promise<number> {
    const row = await trx
      .selectFrom('tournament_events')
      .select((eb) => eb.fn.max('seq').as('seq'))
      .where('tournament_id', '=', tournamentId)
      .executeTakeFirst();
    return Number(row?.seq ?? 0) + 1;
  }

  // Ostatnia zmiana każdego z graczy, bez czytania całej historii. Bez ids dla wszystkich graczy.
  async function latestChanges(trx: Kysely<Database>, ids?: readonly string[]): Promise<Map<string, PlayerChange>> {
    async function latest(chunk?: string[]): Promise<PlayerChange[]> {
      let maxSeq = trx
        .selectFrom('player_changes')
        .select('player_id')
        .select((eb) => eb.fn.max('seq').as('seq'))
        .groupBy('player_id');
      if (chunk) {
        maxSeq = maxSeq.where('player_id', 'in', chunk);
      }
      return trx
        .selectFrom('player_changes')
        .innerJoin(maxSeq.as('latest'), (join) =>
          join.onRef('latest.player_id', '=', 'player_changes.player_id').onRef('latest.seq', '=', 'player_changes.seq'),
        )
        .selectAll('player_changes')
        .execute();
    }
    const rows = [];
    if (ids) {
      for (const chunk of chunks([...new Set(ids)])) {
        rows.push(...(await latest(chunk)));
      }
    } else {
      rows.push(...(await latest()));
    }
    return new Map(rows.map((row) => [row.player_id, row]));
  }

  // Porównuje z aktualnymi profilami, bo imię, gość i archiwizacja mogły się zmienić w player_changes.
  async function nameTaken(trx: Kysely<Database>, name: string, excludeId?: string): Promise<boolean> {
    const rows = await trx.selectFrom('players').selectAll().execute();
    const changes = await latestChanges(trx);
    const normalized = normalizePlayerName(name);
    return rows.some((row) => {
      if (row.id === excludeId) {
        return false;
      }
      const player = toPlayer(row, changes.get(row.id));
      return !player.guest && player.archivedAt === null && normalizePlayerName(player.name) === normalized;
    });
  }

  async function withProfiles(rows: readonly PlayerRow[]): Promise<Player[]> {
    const changes = await latestChanges(
      db,
      rows.map((row) => row.id),
    );
    return rows.map((row) => toPlayer(row, changes.get(row.id)));
  }

  // Gracze każdej z gier w kolejności position, z jednym odczytem profili dla wszystkich.
  async function matchPlayers(matchIds: readonly string[]): Promise<Map<string, Player[]>> {
    const rows = [];
    for (const chunk of chunks(matchIds)) {
      rows.push(
        ...(await db
          .selectFrom('match_players')
          .innerJoin('players', 'players.id', 'match_players.player_id')
          .selectAll('players')
          .select('match_players.match_id')
          .where('match_players.match_id', 'in', chunk)
          .orderBy('match_players.match_id')
          .orderBy('match_players.position')
          .execute()),
      );
    }
    const changes = await latestChanges(
      db,
      rows.map((row) => row.id),
    );
    const players = new Map<string, Player[]>();
    for (const row of rows) {
      const list = players.get(row.match_id) ?? [];
      list.push(toPlayer(row, changes.get(row.id)));
      players.set(row.match_id, list);
    }
    return players;
  }

  // Gracze każdego z turniejów w kolejności zgłoszenia, z jednym odczytem profili dla wszystkich.
  async function tournamentPlayers(tournamentIds: readonly string[]): Promise<Map<string, Player[]>> {
    const rows = [];
    for (const chunk of chunks(tournamentIds)) {
      rows.push(
        ...(await db
          .selectFrom('tournament_players')
          .innerJoin('players', 'players.id', 'tournament_players.player_id')
          .selectAll('players')
          .select('tournament_players.tournament_id')
          .where('tournament_players.tournament_id', 'in', chunk)
          .orderBy('tournament_players.tournament_id')
          .orderBy('tournament_players.position')
          .execute()),
      );
    }
    const changes = await latestChanges(
      db,
      rows.map((row) => row.id),
    );
    const players = new Map<string, Player[]>();
    for (const row of rows) {
      const list = players.get(row.tournament_id) ?? [];
      list.push(toPlayer(row, changes.get(row.id)));
      players.set(row.tournament_id, list);
    }
    return players;
  }

  // Kolumny turnieju mają aliasy, bo matches też ma id, name i created_at.
  function selectMatches() {
    return db
      .selectFrom('matches')
      .leftJoin('tournaments', 'tournaments.id', 'matches.tournament_id')
      .selectAll('matches')
      .select(['tournaments.name as tournament_name', 'tournaments.format as tournament_format']);
  }

  async function insertMatch(
    trx: Kysely<Database>,
    match: NewMatch,
    link: { readonly tournamentId: string; readonly fixtureId: string } | null,
  ): Promise<string> {
    const id = randomUUID();
    await trx
      .insertInto('matches')
      .values({
        id,
        type: match.type,
        practice_mode: match.practiceMode,
        starting_score: match.startingScore,
        legs_to_win: match.legsToWin,
        first_player_index: match.firstPlayerIndex,
        counts_to_stats: match.countsToStats ? 1 : 0,
        checkout_range: match.checkoutRange,
        checkout_seed: match.checkoutSeed,
        checkout_rule: match.checkoutRule,
        sniper_targets: match.sniperTargets,
        finisher_targets: match.finisherTargets,
        tournament_id: link?.tournamentId ?? null,
        fixture_id: link?.fixtureId ?? null,
        created_at: now(),
      })
      .execute();
    await trx
      .insertInto('match_players')
      .values(match.playerIds.map((playerId, position) => ({ match_id: id, player_id: playerId, position })))
      .execute();
    return id;
  }

  async function insertTournamentEvent(trx: Kysely<Database>, tournamentId: string, event: TournamentEvent): Promise<number> {
    const seq = await nextTournamentSeq(trx, tournamentId);
    await trx
      .insertInto('tournament_events')
      .values({ tournament_id: tournamentId, seq, ...tournamentEventColumns(event), created_at: now() })
      .execute();
    return seq;
  }

  function appendLifecycle(
    matchId: string,
    entry: Pick<
      Insertable<MatchEventsTable>,
      'type' | 'throw_id' | 'player_id' | 'reason' | 'success' | 'segment' | 'multiplier' | 'actor' | 'sniper_order' | 'finisher_order'
    >,
  ): Promise<number> {
    return db.transaction().execute(async (trx) => {
      const seq = await nextSeq(trx, matchId);
      await trx
        .insertInto('match_events')
        .values({ match_id: matchId, seq, ...entry, created_at: now() })
        .execute();
      return seq;
    });
  }

  // flag dotyczy ostatniej rzutki z hits. seqs to seq wpisów throw, a lastSeq ostatniego zapisanego wpisu.
  async function insertThrows(
    hits: readonly NewThrow[],
    flag: ThrowFlag | null,
  ): Promise<{ throws: ThrowRecord[]; seqs: number[]; lastSeq: number | null }> {
    const receivedAt = now();
    const rows = hits.map((hit) => throwRow(hit, receivedAt));
    const { seqs, lastSeq } = await db.transaction().execute(async (trx) => {
      const seqs: number[] = [];
      let lastSeq: number | null = null;
      for (const row of rows) {
        const seq = await nextSeq(trx, row.match_id);
        await trx.insertInto('throws').values(row).execute();
        await trx
          .insertInto('match_events')
          .values({ match_id: row.match_id, seq, type: 'throw', throw_id: row.id, created_at: receivedAt })
          .execute();
        seqs.push(seq);
        lastSeq = seq;
      }
      const flagged = rows.at(-1);
      if (flag !== null && flagged !== undefined) {
        lastSeq = await nextSeq(trx, flagged.match_id);
        await trx
          .insertInto('match_events')
          .values({
            match_id: flagged.match_id,
            seq: lastSeq,
            type: 'throw_flagged',
            throw_id: flagged.id,
            reason: flag.reason,
            actor: flag.actor,
            created_at: receivedAt,
          })
          .execute();
      }
      return { seqs, lastSeq };
    });
    return { throws: rows.map(toThrow), seqs, lastSeq };
  }

  async function appendThrows(hits: readonly NewThrow[]): Promise<{ throws: ThrowRecord[]; seqs: number[] }> {
    const { throws, seqs } = await insertThrows(hits, null);
    return { throws, seqs };
  }

  return {
    // SQLite wykonuje transakcje po kolei na jednym połączeniu, więc sprawdzenie i zapis się nie przeplatają.
    async createPlayer(request) {
      return db.transaction().execute(async (trx) => {
        if (!request.guest && (await nameTaken(trx, request.name))) {
          throw playerNameTaken(request.name);
        }
        const row = {
          id: randomUUID(),
          name: request.name,
          avatar: request.avatar ?? null,
          color: request.color ?? null,
          guest: request.guest ? 1 : 0,
          created_at: now(),
        };
        await trx.insertInto('players').values(row).execute();
        return toPlayer(row, undefined);
      });
    },

    // Ostatnia aktywność to najnowszy wpis w logu albo utworzenie gry gracza. Sortowanie w TS, bo NULL-e
    // trafiają na początek albo koniec zależnie od silnika bazy. Filtry też w TS, bo dotyczą aktualnego profilu:
    // zapisany gość ma guest = 1 w players.
    async listPlayers({ includeArchived }) {
      const rows = await db
        .selectFrom('players')
        .leftJoin('match_players', 'match_players.player_id', 'players.id')
        .leftJoin('matches', 'matches.id', 'match_players.match_id')
        .leftJoin('match_events', 'match_events.match_id', 'matches.id')
        .select(['players.id', 'players.name', 'players.avatar', 'players.color', 'players.guest', 'players.created_at'])
        .select((eb) => [eb.fn.max('match_events.created_at').as('last_event_at'), eb.fn.max('matches.created_at').as('last_match_at')])
        .groupBy(['players.id', 'players.name', 'players.avatar', 'players.color', 'players.guest', 'players.created_at'])
        .execute();
      const changes = await latestChanges(db);
      return rows
        .map((row) => ({ player: toPlayer(row, changes.get(row.id)), at: later(row.last_event_at, row.last_match_at) }))
        .filter(({ player }) => !player.guest && (includeArchived || player.archivedAt === null))
        .sort((a, b) => {
          if (a.at !== b.at) {
            return a.at === null ? 1 : b.at === null ? -1 : b.at.localeCompare(a.at);
          }
          return a.player.name.localeCompare(b.player.name, 'pl') || a.player.id.localeCompare(b.player.id);
        })
        .map((entry) => entry.player);
    },

    async findPlayers(ids) {
      if (ids.length === 0) {
        return [];
      }
      const rows = await db
        .selectFrom('players')
        .selectAll()
        .where('id', 'in', [...ids])
        .execute();
      return withProfiles(rows);
    },

    // Każda zmiana dopisuje pełny profil z kolejnym seq. Ponowna archiwizacja zachowuje pierwotny czas.
    async updatePlayer(id, request) {
      return db.transaction().execute(async (trx) => {
        const row = await trx.selectFrom('players').selectAll().where('id', '=', id).executeTakeFirst();
        if (!row) {
          return null;
        }
        const last = (await latestChanges(trx, [id])).get(id);
        const current = toPlayer(row, last);
        const at = now();
        let archivedAt = current.archivedAt;
        if (request.archived !== undefined) {
          archivedAt = request.archived ? (current.archivedAt ?? at) : null;
        }
        const change: PlayerChange = {
          player_id: id,
          seq: (last?.seq ?? 0) + 1,
          name: request.name ?? current.name,
          avatar: request.avatar === undefined ? current.avatar : request.avatar,
          color: request.color ?? current.color,
          guest: request.guest === false ? 0 : current.guest ? 1 : 0,
          archived_at: archivedAt,
          created_at: at,
        };
        // Sprawdzamy tylko zmiany, które mogą utworzyć nowy duplikat. Dawne duplikaty zostają w danych
        // i da się je dalej edytować, np. zmienić kolor albo wysłać to samo imię.
        const active = change.guest === 0 && change.archived_at === null;
        const couldCollide =
          normalizePlayerName(change.name) !== normalizePlayerName(current.name) || current.guest || current.archivedAt !== null;
        if (active && couldCollide && (await nameTaken(trx, change.name, id))) {
          throw playerNameTaken(change.name);
        }
        await trx.insertInto('player_changes').values(change).execute();
        return toPlayer(row, change);
      });
    },

    createMatch(match) {
      return db.transaction().execute((trx) => insertMatch(trx, match, null));
    },

    async findMatch(id) {
      const row = await selectMatches().where('matches.id', '=', id).executeTakeFirst();
      return row ? toMatch(row, (await matchPlayers([id])).get(id) ?? []) : null;
    },

    async listMatches(filter = {}) {
      const { createdFrom, types, playerId, countsToStats, tournamentId, inTournament } = filter;
      if (types?.length === 0) {
        return [];
      }
      let query = selectMatches();
      if (createdFrom !== undefined && createdFrom !== null) {
        query = query.where('matches.created_at', '>=', createdFrom);
      }
      if (types !== undefined) {
        query = query.where('matches.type', 'in', [...types]);
      }
      if (countsToStats !== undefined) {
        query = query.where('matches.counts_to_stats', '=', countsToStats ? 1 : 0);
      }
      if (tournamentId !== undefined) {
        query = query.where('matches.tournament_id', '=', tournamentId);
      }
      if (inTournament !== undefined) {
        query = query.where('matches.tournament_id', inTournament ? 'is not' : 'is', null);
      }
      if (playerId !== undefined) {
        // exists zamiast złączenia, żeby gra nigdy nie pojawiła się dwa razy.
        query = query.where((eb) =>
          eb.exists(
            eb
              .selectFrom('match_players')
              .select('match_players.match_id')
              .whereRef('match_players.match_id', '=', 'matches.id')
              .where('match_players.player_id', '=', playerId),
          ),
        );
      }
      const rows = await query.orderBy('matches.created_at').orderBy('matches.id').execute();
      const players = await matchPlayers(rows.map((row) => row.id));
      return rows.map((row) => toMatch(row, players.get(row.id) ?? []));
    },

    async lastSeqs(matchIds) {
      const seqs = new Map(matchIds.map((id) => [id, 0]));
      for (const chunk of chunks([...seqs.keys()])) {
        const rows = await db
          .selectFrom('match_events')
          .select('match_id')
          .select((eb) => eb.fn.max('seq').as('seq'))
          .where('match_id', 'in', chunk)
          .groupBy('match_id')
          .execute();
        for (const row of rows) {
          seqs.set(row.match_id, Number(row.seq));
        }
      }
      return seqs;
    },

    async loadLogs(matchIds) {
      const logs = new Map<string, { entries: LogEntry[]; throws: Map<string, ThrowRecord> } | Error>(
        matchIds.map((id) => [id, { entries: [], throws: new Map() }]),
      );
      for (const chunk of chunks([...logs.keys()])) {
        const entries = await db
          .selectFrom('match_events')
          .select(['match_id', ...LOG_COLUMNS])
          .where('match_id', 'in', chunk)
          .orderBy('match_id')
          .orderBy('seq')
          .execute();
        const throws = await db.selectFrom('throws').selectAll().where('match_id', 'in', chunk).execute();
        for (const row of entries) {
          const log = logs.get(row.match_id);
          if (log === undefined || log instanceof Error) {
            continue;
          }
          try {
            log.entries.push(toLogEntry(row));
          } catch (error) {
            logs.set(row.match_id, error instanceof Error ? error : new Error(String(error)));
          }
        }
        for (const row of throws) {
          const log = logs.get(row.match_id);
          if (log !== undefined && !(log instanceof Error)) {
            log.throws.set(row.id, toThrow(row));
          }
        }
      }
      return logs;
    },

    async loadLog(matchId) {
      const entries = await db.selectFrom('match_events').select(LOG_COLUMNS).where('match_id', '=', matchId).orderBy('seq').execute();
      const throws = await db.selectFrom('throws').selectAll().where('match_id', '=', matchId).execute();
      return {
        entries: entries.map(toLogEntry),
        throws: new Map(throws.map((row) => [row.id, toThrow(row)])),
      };
    },

    async findThrowByEventId(eventId) {
      const row = await db.selectFrom('throws').selectAll().where('event_id', '=', eventId).executeTakeFirst();
      return row ? toThrow(row) : null;
    },

    async appendThrow(hit, flag) {
      const { throws, lastSeq } = await insertThrows([hit], flag);
      const [record] = throws;
      if (record === undefined || lastSeq === null) {
        throw new Error('insertThrows returned no throw');
      }
      return { throw: record, seq: lastSeq };
    },

    appendThrows,

    appendFlag(matchId, throwId, reason, actor) {
      return appendLifecycle(matchId, { type: 'throw_flagged', throw_id: throwId, reason, actor });
    },

    appendVerify(matchId, throwId, hit, actor) {
      return appendLifecycle(matchId, {
        type: 'throw_verified',
        throw_id: throwId,
        segment: hit.segment,
        multiplier: hit.multiplier,
        actor,
      });
    },

    async appendUndo(matchId, throwId) {
      return db.transaction().execute(async (trx) => {
        const seq = await nextSeq(trx, matchId);
        await trx
          .insertInto('match_events')
          .values({ match_id: matchId, seq, type: 'undo', throw_id: throwId, created_at: now() })
          .execute();
        return seq;
      });
    },

    appendAbandon(matchId, playerId, reason) {
      return appendLifecycle(matchId, { type: 'match_abandoned', player_id: playerId, reason });
    },

    appendResume(matchId) {
      return appendLifecycle(matchId, { type: 'match_resumed' });
    },

    appendPracticeEnd(matchId) {
      return appendLifecycle(matchId, { type: 'practice_ended' });
    },

    appendCheckoutAttempt(matchId, success, tripleMiss = false) {
      return appendLifecycle(matchId, {
        type: 'checkout_attempt',
        success: success ? 1 : 0,
        reason: tripleMiss ? TRIPLE_MISS_REASON : null,
      });
    },

    appendCheckoutUndo(matchId) {
      return appendLifecycle(matchId, { type: 'checkout_attempt_undone' });
    },

    appendCheckoutSkip(matchId) {
      return appendLifecycle(matchId, { type: 'checkout_skipped' });
    },

    appendCheckoutSkipUndo(matchId) {
      return appendLifecycle(matchId, { type: 'checkout_skip_undone' });
    },

    appendSniperDart(matchId, hit, tripleMiss = false) {
      return appendLifecycle(matchId, {
        type: 'sniper_dart',
        success: hit ? 1 : 0,
        reason: tripleMiss ? TRIPLE_MISS_REASON : null,
      });
    },

    appendSniperSkip(matchId) {
      return appendLifecycle(matchId, { type: 'sniper_skipped' });
    },

    appendSniperUndo(matchId) {
      return appendLifecycle(matchId, { type: 'sniper_step_undone' });
    },

    appendSniperOrder(matchId, order) {
      return 'playerIds' in order
        ? appendLifecycle(matchId, { type: 'sniper_players_reordered', sniper_order: order.playerIds.join(',') })
        : appendLifecycle(matchId, { type: 'sniper_targets_reordered', sniper_order: formatSniperTargets(order.targets) });
    },

    appendFinisherAttempt(matchId, success) {
      return appendLifecycle(matchId, { type: 'finisher_attempt', success: success ? 1 : 0 });
    },

    appendFinisherSkip(matchId) {
      return appendLifecycle(matchId, { type: 'finisher_skipped' });
    },

    appendFinisherUndo(matchId) {
      return appendLifecycle(matchId, { type: 'finisher_step_undone' });
    },

    appendFinisherOrder(matchId, order) {
      return 'playerIds' in order
        ? appendLifecycle(matchId, { type: 'finisher_players_reordered', finisher_order: order.playerIds.join(',') })
        : appendLifecycle(matchId, { type: 'finisher_targets_reordered', finisher_order: formatFinisherTargets(order.targets) });
    },

    // Wiersz throws przed wpisem, bo match_events.throw_id na niego wskazuje.
    async appendSniperHit(hit, outcome) {
      const receivedAt = now();
      const row = throwRow(hit, receivedAt);
      const entry =
        'success' in outcome
          ? { type: 'sniper_dart' as const, success: outcome.success ? 1 : 0 }
          : { type: 'throw_flagged' as const, reason: outcome.flag.reason, actor: outcome.flag.actor };
      const seq = await db.transaction().execute(async (trx) => {
        await trx.insertInto('throws').values(row).execute();
        const seq = await nextSeq(trx, row.match_id);
        await trx
          .insertInto('match_events')
          .values({ match_id: row.match_id, seq, throw_id: row.id, ...entry, created_at: receivedAt })
          .execute();
        return seq;
      });
      return { throw: toThrow(row), seq };
    },

    appendSniperVerify(matchId, throwId, hit, success) {
      return db.transaction().execute(async (trx) => {
        const createdAt = now();
        const verifiedSeq = await nextSeq(trx, matchId);
        await trx
          .insertInto('match_events')
          .values({
            match_id: matchId,
            seq: verifiedSeq,
            type: 'throw_verified',
            throw_id: throwId,
            segment: hit.segment,
            multiplier: hit.multiplier,
            actor: 'player',
            created_at: createdAt,
          })
          .execute();
        const seq = verifiedSeq + 1;
        await trx
          .insertInto('match_events')
          .values({ match_id: matchId, seq, type: 'sniper_dart', throw_id: throwId, success: success ? 1 : 0, created_at: createdAt })
          .execute();
        return seq;
      });
    },

    async createTournament(config, order) {
      const id = newTournamentId();
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto('tournaments')
          .values({ id, name: config.name, format: config.format, config: storedConfig(config), created_at: now() })
          .execute();
        await trx
          .insertInto('tournament_players')
          .values(config.playerIds.map((playerId, position) => ({ tournament_id: id, player_id: playerId, position })))
          .execute();
        await insertTournamentEvent(trx, id, { type: 'draw', order: [...order] });
      });
      return id;
    },

    async findTournament(id) {
      const row = await db.selectFrom('tournaments').selectAll().where('id', '=', id).executeTakeFirst();
      return row ? toTournament(row, (await tournamentPlayers([id])).get(id) ?? []) : null;
    },

    async listTournaments() {
      const rows = await db.selectFrom('tournaments').selectAll().orderBy('created_at').orderBy('id').execute();
      const players = await tournamentPlayers(rows.map((row) => row.id));
      return rows.map((row) => toTournament(row, players.get(row.id) ?? []));
    },

    async loadTournamentLog(id) {
      const rows = await db.selectFrom('tournament_events').selectAll().where('tournament_id', '=', id).orderBy('seq').execute();
      return rows.map(toTournamentLogEntry);
    },

    appendTournamentEvent(id, event) {
      return db.transaction().execute((trx) => insertTournamentEvent(trx, id, event));
    },

    startFixture(tournamentId, fixtureId, match) {
      return db.transaction().execute(async (trx) => {
        const matchId = await insertMatch(trx, match, { tournamentId, fixtureId });
        const seq = await insertTournamentEvent(trx, tournamentId, { type: 'fixture_started', fixtureId, matchId });
        return { matchId, seq };
      });
    },

    withdrawPlayer(tournamentId, playerId, abandonMatchIds) {
      return db.transaction().execute(async (trx) => {
        const createdAt = now();
        for (const matchId of abandonMatchIds) {
          const seq = await nextSeq(trx, matchId);
          await trx
            .insertInto('match_events')
            .values({ match_id: matchId, seq, type: 'match_abandoned', player_id: playerId, reason: null, created_at: createdAt })
            .execute();
        }
        return insertTournamentEvent(trx, tournamentId, { type: 'player_withdrawn', playerId });
      });
    },
  };
}
