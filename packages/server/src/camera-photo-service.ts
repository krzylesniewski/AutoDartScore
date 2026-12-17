import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  UploadCameraPhotoRequest,
  type CameraActiveMatch,
  type CameraCalibration,
  type CameraPhoto,
  type CameraPhotoExport,
  type CameraPhotoExportDeletion,
  type CameraPhotoSummary,
} from '@autoscore/schema';
import { jpegSize } from '@autoscore/vision';
import { finishedMatchTurns } from './camera-photos/match-turns.js';
import { photoFileName, photoSessions, type PhotoEvent, type PhotoSession } from './camera-photos/pairing.js';
import { zipStream, type ZipEntry } from './camera-photos/zip.js';
import { HttpError, invalidRequest, notFound } from './errors.js';
import type { MatchService } from './match-service.js';
import type { ReplayedMatch } from './replay.js';
import type { ReplayCache } from './replay-cache.js';
import { createSerialQueue } from './serial-queue.js';
import type { CameraPhotoExportRecord, CameraPhotoStore, StoredCameraPhoto } from './store/camera-photo-store.js';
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
  // Strumień ZIP i id zapisu eksportu. Błędy (nieznana kamera, wyłączone zdjęcia, odtworzenie gry) wychodzą przed pierwszym bajtem.
  export(cameraId: string): Promise<{ exportId: string; zip: AsyncGenerator<Uint8Array> }>;
  findExport(cameraId: string, exportId: string): Promise<CameraPhotoExport>;
  deleteExport(cameraId: string, exportId: string): Promise<CameraPhotoExportDeletion>;
  // JPEG zdjęcia lotki przypiętego do rzutki. Zdjęcie może dotrzeć po rzutce, więc do tego czasu jest 404.
  throwPhoto(matchId: string, throwId: string): Promise<Buffer>;
}

interface Dependencies {
  readonly photos: CameraPhotoStore;
  readonly cameras: CameraStore;
  readonly matches: MatchService;
  readonly store: Store;
  readonly cache: ReplayCache;
  readonly options: PhotoOptions | null;
  readonly now: () => number;
  readonly matchLockMs: number; // jak w MatchService: tyle po rzutce kończącej grę da się jeszcze cofać
}

// Jeden klucz dla wszystkich operacji na zdjęciach, bo limit miejsca, sprzątanie i usuwanie dotyczą całego katalogu.
const UPLOAD_KEY = 'camera-photos';

interface ExportedSession {
  readonly session: PhotoSession<StoredCameraPhoto>;
  readonly events: readonly PhotoEvent<StoredCameraPhoto>[];
}

function photosDisabled(): HttpError {
  return new HttpError(503, 'photos_disabled', 'Photo storage is not configured');
}

function invalidPhoto(message: string): HttpError {
  return new HttpError(400, 'invalid_photo', message);
}

function toPhoto({ id, cameraId, matchId, series, dart, takenAt, receivedAt, bytes }: StoredCameraPhoto): CameraPhoto {
  return { id, cameraId, matchId, series, dart, takenAt, receivedAt, bytes };
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function sumBytes(list: readonly StoredCameraPhoto[]): number {
  return list.reduce((sum, photo) => sum + photo.bytes, 0);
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

export function createCameraPhotoService({
  photos,
  cameras,
  matches,
  store,
  cache,
  options,
  now,
  matchLockMs,
}: Dependencies): CameraPhotoService {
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
      sessions.push(...photoSessions(match, finishedMatchTurns(await cache.one(match)), matchPhotos));
    }
    return sessions;
  }

  async function removePhoto(dir: string, photo: StoredCameraPhoto): Promise<void> {
    await rm(path.join(dir, photo.file), { force: true });
    await photos.markDeleted(photo.id, new Date(now()).toISOString());
  }

  async function prune(maxBytes: number, dir: string): Promise<void> {
    while ((await photos.totalBytes()) > maxBytes) {
      const oldest = await photos.oldest();
      if (oldest === null) {
        return;
      }
      await removePhoto(dir, oldest);
    }
  }

  // Zakończonej gry nie ruszamy przed blokadą, bo cofnięcie rzutki może jeszcze zmienić łączenie zdjęć z turami.
  function resolved(replayed: ReplayedMatch): boolean {
    if (replayed.abandonment !== null || replayed.endedAt !== null) {
      return true;
    }
    return replayed.finishedAt !== null && now() >= Date.parse(replayed.finishedAt) + matchLockMs;
  }

  // Zdjęcia, których już nigdy nie da się połączyć z rzutkami. null, gdy grę trzeba zostawić w spokoju.
  async function unpairedPhotos(cameraId: string, matchId: string): Promise<StoredCameraPhoto[] | null> {
    const list = await photos.list(cameraId, matchId);
    const match = await store.findMatch(matchId);
    if (match === null) {
      return list;
    }
    const replayed = await cache.one(match);
    if (!resolved(replayed)) {
      return null;
    }
    return photoSessions(match, finishedMatchTurns(replayed), list).length === 0 ? list : null;
  }

  // Wywoływane tylko w kolejce UPLOAD_KEY.
  async function sweepUnpaired(): Promise<void> {
    if (options === null) {
      return;
    }
    for (const { cameraId, matchId } of await photos.liveGroups()) {
      let unpaired: StoredCameraPhoto[] | null;
      try {
        unpaired = await unpairedPhotos(cameraId, matchId);
      } catch {
        // Jedna zepsuta gra nie może blokować zdjęć ani ustawień. Jej zdjęcia zostają.
        continue;
      }
      for (const photo of unpaired ?? []) {
        await removePhoto(options.dir, photo);
      }
    }
  }

  async function fileExists(dir: string, photo: StoredCameraPhoto): Promise<boolean> {
    try {
      await stat(path.join(dir, photo.file));
      return true;
    } catch (error) {
      if (isMissingFile(error)) {
        return false;
      }
      throw error;
    }
  }

  // Zdarzenia, których oba pliki są na dysku. Ta sama lista idzie do zapisu eksportu i do ZIP.
  async function exportedSessions(dir: string, cameraId: string): Promise<ExportedSession[]> {
    const present = new Map<string, boolean>();
    async function isPresent(photo: StoredCameraPhoto): Promise<boolean> {
      let known = present.get(photo.id);
      if (known === undefined) {
        known = await fileExists(dir, photo);
        present.set(photo.id, known);
      }
      return known;
    }
    const result: ExportedSession[] = [];
    for (const session of await sessionsOf(cameraId)) {
      const events: PhotoEvent<StoredCameraPhoto>[] = [];
      for (const event of session.events) {
        if ((await isPresent(event.before)) && (await isPresent(event.after))) {
          events.push(event);
        }
      }
      if (events.length > 0) {
        result.push({ session, events });
      }
    }
    return result;
  }

  async function* sessionEntries(dir: string, { session, events }: ExportedSession, camera: string): AsyncGenerator<ZipEntry> {
    // Zdjęcie „przed” to zwykle „po” poprzedniej lotki, więc każde zapisujemy raz.
    const written = new Set<string>();
    const labels = [];
    for (const event of events) {
      const before = `${photoFileName(event.turn, event.dart - 1)}.jpg`;
      const after = `${event.id}.jpg`;
      for (const [photo, name] of [
        [event.before, before],
        [event.after, after],
      ] as const) {
        if (written.has(photo.id)) {
          continue;
        }
        written.add(photo.id);
        const data = await readFile(path.join(dir, photo.file));
        yield { name: `${session.name}/${name}`, modifiedAt: new Date(photo.receivedAt), data };
      }
      labels.push({ id: event.id, before, after, expected: event.expected, source: event.source, verified: event.verified });
    }
    const modifiedAt = new Date(now());
    const file = { session: session.name, recordedAt: session.firstPhoto.takenAt, camera, events: labels };
    yield { name: `${session.name}/labels.json`, modifiedAt, data: Buffer.from(`${JSON.stringify(file, null, 2)}\n`) };
    yield { name: `${session.name}/calibration.json`, modifiedAt, data: Buffer.from(calibrationJson(session.calibration)) };
  }

  // Wspólne sprawdzenia tras eksportu. Id spoza bazy, także o złym formacie, i eksport innej kamery dają 404.
  async function ownExport(cameraId: string, exportId: string): Promise<{ dir: string; record: CameraPhotoExportRecord }> {
    await activeCamera(cameraId);
    if (options === null) {
      throw photosDisabled();
    }
    await sweepUnpaired();
    const record = await photos.findExport(exportId);
    if (record === null || record.cameraId !== cameraId) {
      throw notFound(`Photo export ${exportId}`);
    }
    return { dir: options.dir, record };
  }

  return {
    // Trening checkoutów i Finisher nie przyjmują rzutek, a Free run się nie kończy, więc ich zdjęć nie da się oznaczyć.
    // Snajper przyjmuje trafienia z telefonu, choć jego zdjęć serwer nie zapisuje.
    async activeMatch(cameraId) {
      const camera = await activeCamera(cameraId);
      const active = (await matches.list({ status: 'unfinished' })).find(
        (item) =>
          item.status === 'in_progress' &&
          item.practiceMode !== 'checkouts' &&
          item.practiceMode !== 'finisher' &&
          item.practiceMode !== 'free_run',
      );
      const match = active === undefined ? null : await store.findMatch(active.id);
      return { match: match === null ? null : { id: match.id }, liveHits: camera.liveHits };
    },

    upload(cameraId, body) {
      return queue(UPLOAD_KEY, async () => {
        await activeCamera(cameraId);
        if (options === null) {
          throw photosDisabled();
        }
        await sweepUnpaired();
        const parsed = UploadCameraPhotoRequest.safeParse(body);
        if (!parsed.success) {
          throw invalidRequest(parsed.error.issues);
        }
        const request = parsed.data;
        const match = await store.findMatch(request.matchId);
        if (match === null) {
          throw notFound(`Match ${request.matchId}`);
        }
        if (match.practiceMode === 'checkouts' || match.practiceMode === 'sniper' || match.practiceMode === 'finisher') {
          throw new HttpError(409, 'throws_not_allowed', `Match ${match.id} is a practice mode that takes no throws`);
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

    summary(cameraId) {
      return queue(UPLOAD_KEY, async () => {
        await activeCamera(cameraId);
        await sweepUnpaired();
        const list = await photos.list(cameraId);
        const sessions = await sessionsOf(cameraId);
        return {
          photos: list.length,
          labelled: sessions.reduce((sum, session) => sum + session.events.length, 0),
          bytes: sumBytes(list),
        };
      });
    },

    async export(cameraId) {
      const { exportId, dir, name, sessions } = await queue(UPLOAD_KEY, async () => {
        const camera = await activeCamera(cameraId);
        if (options === null) {
          throw photosDisabled();
        }
        await sweepUnpaired();
        const { dir } = options;
        const sessions = await exportedSessions(dir, cameraId);
        const photoIds = new Set(sessions.flatMap(({ events }) => events.flatMap((event) => [event.before.id, event.after.id])));
        const exportId = randomUUID();
        await photos.insertExport({ id: exportId, cameraId, createdAt: new Date(now()).toISOString() }, [...photoIds]);
        return { exportId, dir, name: camera.name ?? camera.id, sessions };
      });
      async function* entries(): AsyncGenerator<ZipEntry> {
        for (const session of sessions) {
          yield* sessionEntries(dir, session, name);
        }
      }
      return { exportId, zip: zipStream(entries()) };
    },

    findExport(cameraId, exportId) {
      return queue(UPLOAD_KEY, async () => {
        const { record } = await ownExport(cameraId, exportId);
        const list = await photos.exportPhotos(record.id);
        return { ...record, photos: list.length, bytes: sumBytes(list) };
      });
    },

    deleteExport(cameraId, exportId) {
      return queue(UPLOAD_KEY, async () => {
        const { dir, record } = await ownExport(cameraId, exportId);
        const list = await photos.exportPhotos(record.id);
        for (const photo of list) {
          await removePhoto(dir, photo);
        }
        return { photos: list.length, bytes: sumBytes(list) };
      });
    },

    async throwPhoto(matchId, throwId) {
      if (options === null) {
        throw photosDisabled();
      }
      const match = await store.findMatch(matchId);
      if (match === null) {
        throw notFound(`Match ${matchId}`);
      }
      const photoId = (await cache.one(match)).log.throws.get(throwId)?.photoId;
      if (photoId === undefined) {
        throw notFound(`Photo of throw ${throwId}`);
      }
      const photo = await photos.findLive(photoId);
      if (photo === null || photo.matchId !== matchId) {
        throw notFound(`Photo of throw ${throwId}`);
      }
      try {
        return await readFile(path.join(options.dir, photo.file));
      } catch (error) {
        if (isMissingFile(error)) {
          throw notFound(`Photo of throw ${throwId}`);
        }
        throw error;
      }
    },
  };
}
