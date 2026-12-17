import type { Kysely } from 'kysely';
import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';

// Kształt starej tabeli match_events, z której kopiujemy wiersze. Typ Database opisuje już tabelę po migracji.
interface LifecycleMigrationTables {
  match_events: { match_id: string; seq: number; type: string; throw_id: string | null; created_at: string };
  match_events_next: {
    match_id: string;
    seq: number;
    type: string;
    throw_id: string | null;
    player_id: string | null;
    reason: string | null;
    created_at: string;
  };
}

interface CheckoutRuleMigrationTables {
  matches: { practice_mode: string | null; checkout_rule: string | null };
}

// Przebudowa tabeli zamiast ALTER COLUMN, bo SQLite nie umie zdjąć NOT NULL z kolumny.
async function rebuildMatchEvents(db: Kysely<LifecycleMigrationTables>): Promise<void> {
  await db.schema
    .createTable('match_events_next')
    .addColumn('match_id', 'text', (col) => col.notNull().references('matches.id'))
    .addColumn('seq', 'integer', (col) => col.notNull())
    .addColumn('type', 'text', (col) => col.notNull())
    .addColumn('throw_id', 'text', (col) => col.references('throws.id'))
    .addColumn('player_id', 'text', (col) => col.references('players.id'))
    .addColumn('reason', 'text')
    .addColumn('created_at', 'text', (col) => col.notNull())
    // Na PostgreSQL nazwy indeksów ograniczeń są wspólne dla schematu, a match_events_pk jeszcze istnieje.
    .addPrimaryKeyConstraint('match_events_log_pk', ['match_id', 'seq'])
    .execute();
  await db
    .insertInto('match_events_next')
    .columns(['match_id', 'seq', 'type', 'throw_id', 'created_at'])
    .expression(db.selectFrom('match_events').select(['match_id', 'seq', 'type', 'throw_id', 'created_at']))
    .execute();
  await db.schema.dropTable('match_events').execute();
  await db.schema.alterTable('match_events_next').renameTo('match_events').execute();
}

async function createListIndexes(db: Kysely<unknown>): Promise<void> {
  await db.schema.createIndex('throws_match_id_idx').on('throws').column('match_id').execute();
  await db.schema.createIndex('match_players_player_id_idx').on('match_players').column('player_id').execute();
}

async function createTournaments(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('tournaments')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('format', 'text', (col) => col.notNull())
    .addColumn('config', 'text', (col) => col.notNull())
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();
  await db.schema
    .createTable('tournament_players')
    .addColumn('tournament_id', 'text', (col) => col.notNull().references('tournaments.id'))
    .addColumn('player_id', 'text', (col) => col.notNull().references('players.id'))
    .addColumn('position', 'integer', (col) => col.notNull())
    .addPrimaryKeyConstraint('tournament_players_pk', ['tournament_id', 'position'])
    .execute();
  // Kolumny wpisów, których jeszcze nikt nie zapisuje (wycofanie, korekta, udostępnianie), są od razu, żeby nie wymagały migracji.
  await db.schema
    .createTable('tournament_events')
    .addColumn('tournament_id', 'text', (col) => col.notNull().references('tournaments.id'))
    .addColumn('seq', 'integer', (col) => col.notNull())
    .addColumn('type', 'text', (col) => col.notNull())
    .addColumn('draw_order', 'text')
    .addColumn('fixture_id', 'text')
    .addColumn('match_id', 'text', (col) => col.references('matches.id'))
    .addColumn('player_id', 'text', (col) => col.references('players.id'))
    .addColumn('legs_first', 'integer')
    .addColumn('legs_second', 'integer')
    .addColumn('sharing', 'integer')
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addPrimaryKeyConstraint('tournament_events_pk', ['tournament_id', 'seq'])
    .execute();
  await db.schema
    .alterTable('matches')
    .addColumn('tournament_id', 'text', (col) => col.references('tournaments.id'))
    .execute();
  await db.schema.alterTable('matches').addColumn('fixture_id', 'text').execute();
}

const CALIBRATION_POINT_COLUMNS = ['p1_x', 'p1_y', 'p2_x', 'p2_y', 'p3_x', 'p3_y', 'p4_x', 'p4_y'] as const;

async function createCameraPhotos(db: Kysely<unknown>): Promise<void> {
  let table = db.schema
    .createTable('camera_photos')
    .addColumn('id', 'text', (col) => col.primaryKey().notNull())
    .addColumn('camera_id', 'text', (col) => col.notNull().references('cameras.id'))
    .addColumn('match_id', 'text', (col) => col.notNull().references('matches.id'))
    .addColumn('series', 'integer', (col) => col.notNull())
    .addColumn('dart', 'integer', (col) => col.notNull())
    .addColumn('taken_at', 'text', (col) => col.notNull())
    .addColumn('received_at', 'text', (col) => col.notNull())
    .addColumn('image_width', 'integer', (col) => col.notNull())
    .addColumn('image_height', 'integer', (col) => col.notNull());
  for (const column of CALIBRATION_POINT_COLUMNS) {
    table = table.addColumn(column, 'real', (col) => col.notNull());
  }
  await table
    .addColumn('bytes', 'integer', (col) => col.notNull())
    .addColumn('file', 'text', (col) => col.notNull())
    .addColumn('deleted_at', 'text')
    .execute();
  await db.schema.createIndex('camera_photos_match_id_idx').on('camera_photos').column('match_id').execute();
  await db.schema.createIndex('camera_photos_camera_id_idx').on('camera_photos').column('camera_id').execute();
}

async function createCameraPhotoExports(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('camera_photo_exports')
    .addColumn('id', 'text', (col) => col.primaryKey().notNull())
    .addColumn('camera_id', 'text', (col) => col.notNull().references('cameras.id'))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();
  await db.schema
    .createTable('camera_photo_export_items')
    .addColumn('export_id', 'text', (col) => col.notNull().references('camera_photo_exports.id'))
    .addColumn('photo_id', 'text', (col) => col.notNull().references('camera_photos.id'))
    .addPrimaryKeyConstraint('camera_photo_export_items_pk', ['export_id', 'photo_id'])
    .execute();
}

async function addThrowReview(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('throws').addColumn('review', 'text').execute();
  await db.schema.alterTable('match_events').addColumn('segment', 'integer').execute();
  await db.schema.alterTable('match_events').addColumn('multiplier', 'integer').execute();
  await db.schema.alterTable('match_events').addColumn('actor', 'text').execute();
}

async function addLiveHits(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('cameras')
    .addColumn('live_hits', 'integer', (col) => col.notNull().defaultTo(1))
    .execute();
  await db.schema.alterTable('throws').addColumn('photo_id', 'text').execute();
}

async function addFinisher(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('matches').addColumn('finisher_targets', 'text').execute();
  await db.schema.alterTable('match_events').addColumn('finisher_order', 'text').execute();
}

// Tylko typy text, integer i real oraz brak funkcji JSON, żeby migracje działały też na PostgreSQL.
const migrations: Record<string, Migration> = {
  '0001_initial': {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable('players')
        .addColumn('id', 'text', (col) => col.primaryKey())
        .addColumn('name', 'text', (col) => col.notNull())
        .addColumn('avatar', 'text')
        .addColumn('guest', 'integer', (col) => col.notNull())
        .addColumn('created_at', 'text', (col) => col.notNull())
        .execute();

      await db.schema
        .createTable('matches')
        .addColumn('id', 'text', (col) => col.primaryKey())
        .addColumn('type', 'text', (col) => col.notNull())
        .addColumn('practice_mode', 'text')
        .addColumn('starting_score', 'integer')
        .addColumn('legs_to_win', 'integer')
        .addColumn('first_player_index', 'integer')
        .addColumn('counts_to_stats', 'integer', (col) => col.notNull())
        .addColumn('created_at', 'text', (col) => col.notNull())
        .execute();

      await db.schema
        .createTable('match_players')
        .addColumn('match_id', 'text', (col) => col.notNull().references('matches.id'))
        .addColumn('player_id', 'text', (col) => col.notNull().references('players.id'))
        .addColumn('position', 'integer', (col) => col.notNull())
        .addPrimaryKeyConstraint('match_players_pk', ['match_id', 'position'])
        .execute();

      await db.schema
        .createTable('throws')
        .addColumn('id', 'text', (col) => col.primaryKey())
        .addColumn('match_id', 'text', (col) => col.notNull().references('matches.id'))
        .addColumn('event_id', 'text', (col) => col.notNull().unique())
        .addColumn('source', 'text', (col) => col.notNull())
        .addColumn('sequence', 'integer', (col) => col.notNull())
        .addColumn('segment', 'integer', (col) => col.notNull())
        .addColumn('multiplier', 'integer', (col) => col.notNull())
        .addColumn('confidence', 'real', (col) => col.notNull())
        .addColumn('detected_at', 'text', (col) => col.notNull())
        .addColumn('received_at', 'text', (col) => col.notNull())
        .execute();

      await db.schema
        .createTable('match_events')
        .addColumn('match_id', 'text', (col) => col.notNull().references('matches.id'))
        .addColumn('seq', 'integer', (col) => col.notNull())
        .addColumn('type', 'text', (col) => col.notNull())
        .addColumn('throw_id', 'text', (col) => col.notNull().references('throws.id'))
        .addColumn('created_at', 'text', (col) => col.notNull())
        .addPrimaryKeyConstraint('match_events_pk', ['match_id', 'seq'])
        .execute();
    },
  },
  '0002_match_lifecycle': {
    async up(db: Kysely<unknown>) {
      const typed = db as Kysely<LifecycleMigrationTables>;
      // Migrator SQLite nie otwiera transakcji, a przerwana przebudowa nie może zostawić logu bez tabeli.
      // PostgreSQL przekazuje już transakcję.
      if (typed.isTransaction) {
        await rebuildMatchEvents(typed);
        return;
      }
      await typed.transaction().execute(rebuildMatchEvents);
    },
  },
  // Wiersz players zostaje taki, jak przy utworzeniu gracza. Zmiany profilu są dopisywane tutaj.
  '0003_player_changes': {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable('player_changes')
        .addColumn('player_id', 'text', (col) => col.notNull().references('players.id'))
        .addColumn('seq', 'integer', (col) => col.notNull())
        .addColumn('name', 'text', (col) => col.notNull())
        .addColumn('avatar', 'text')
        .addColumn('guest', 'integer', (col) => col.notNull())
        .addColumn('archived_at', 'text')
        .addColumn('created_at', 'text', (col) => col.notNull())
        .addPrimaryKeyConstraint('player_changes_pk', ['player_id', 'seq'])
        .execute();
    },
  },
  // Bez koloru (null) serwer pokazuje kolor wyliczony z id. SQLite dodaje jedną kolumnę na polecenie.
  '0004_player_color': {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable('players').addColumn('color', 'integer').execute();
      await db.schema.alterTable('player_changes').addColumn('color', 'integer').execute();
    },
  },
  // Zakres i ziarno losowania celów treningu checkoutów oraz wynik próby w logu. Stare wiersze dostają null.
  '0005_checkout_practice': {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable('matches').addColumn('checkout_range', 'text').execute();
      await db.schema.alterTable('matches').addColumn('checkout_seed', 'integer').execute();
      await db.schema.alterTable('match_events').addColumn('success', 'integer').execute();
    },
  },
  // Sesje zapisane wcześniej losowały cel po każdej próbie i muszą odtwarzać się tak samo.
  '0006_checkout_rule': {
    async up(db: Kysely<unknown>) {
      const typed = db as Kysely<CheckoutRuleMigrationTables>;
      await typed.schema.alterTable('matches').addColumn('checkout_rule', 'text').execute();
      await typed.updateTable('matches').set({ checkout_rule: 'new_each_attempt' }).where('practice_mode', '=', 'checkouts').execute();
    },
  },
  // match_events nie potrzebuje indeksu, bo wyszukiwanie po match_id obsługuje już klucz główny (match_id, seq).
  '0007_list_indexes': {
    async up(db: Kysely<unknown>) {
      // Jak w 0002_match_lifecycle: SQLite nie dostaje transakcji od migratora, PostgreSQL już ją przekazuje.
      if (db.isTransaction) {
        await createListIndexes(db);
        return;
      }
      await db.transaction().execute(createListIndexes);
    },
  },
  // Widoku turnieju nie zapisujemy. Serwer odtwarza go z konfiguracji, logu turnieju i legów powiązanych meczów.
  '0008_tournaments': {
    async up(db: Kysely<unknown>) {
      // Jak w 0007_list_indexes.
      if (db.isTransaction) {
        await createTournaments(db);
        return;
      }
      await db.transaction().execute(createTournaments);
    },
  },
  '0009_cameras': {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable('cameras')
        .addColumn('id', 'text', (col) => col.primaryKey())
        .addColumn('name', 'text')
        .addColumn('token_hash', 'text', (col) => col.notNull().unique())
        .addColumn('paired_at', 'text', (col) => col.notNull())
        .addColumn('last_seen_at', 'text', (col) => col.notNull())
        .addColumn('disconnected_at', 'text')
        .execute();
    },
  },
  '0010_camera_calibrations': {
    async up(db: Kysely<unknown>) {
      let table = db.schema
        .createTable('camera_calibrations')
        .addColumn('camera_id', 'text', (col) => col.notNull().references('cameras.id'))
        .addColumn('seq', 'integer', (col) => col.notNull())
        .addColumn('image_width', 'integer', (col) => col.notNull())
        .addColumn('image_height', 'integer', (col) => col.notNull());
      for (const column of CALIBRATION_POINT_COLUMNS) {
        table = table.addColumn(column, 'real', (col) => col.notNull());
      }
      await table
        .addColumn('created_at', 'text', (col) => col.notNull())
        .addPrimaryKeyConstraint('camera_calibrations_pk', ['camera_id', 'seq'])
        .execute();
    },
  },
  // Zdjęcia leżą na dysku w katalogu AUTOSCORE_PHOTOS_DIR. Tabela trzyma ich opis i przycięcie.
  '0011_camera_photos': {
    async up(db: Kysely<unknown>) {
      // Jak w 0007_list_indexes.
      if (db.isTransaction) {
        await createCameraPhotos(db);
        return;
      }
      await db.transaction().execute(createCameraPhotos);
    },
  },
  // Eksport pamięta swoje zdjęcia, żeby po pobraniu dało się usunąć dokładnie je.
  '0012_camera_photo_exports': {
    async up(db: Kysely<unknown>) {
      // Jak w 0007_list_indexes.
      if (db.isTransaction) {
        await createCameraPhotoExports(db);
        return;
      }
      await db.transaction().execute(createCameraPhotoExports);
    },
  },
  // Powód weryfikacji od detektora przy rzutce oraz oznaczenia i weryfikacje w logu. Stare wiersze dostają null.
  '0013_throw_review': {
    async up(db: Kysely<unknown>) {
      // Jak w 0007_list_indexes.
      if (db.isTransaction) {
        await addThrowReview(db);
        return;
      }
      await db.transaction().execute(addThrowReview);
    },
  },
  // Przełącznik „Rzuty z kamery” (sparowane telefony dostają włączony) i zdjęcie lotki przy rzutce (stare rzutki bez zdjęcia).
  '0014_live_hits': {
    async up(db: Kysely<unknown>) {
      // Jak w 0007_list_indexes.
      if (db.isTransaction) {
        await addLiveHits(db);
        return;
      }
      await db.transaction().execute(addLiveHits);
    },
  },
  // Pola gry Snajper jako etykiety po przecinku. Stare wiersze dostają null.
  '0015_sniper': {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable('matches').addColumn('sniper_targets', 'text').execute();
    },
  },
  // Zmieniona w trakcie gry kolejność graczy albo pól Snajpera. matches.sniper_targets zostaje kolejnością startową.
  '0016_sniper_order': {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable('match_events').addColumn('sniper_order', 'text').execute();
    },
  },
  // Checkouty gry Finisher i zmieniona w trakcie gry kolejność graczy albo checkoutów. Stare wiersze dostają null.
  '0017_finisher': {
    async up(db: Kysely<unknown>) {
      // Jak w 0007_list_indexes.
      if (db.isTransaction) {
        await addFinisher(db);
        return;
      }
      await db.transaction().execute(addFinisher);
    },
  },
};

const provider: MigrationProvider = {
  getMigrations: () => Promise.resolve(migrations),
};

export async function migrateToLatest<DB>(db: Kysely<DB>): Promise<void> {
  const { error } = await new Migrator({ db, provider }).migrateToLatest();
  if (error) {
    throw error instanceof Error ? error : new Error('Migration failed', { cause: error });
  }
}

export async function migrateTo<DB>(db: Kysely<DB>, target: string): Promise<void> {
  const { error } = await new Migrator({ db, provider }).migrateTo(target);
  if (error) {
    throw error instanceof Error ? error : new Error('Migration failed', { cause: error });
  }
}
