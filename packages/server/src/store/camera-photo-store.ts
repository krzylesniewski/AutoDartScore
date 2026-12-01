import type { CameraCalibration, CameraPhoto } from '@autoscore/schema';
import type { Kysely, Selectable } from 'kysely';
import type { CameraPhotosTable, Database } from '../db/database.js';

// Wiersze tylko dopisujemy. Jedyna aktualizacja to deleted_at, gdy limit miejsca usunie plik zdjęcia.

export interface StoredCameraPhoto extends CameraPhoto {
  readonly calibration: CameraCalibration; // kalibracja w pikselach wycinka
  readonly file: string; // względem katalogu zdjęć
}

export interface CameraPhotoStore {
  insert(photo: StoredCameraPhoto): Promise<void>;
  find(id: string): Promise<StoredCameraPhoto | null>;
  // Bez usuniętych, w kolejności received_at, id.
  list(cameraId: string, matchId?: string): Promise<StoredCameraPhoto[]>;
  // Najstarsze nieusunięte zdjęcie ze wszystkich kamer, kandydat do usunięcia przez limit.
  oldest(): Promise<StoredCameraPhoto | null>;
  totalBytes(): Promise<number>;
  markDeleted(id: string, at: string): Promise<void>;
}

function toPhoto(row: Selectable<CameraPhotosTable>): StoredCameraPhoto {
  return {
    id: row.id,
    cameraId: row.camera_id,
    matchId: row.match_id,
    legIndex: row.leg_index,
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
          leg_index: photo.legIndex,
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
  };
}
