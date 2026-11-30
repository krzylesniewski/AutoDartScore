import type { Camera } from '@autoscore/schema';
import type { Kysely, Selectable } from 'kysely';
import type { CamerasTable, Database } from '../db/database.js';

// Ewidencja sparowanych telefonów, a nie log gry, więc tu wolno aktualizować wiersze (ostatni kontakt i odłączenie).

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
  touch(id: string, at: string): Promise<void>;
  disconnect(id: string, at: string): Promise<boolean>;
}

function toCamera(row: Selectable<CamerasTable>): Camera {
  return { id: row.id, name: row.name, pairedAt: row.paired_at, lastSeenAt: row.last_seen_at };
}

export function createCameraStore(db: Kysely<Database>): CameraStore {
  return {
    async create({ id, name, tokenHash, pairedAt }) {
      const row = { id, name, token_hash: tokenHash, paired_at: pairedAt, last_seen_at: pairedAt, disconnected_at: null };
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
  };
}
