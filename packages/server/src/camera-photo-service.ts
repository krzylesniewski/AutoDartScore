import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  UploadCameraPhotoRequest,
  type CameraActiveMatch,
  type CameraCalibration,
  type CameraPhoto,
  type CameraPhotoSummary,
} from '@autoscore/schema';
import { jpegSize } from '@autoscore/vision';
import { currentLegIndex, wonLegs } from './camera-photos/legs.js';
import { photoFileName, photoSessions, type PhotoSession } from './camera-photos/pairing.js';
import { zipStream, type ZipEntry } from './camera-photos/zip.js';
import { HttpError, invalidRequest, notFound } from './errors.js';
import type { MatchService } from './match-service.js';
import type { ReplayCache } from './replay-cache.js';
import { createSerialQueue } from './serial-queue.js';
import type { CameraPhotoStore, StoredCameraPhoto } from './store/camera-photo-store.js';
import type { CameraStore } from './store/camera-store.js';
import type { Store } from './store/store.js';

export interface PhotoOptions {
  readonly dir: string;
  readonly maxBytes: number; // limit wszystkich zdjęć na dysku. Po jego przekroczeniu znikają najstarsze
}

export interface CameraPhotoService {
  activeMatch(cameraId: string): Promise<CameraActiveMatch>;
  upload(cameraId: string, body: unknown): Promise<{ statusCode: 200 | 201; photo: CameraPhoto }>;
  summary(cameraId: string): Promise<CameraPhotoSummary>;
  // Strumień ZIP. Błędy (nieznana kamera, wyłączone zdjęcia, odtworzenie gry) wychodzą przed pierwszym bajtem.
  export(cameraId: string): Promise<AsyncGenerator<Uint8Array>>;
}

interface Dependencies {
  readonly photos: CameraPhotoStore;
  readonly cameras: CameraStore;
  readonly matches: MatchService;
  readonly store: Store;
  readonly cache: ReplayCache;
  readonly options: PhotoOptions | null;
  readonly now: () => number;
}

// Jeden klucz dla wszystkich zapisów, bo limit miejsca i sprawdzenie powtórki dotyczą całego katalogu.
const UPLOAD_KEY = 'camera-photos';

function photosDisabled(): HttpError {
  return new HttpError(503, 'photos_disabled', 'Photo storage is not configured');
}

function invalidPhoto(message: string): HttpError {
  return new HttpError(400, 'invalid_photo', message);
}

function toPhoto({ id, cameraId, matchId, legIndex, series, dart, takenAt, receivedAt, bytes }: StoredCameraPhoto): CameraPhoto {
  return { id, cameraId, matchId, legIndex, series, dart, takenAt, receivedAt, bytes };
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

// Ten sam format co calibrationJson we froncie (packages/web/src/camera/calibration-file.ts): punkty do 0,1 px.
export function calibrationJson(calibration: CameraCalibration): string {
  const round = ({ x, y }: { x: number; y: number }) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  const [p1, p2, p3, p4] = calibration.points;
  const rounded: CameraCalibration = {
    imageWidth: calibration.imageWidth,
    imageHeight: calibration.imageHeight,
    points: [round(p1), round(p2), round(p3), round(p4)],
  };
  return `${JSON.stringify(rounded, null, 2)}\n`;
}

export function createCameraPhotoService({ photos, cameras, matches, store, cache, options, now }: Dependencies): CameraPhotoService {
  const queue = createSerialQueue();

  async function activeCamera(cameraId: string) {
    const camera = await cameras.findActive(cameraId);
    if (camera === null) {
      throw notFound(`Camera ${cameraId}`);
    }
    return camera;
  }

  // Sesje wszystkich gier kamery. Łączymy przy każdym odczycie, więc cofnięta albo dopisana rzutka od razu zmienia etykiety.
  async function sessionsOf(cameraId: string): Promise<PhotoSession<StoredCameraPhoto>[]> {
    const byMatch = new Map<string, StoredCameraPhoto[]>();
    for (const photo of await photos.list(cameraId)) {
      const list = byMatch.get(photo.matchId) ?? [];
      list.push(photo);
      byMatch.set(photo.matchId, list);
    }
    const sessions: PhotoSession<StoredCameraPhoto>[] = [];
    for (const [matchId, matchPhotos] of byMatch) {
      const match = await store.findMatch(matchId);
      if (match === null) {
        continue;
      }
      sessions.push(...photoSessions(match, wonLegs(await cache.one(match)), matchPhotos));
    }
    return sessions;
  }

  async function prune(maxBytes: number, dir: string): Promise<void> {
    while ((await photos.totalBytes()) > maxBytes) {
      const oldest = await photos.oldest();
      if (oldest === null) {
        return;
      }
      await rm(path.join(dir, oldest.file), { force: true });
      await photos.markDeleted(oldest.id, new Date(now()).toISOString());
    }
  }

  async function readPhoto(dir: string, photo: StoredCameraPhoto): Promise<Uint8Array | null> {
    try {
      return await readFile(path.join(dir, photo.file));
    } catch (error) {
      if (isMissingFile(error)) {
        return null;
      }
      throw error;
    }
  }

  async function* sessionEntries(dir: string, session: PhotoSession<StoredCameraPhoto>, camera: string): AsyncGenerator<ZipEntry> {
    const written = new Set<string>();
    const missing = new Set<string>();
    const events = [];
    for (const event of session.events) {
      const before = `${photoFileName(event.turn, event.dart - 1)}.jpg`;
      const after = `${event.id}.jpg`;
      // Zdjęcie „przed” to zwykle „po” poprzedniej lotki, więc każde czytamy najwyżej raz.
      const files: { photo: StoredCameraPhoto; name: string; data: Uint8Array }[] = [];
      for (const [photo, name] of [
        [event.before, before],
        [event.after, after],
      ] as const) {
        if (written.has(photo.id) || missing.has(photo.id)) {
          continue;
        }
        const data = await readPhoto(dir, photo);
        if (data === null) {
          missing.add(photo.id);
        } else {
          files.push({ photo, name, data });
        }
      }
      if (missing.has(event.before.id) || missing.has(event.after.id)) {
        continue;
      }
      for (const { photo, name, data } of files) {
        written.add(photo.id);
        yield { name: `${session.name}/${name}`, modifiedAt: new Date(photo.receivedAt), data };
      }
      events.push({ id: event.id, before, after, expected: event.expected });
    }
    if (events.length === 0) {
      return;
    }
    const modifiedAt = new Date(now());
    const labels = { session: session.name, recordedAt: session.firstPhoto.takenAt, camera, events };
    yield { name: `${session.name}/labels.json`, modifiedAt, data: Buffer.from(`${JSON.stringify(labels, null, 2)}\n`) };
    yield { name: `${session.name}/calibration.json`, modifiedAt, data: Buffer.from(calibrationJson(session.calibration)) };
  }

  return {
    // Trening checkoutów nie przyjmuje rzutek, a Free run nie ma legu, który można wygrać, więc ich zdjęć nie da się oznaczyć.
    async activeMatch(cameraId) {
      await activeCamera(cameraId);
      const active = (await matches.list({ status: 'unfinished' })).find(
        (item) => item.status === 'in_progress' && item.practiceMode !== 'checkouts' && item.practiceMode !== 'free_run',
      );
      const match = active === undefined ? null : await store.findMatch(active.id);
      if (match === null) {
        return { match: null };
      }
      return { match: { id: match.id, legIndex: currentLegIndex((await cache.one(match)).game) } };
    },

    upload(cameraId, body) {
      return queue(UPLOAD_KEY, async () => {
        await activeCamera(cameraId);
        if (options === null) {
          throw photosDisabled();
        }
        const parsed = UploadCameraPhotoRequest.safeParse(body);
        if (!parsed.success) {
          throw invalidRequest(parsed.error.issues);
        }
        const request = parsed.data;
        const match = await store.findMatch(request.matchId);
        if (match === null) {
          throw notFound(`Match ${request.matchId}`);
        }
        if (match.practiceMode === 'checkouts') {
          throw new HttpError(409, 'throws_not_allowed', `Match ${match.id} is a checkout practice and takes no throws`);
        }
        const bytes = Buffer.from(request.image, 'base64');
        let size: { width: number; height: number };
        try {
          size = jpegSize(bytes);
        } catch (error) {
          throw invalidPhoto(`Photo is not a JPEG: ${error instanceof Error ? error.message : String(error)}`);
        }
        const { imageWidth, imageHeight } = request.calibration;
        if (size.width !== imageWidth || size.height !== imageHeight) {
          throw invalidPhoto(`Photo is ${size.width}x${size.height}, calibration is ${imageWidth}x${imageHeight}`);
        }

        const existing = await photos.find(request.photoId);
        if (existing !== null) {
          if (existing.cameraId !== cameraId) {
            throw new HttpError(409, 'photo_conflict', `Photo ${request.photoId} belongs to another camera`);
          }
          return { statusCode: 200, photo: toPhoto(existing) };
        }

        const file = path.join(cameraId, `${request.photoId}.jpg`);
        const target = path.join(options.dir, file);
        const temp = `${target}.${randomUUID()}.tmp`;
        await mkdir(path.dirname(target), { recursive: true });
        // Zapis przez nazwę tymczasową, żeby przerwany zapis nie zostawił uciętego zdjęcia pod docelową nazwą.
        try {
          await writeFile(temp, bytes);
          await rename(temp, target);
        } catch (error) {
          await rm(temp, { force: true });
          throw error;
        }
        const stored: StoredCameraPhoto = {
          id: request.photoId,
          cameraId,
          matchId: match.id,
          legIndex: request.legIndex,
          series: request.series,
          dart: request.dart,
          takenAt: request.takenAt,
          receivedAt: new Date(now()).toISOString(),
          bytes: bytes.length,
          calibration: request.calibration,
          file,
        };
        try {
          await photos.insert(stored);
        } catch (error) {
          await rm(target, { force: true });
          throw error;
        }
        await prune(options.maxBytes, options.dir);
        return { statusCode: 201, photo: toPhoto(stored) };
      });
    },

    async summary(cameraId) {
      await activeCamera(cameraId);
      const list = await photos.list(cameraId);
      const sessions = await sessionsOf(cameraId);
      return {
        photos: list.length,
        labelled: sessions.reduce((sum, session) => sum + session.events.length, 0),
        bytes: list.reduce((sum, photo) => sum + photo.bytes, 0),
      };
    },

    async export(cameraId) {
      const camera = await activeCamera(cameraId);
      if (options === null) {
        throw photosDisabled();
      }
      const { dir } = options;
      const sessions = await sessionsOf(cameraId);
      const name = camera.name ?? camera.id;
      async function* entries(): AsyncGenerator<ZipEntry> {
        for (const session of sessions) {
          yield* sessionEntries(dir, session, name);
        }
      }
      return zipStream(entries());
    },
  };
}
