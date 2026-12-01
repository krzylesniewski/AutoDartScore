import { MISS_SEGMENT, type CameraCalibration } from '@autoscore/schema';
import type { ThrowTurns } from './throw-turns.js';

export interface PairablePhoto {
  readonly id: string;
  readonly turn: number;
  readonly dart: number;
  readonly takenAt: string;
  readonly receivedAt: string;
  readonly calibration: CameraCalibration;
}

// Etykieta w formacie ExpectedEvent z @autoscore/vision/node, bez importu narzędzi Node do serwera.
export interface PhotoLabel {
  readonly kind: 'dart';
  readonly segment: number;
  readonly multiplier: number;
  readonly turn: number;
}

export interface PhotoEvent<P extends PairablePhoto> {
  readonly id: string;
  readonly before: P;
  readonly after: P;
  readonly expected: PhotoLabel;
}

export interface PhotoSession<P extends PairablePhoto> {
  readonly name: string;
  readonly calibration: CameraCalibration;
  readonly firstPhoto: P;
  readonly events: readonly PhotoEvent<P>[];
}

// Nazwa zdjęcia w sesji i id zdarzenia, które ma je jako klatkę „po”.
export function photoName(photo: Pick<PairablePhoto, 'turn' | 'dart'>): string {
  return `t${String(photo.turn).padStart(3, '0')}-d${photo.dart}`;
}

// Zła etykieta psuje zestaw testowy bardziej niż jej brak, więc tura bez jednoznacznego dopasowania zostaje bez etykiet.
// Łączymy przy odczycie, więc kolejność nadejścia zdjęcia i wpisania rzutki nie ma znaczenia, a cofnięcie rzutki usuwa etykietę.
// photos to zdjęcia jednej gry w kolejności nadejścia.
export function photoSessions<P extends PairablePhoto>(
  match: { readonly id: string },
  turns: ThrowTurns,
  photos: readonly P[],
): PhotoSession<P>[] {
  const sessions: { name: string; key: string; calibration: CameraCalibration; firstPhoto: P; events: PhotoEvent<P>[] }[] = [];
  for (const photo of photos) {
    const key = calibrationKey(photo.calibration);
    if (!sessions.some((session) => session.key === key)) {
      const name = sessions.length === 0 ? `phone-${match.id}` : `phone-${match.id}-${sessions.length + 1}`;
      sessions.push({ name, key, calibration: photo.calibration, firstPhoto: photo, events: [] });
    }
  }

  for (const { turn, throws, closed } of turns.turns) {
    if (!closed) {
      continue;
    }
    const byDart = new Map<number, P>();
    let duplicate = false;
    for (const photo of photos) {
      if (photo.turn !== turn) {
        continue;
      }
      // Pusta tarcza może przyjść dwa razy (np. fałszywe wyjęcie lotek), liczy się ostatnia.
      if (photo.dart !== 0 && byDart.has(photo.dart)) {
        duplicate = true;
      }
      byDart.set(photo.dart, photo);
    }
    // Odbita lotka i lotka poza tarczą nie zostawiają śladu, więc telefon widzi tylko rzutki, które nie są pudłem.
    const hits = throws.filter((record) => record.segment !== MISS_SEGMENT);
    const dartPhotos = [...byDart.keys()].filter((dart) => dart !== 0);
    if (duplicate || dartPhotos.length !== hits.length || hits.some((_, index) => !byDart.has(index + 1))) {
      continue;
    }
    hits.forEach((record, index) => {
      const after = byDart.get(index + 1);
      const before = byDart.get(index);
      if (after === undefined || before === undefined || calibrationKey(before.calibration) !== calibrationKey(after.calibration)) {
        return;
      }
      const session = sessions.find((candidate) => candidate.key === calibrationKey(after.calibration));
      session?.events.push({
        id: photoName(after),
        before,
        after,
        expected: { kind: 'dart', segment: record.segment, multiplier: record.multiplier, turn },
      });
    });
  }

  return sessions
    .filter((session) => session.events.length > 0)
    .map(({ name, calibration, firstPhoto, events }) => ({ name, calibration, firstPhoto, events }));
}

function calibrationKey({ imageWidth, imageHeight, points }: CameraCalibration): string {
  return JSON.stringify([imageWidth, imageHeight, ...points.map(({ x, y }) => [x, y])]);
}
