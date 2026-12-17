import { Kysely, SqliteDialect, type Generated } from 'kysely';
import { nodeSqliteDatabase } from './node-sqlite.js';

// Wartości logiczne trzymamy jako integer 0/1, a daty jako tekst ISO, żeby schemat dał się przenieść na PostgreSQL.
export interface PlayersTable {
  id: string;
  name: string;
  avatar: string | null;
  color: number | null; // null: kolor z defaultPlayerColor(id)
  guest: number;
  created_at: string;
}

export interface MatchesTable {
  id: string;
  type: string;
  practice_mode: string | null;
  starting_score: number | null;
  legs_to_win: number | null;
  first_player_index: number | null;
  counts_to_stats: number;
  checkout_range: string | null; // tylko w treningu checkoutów
  checkout_seed: number | null; // tylko w treningu checkoutów, od 0 do MAX_CHECKOUT_SEED
  checkout_rule: string | null; // tylko w treningu checkoutów, CheckoutRule z @autoscore/schema
  sniper_targets: string | null; // tylko w Snajperze, etykiety pól po przecinku, np. D20,D6,25,Bull
  finisher_targets: string | null; // tylko w Finisherze, checkouty po przecinku, np. 121,40,87
  tournament_id: string | null; // tylko w meczu turnieju
  fixture_id: string | null; // tylko w meczu turnieju
  created_at: string;
}

export interface MatchPlayersTable {
  match_id: string;
  player_id: string;
  position: number;
}

export interface ThrowsTable {
  id: string;
  match_id: string;
  event_id: string;
  source: string;
  sequence: number;
  segment: number;
  multiplier: number;
  confidence: number;
  detected_at: string;
  received_at: string;
  review: string | null; // HitReview jako JSON, tylko gdy trafienie je miało
  photo_id: string | null; // zdjęcie lotki z telefonu, tylko gdy trafienie je miało
}

export type MatchEventType =
  | 'throw'
  | 'undo'
  | 'match_abandoned'
  | 'match_resumed'
  | 'practice_ended'
  | 'checkout_attempt'
  | 'checkout_attempt_undone'
  | 'checkout_skipped'
  | 'checkout_skip_undone'
  | 'throw_flagged'
  | 'throw_verified'
  | 'sniper_dart'
  | 'sniper_skipped'
  | 'sniper_step_undone'
  | 'sniper_players_reordered'
  | 'sniper_targets_reordered'
  | 'finisher_attempt'
  | 'finisher_skipped'
  | 'finisher_step_undone'
  | 'finisher_players_reordered'
  | 'finisher_targets_reordered';

// Log gry: tylko dopisywanie. Stan meczu wynika z odtworzenia wpisów w kolejności seq.
// throw_id mają throw, undo, throw_flagged i throw_verified, a sniper_dart tylko z trafienia kamery. player_id ma tylko
// match_abandoned, a reason match_abandoned, throw_flagged oraz checkout_attempt i sniper_dart (tylko triple_miss, przy success 0).
// success (0 albo 1) mają checkout_attempt, sniper_dart i finisher_attempt.
// actor (system albo player) mają throw_flagged i throw_verified, a segment i multiplier (wartość po weryfikacji) tylko throw_verified.
// checkout_attempt_undone cofa ostatnią próbę, a checkout_skip_undone ostatnie pominięcie (checkout_skipped).
// sniper_step_undone cofa ostatni krok Snajpera: rzutkę (sniper_dart), pominięcie pola (sniper_skipped) albo zmianę kolejności.
// sniper_order mają tylko sniper_players_reordered i sniper_targets_reordered. Kolejność graczy to ich id po przecinku
// (id nadaje serwer, to UUID), a kolejność pól ma format etykiet z matches.sniper_targets.
// finisher_step_undone cofa ostatni krok Finishera: próbę (finisher_attempt), pominięcie checkoutu (finisher_skipped) albo
// zmianę kolejności. finisher_order mają tylko finisher_players_reordered i finisher_targets_reordered. Kolejność graczy ma
// format jak w sniper_order, a kolejność checkoutów jak w matches.finisher_targets.
export interface MatchEventsTable {
  match_id: string;
  seq: number;
  type: MatchEventType;
  throw_id: string | null;
  player_id: string | null;
  reason: string | null;
  success: number | null;
  segment: number | null;
  multiplier: number | null;
  actor: string | null;
  sniper_order: string | null;
  finisher_order: string | null;
  created_at: string;
}

// Zmiany profilu: tylko dopisywanie. Każdy wiersz to pełny profil po zmianie, a aktualny ma najwyższy seq.
export interface PlayerChangesTable {
  player_id: string;
  seq: number;
  name: string;
  avatar: string | null;
  color: number | null;
  guest: number;
  archived_at: string | null;
  created_at: string;
}

// Pola konfiguracji poza name, format i playerIds trzymamy w config jako JSON. Gracze są w tournament_players.
export interface TournamentsTable {
  id: string;
  name: string;
  format: string;
  config: string;
  created_at: string;
}

export interface TournamentPlayersTable {
  tournament_id: string;
  player_id: string;
  position: number; // kolejność zgłoszenia
}

export type TournamentEventType = 'draw' | 'fixture_started' | 'player_withdrawn' | 'result_corrected' | 'sharing_changed' | 'archived';

// Log turnieju: tylko dopisywanie. Widok turnieju wynika z konfiguracji, tego logu i legów powiązanych meczów.
// draw_order (JSON z listą id graczy) ma tylko draw. fixture_id ma fixture_started i result_corrected, match_id tylko fixture_started.
// player_id ma tylko player_withdrawn, legs_first i legs_second tylko result_corrected, sharing (0 albo 1) tylko sharing_changed.
export interface TournamentEventsTable {
  tournament_id: string;
  seq: number;
  type: TournamentEventType;
  draw_order: string | null;
  fixture_id: string | null;
  match_id: string | null;
  player_id: string | null;
  legs_first: number | null;
  legs_second: number | null;
  sharing: number | null;
  created_at: string;
}

// disconnected_at zapisujemy raz i nigdy nie czyścimy. last_seen_at to ewidencja urządzenia, nie log gry, więc jest nadpisywane.
export interface CamerasTable {
  id: string;
  name: string | null;
  token_hash: string;
  paired_at: string;
  last_seen_at: string;
  disconnected_at: string | null;
  live_hits: Generated<number>; // 1, gdy trafienia z tego telefonu idą do gry. Domyślnie 1
}

// Wiersze tylko dopisujemy, aktualna kalibracja ma najwyższy seq. p1-p4 idą w kolejności punktów z CameraCalibration.
export interface CameraCalibrationsTable {
  camera_id: string;
  seq: number;
  image_width: number;
  image_height: number;
  p1_x: number;
  p1_y: number;
  p2_x: number;
  p2_y: number;
  p3_x: number;
  p3_y: number;
  p4_x: number;
  p4_y: number;
  created_at: string;
}

// Wiersz dopisujemy raz. Jedyna zmiana to deleted_at, gdy limit miejsca, sprzątanie albo usunięcie eksportu usunie plik. file jest względny do katalogu zdjęć.
// image_width, image_height i p1-p4 to kalibracja w pikselach wycinka, jak w camera_calibrations.
// series to numer serii zdjęć w grze według telefonu, a nie numer tury.
export interface CameraPhotosTable {
  id: string;
  camera_id: string;
  match_id: string;
  series: number;
  dart: number;
  taken_at: string;
  received_at: string;
  image_width: number;
  image_height: number;
  p1_x: number;
  p1_y: number;
  p2_x: number;
  p2_y: number;
  p3_x: number;
  p3_y: number;
  p4_x: number;
  p4_y: number;
  bytes: number;
  file: string;
  deleted_at: string | null;
}

// Zapis jednego eksportu ZIP. Pozycje to zdjęcia, które trafiły do pliku, żeby dało się potem usunąć dokładnie je.
export interface CameraPhotoExportsTable {
  id: string;
  camera_id: string;
  created_at: string;
}

export interface CameraPhotoExportItemsTable {
  export_id: string;
  photo_id: string;
}

export interface Database {
  players: PlayersTable;
  player_changes: PlayerChangesTable;
  matches: MatchesTable;
  match_players: MatchPlayersTable;
  throws: ThrowsTable;
  match_events: MatchEventsTable;
  tournaments: TournamentsTable;
  tournament_players: TournamentPlayersTable;
  tournament_events: TournamentEventsTable;
  cameras: CamerasTable;
  camera_calibrations: CameraCalibrationsTable;
  camera_photos: CameraPhotosTable;
  camera_photo_exports: CameraPhotoExportsTable;
  camera_photo_export_items: CameraPhotoExportItemsTable;
}

export function openDatabase(path: string): Kysely<Database> {
  return new Kysely<Database>({ dialect: new SqliteDialect({ database: nodeSqliteDatabase(path) }) });
}
