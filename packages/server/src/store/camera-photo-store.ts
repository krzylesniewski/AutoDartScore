import type { CameraCalibration, CameraPhoto } from '@autoscore/schema';
import type { Kysely, Selectable } from 'kysely';
import type { CameraPhotosTable, Database } from '../db/database.js';

// Wiersze zdjęć i eksportów tylko dopisujemy. Jedyna aktualizacja to deleted_at zdjęcia, gdy jego plik usunie limit miejsca,
// sprzątanie zdjęć bez etykiet albo usunięcie pobranego eksportu.

export interface StoredCameraPhoto extends CameraPhoto {
  readonly calibration: CameraCalibration; // kalibracja w pikselach wycinka
  readonly file: string; // względem katalogu zdjęć
}

export interface CameraPhotoExportRecord {
  readonly id: string;
  readonly cameraId: string;
  readonly createdAt: string;
}

export interface CameraPhotoStore {
  insert(photo: StoredCameraPhoto): Promise<void>;
  // Także usunięte zdjęcie, żeby ponowne wysłanie tego samego id nie zapisało go drugi raz.
  find(id: string): Promise<StoredCameraPhoto | null>;
  findLive(id: string): Promise<StoredCameraPhoto | null>;
  // Bez usuniętych, w kolejności received_at, id.
  list(cameraId: string, matchId?: string): Promise<StoredCameraPhoto[]>;
  // Najstarsze nieusunięte zdjęcie ze wszystkich kamer, kandydat do usunięcia przez limit.
  oldest(): Promise<StoredCameraPhoto | null>;
  totalBytes(): Promise<number>;
  markDeleted(id: string, at: string): Promise<void>;
  // Pary kamera i gra z co najmniej jednym nieusuniętym zdjęciem.
  liveGroups(): Promise<{ cameraId: string; matchId: string }[]>;
  insertExport(record: CameraPhotoExportRecord, photoIds: readonly string[]): Promise<void>;
  findExport(id: string): Promise<CameraPhotoExportRecord | null>;
  // Nieusunięte zdjęcia eksportu, w kolejności received_at, id.
  exportPhotos(exportId: string): Promise<StoredCameraPhoto[]>;
}

const EXPORT_ITEMS_BATCH = 500;

function toPhoto(row: Selectable<CameraPhotosTable>): StoredCameraPhoto {
  return {
    id: row.id,
    cameraId: row.camera_id,
    matchId: row.match_id,
    series: row.series,
    dart: row.dart,
    takenAt: row.taken_at,
    receivedAt: row.received_at,
    bytes: row.bytes,
    calibration: {
      imageWidth: row.image_width,
      imageHeight: row.image_height,
      points: [
        { x: row.p1_x, y: row.p1_y },
        { x: row.p2_x, y: row.p2_y },
        { x: row.p3_x, y: row.p3_y },
        { x: row.p4_x, y: row.p4_y },
      ],
    },
    file: row.file,
  };
}

export function createCameraPhotoStore(db: Kysely<Database>): CameraPhotoStore {
  return {
    async insert(photo) {
      const [p1, p2, p3, p4] = photo.calibration.points;
      await db
        .insertInto('camera_photos')
        .values({
          id: photo.id,
          camera_id: photo.cameraId,
          match_id: photo.matchId,
          series: photo.series,
          dart: photo.dart,
          taken_at: photo.takenAt,
          received_at: photo.receivedAt,
          image_width: photo.calibration.imageWidth,
          image_height: photo.calibration.imageHeight,
          p1_x: p1.x,
          p1_y: p1.y,
          p2_x: p2.x,
          p2_y: p2.y,
          p3_x: p3.x,
          p3_y: p3.y,
          p4_x: p4.x,
          p4_y: p4.y,
          bytes: photo.bytes,
          file: photo.file,
          deleted_at: null,
        })
        .execute();
    },

    async find(id) {
      const row = await db.selectFrom('camera_photos').selectAll().where('id', '=', id).executeTakeFirst();
      return row === undefined ? null : toPhoto(row);
    },

    async findLive(id) {
      const row = await db.selectFrom('camera_photos').selectAll().where('id', '=', id).where('deleted_at', 'is', null).executeTakeFirst();
      return row === undefined ? null : toPhoto(row);
    },

    async list(cameraId, matchId) {
      let query = db.selectFrom('camera_photos').selectAll().where('camera_id', '=', cameraId).where('deleted_at', 'is', null);
      if (matchId !== undefined) {
        query = query.where('match_id', '=', matchId);
      }
      const rows = await query.orderBy('received_at').orderBy('id').execute();
      return rows.map(toPhoto);
    },

    async oldest() {
      const row = await db
        .selectFrom('camera_photos')
        .selectAll()
        .where('deleted_at', 'is', null)
        .orderBy('received_at')
        .orderBy('id')
        .limit(1)
        .executeTakeFirst();
      return row === undefined ? null : toPhoto(row);
    },

    async totalBytes() {
      const row = await db
        .selectFrom('camera_photos')
        .select((eb) => eb.fn.sum<number | string | null>('bytes').as('bytes'))
        .where('deleted_at', 'is', null)
        .executeTakeFirst();
      return Number(row?.bytes ?? 0);
    },

    async markDeleted(id, at) {
      await db.updateTable('camera_photos').set({ deleted_at: at }).where('id', '=', id).where('deleted_at', 'is', null).execute();
    },

    async liveGroups() {
      const rows = await db
        .selectFrom('camera_photos')
        .select(['camera_id', 'match_id'])
        .where('deleted_at', 'is', null)
        .distinct()
        .orderBy('camera_id')
        .orderBy('match_id')
        .execute();
      return rows.map((row) => ({ cameraId: row.camera_id, matchId: row.match_id }));
    },

    async insertExport(record, photoIds) {
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto('camera_photo_exports')
          .values({ id: record.id, camera_id: record.cameraId, created_at: record.createdAt })
          .execute();
        // Paczkami, bo jedno zapytanie ma ograniczoną liczbę parametrów.
        for (let start = 0; start < photoIds.length; start += EXPORT_ITEMS_BATCH) {
          const batch = photoIds.slice(start, start + EXPORT_ITEMS_BATCH);
          await trx
            .insertInto('camera_photo_export_items')
            .values(batch.map((photoId) => ({ export_id: record.id, photo_id: photoId })))
            .execute();
        }
      });
    },

    async findExport(id) {
      const row = await db.selectFrom('camera_photo_exports').selectAll().where('id', '=', id).executeTakeFirst();
      return row === undefined ? null : { id: row.id, cameraId: row.camera_id, createdAt: row.created_at };
    },

    async exportPhotos(exportId) {
      const rows = await db
        .selectFrom('camera_photo_export_items')
        .innerJoin('camera_photos', 'camera_photos.id', 'camera_photo_export_items.photo_id')
        .selectAll('camera_photos')
        .where('camera_photo_export_items.export_id', '=', exportId)
        .where('camera_photos.deleted_at', 'is', null)
        .orderBy('camera_photos.received_at')
        .orderBy('camera_photos.id')
        .execute();
      return rows.map(toPhoto);
    },
  };
}
