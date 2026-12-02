import type { Camera, CameraCalibration } from '@autoscore/schema';
import type { Kysely, Selectable } from 'kysely';
import type { CameraCalibrationsTable, CamerasTable, Database } from '../db/database.js';

// cameras to ewidencja sparowanych telefonów, a nie log gry, więc tu wolno aktualizować wiersze (ostatni kontakt i odłączenie).
// camera_calibrations tylko dopisujemy.

export interface NewCamera {
  readonly id: string;
  readonly name: string | null;
  readonly tokenHash: string;
  readonly pairedAt: string;
}

export interface CameraStore {
  create(camera: NewCamera): Promise<Camera>;
  list(): Promise<Camera[]>;
  findActiveByTokenHash(hash: string): Promise<Camera | null>;
  findActive(id: string): Promise<Camera | null>;
  touch(id: string, at: string): Promise<void>;
  disconnect(id: string, at: string): Promise<boolean>;
  // null dla nieznanej albo odłączonej kamery.
  setLiveHits(id: string, liveHits: boolean): Promise<Camera | null>;
  saveCalibration(cameraId: string, calibration: CameraCalibration, at: string): Promise<CameraCalibration | null>;
  findCalibration(cameraId: string): Promise<CameraCalibration | null>;
}

function toCamera(row: Selectable<CamerasTable>): Camera {
  return { id: row.id, name: row.name, pairedAt: row.paired_at, lastSeenAt: row.last_seen_at, liveHits: row.live_hits === 1 };
}

function toCalibration(row: Selectable<CameraCalibrationsTable>): CameraCalibration {
  return {
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    points: [
      { x: row.p1_x, y: row.p1_y },
      { x: row.p2_x, y: row.p2_y },
      { x: row.p3_x, y: row.p3_y },
      { x: row.p4_x, y: row.p4_y },
    ],
  };
}

export function createCameraStore(db: Kysely<Database>): CameraStore {
  async function isActive(trx: Kysely<Database>, id: string): Promise<boolean> {
    const row = await trx.selectFrom('cameras').select('id').where('id', '=', id).where('disconnected_at', 'is', null).executeTakeFirst();
    return row !== undefined;
  }

  return {
    async create({ id, name, tokenHash, pairedAt }) {
      const row = { id, name, token_hash: tokenHash, paired_at: pairedAt, last_seen_at: pairedAt, disconnected_at: null, live_hits: 1 };
      await db.insertInto('cameras').values(row).execute();
      return toCamera(row);
    },

    async list() {
      const rows = await db
        .selectFrom('cameras')
        .selectAll()
        .where('disconnected_at', 'is', null)
        .orderBy('paired_at')
        .orderBy('id')
        .execute();
      return rows.map(toCamera);
    },

    async findActiveByTokenHash(hash) {
      const row = await db
        .selectFrom('cameras')
        .selectAll()
        .where('token_hash', '=', hash)
        .where('disconnected_at', 'is', null)
        .executeTakeFirst();
      return row === undefined ? null : toCamera(row);
    },

    async findActive(id) {
      const row = await db.selectFrom('cameras').selectAll().where('id', '=', id).where('disconnected_at', 'is', null).executeTakeFirst();
      return row === undefined ? null : toCamera(row);
    },

    async touch(id, at) {
      await db.updateTable('cameras').set({ last_seen_at: at }).where('id', '=', id).execute();
    },

    async disconnect(id, at) {
      const result = await db
        .updateTable('cameras')
        .set({ disconnected_at: at })
        .where('id', '=', id)
        .where('disconnected_at', 'is', null)
        .executeTakeFirst();
      return result.numUpdatedRows > 0n;
    },

    async setLiveHits(id, liveHits) {
      const result = await db
        .updateTable('cameras')
        .set({ live_hits: liveHits ? 1 : 0 })
        .where('id', '=', id)
        .where('disconnected_at', 'is', null)
        .executeTakeFirst();
      if (result.numUpdatedRows === 0n) {
        return null;
      }
      return this.findActive(id);
    },

    // Kamerę sprawdzamy przed zapisem, bo wiersz nieznanej kamery złamałby klucz obcy i dał 500.
    saveCalibration(cameraId, calibration, at) {
      return db.transaction().execute(async (trx) => {
        if (!(await isActive(trx, cameraId))) {
          return null;
        }
        const last = await trx
          .selectFrom('camera_calibrations')
          .select((eb) => eb.fn.max('seq').as('seq'))
          .where('camera_id', '=', cameraId)
          .executeTakeFirst();
        const [p1, p2, p3, p4] = calibration.points;
        await trx
          .insertInto('camera_calibrations')
          .values({
            camera_id: cameraId,
            seq: Number(last?.seq ?? 0) + 1,
            image_width: calibration.imageWidth,
            image_height: calibration.imageHeight,
            p1_x: p1.x,
            p1_y: p1.y,
            p2_x: p2.x,
            p2_y: p2.y,
            p3_x: p3.x,
            p3_y: p3.y,
            p4_x: p4.x,
            p4_y: p4.y,
            created_at: at,
          })
          .execute();
        return calibration;
      });
    },

    async findCalibration(cameraId) {
      if (!(await isActive(db, cameraId))) {
        return null;
      }
      const row = await db
        .selectFrom('camera_calibrations')
        .selectAll()
        .where('camera_id', '=', cameraId)
        .orderBy('seq', 'desc')
        .limit(1)
        .executeTakeFirst();
      return row === undefined ? null : toCalibration(row);
    },
  };
}
