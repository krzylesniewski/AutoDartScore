import { MISS_SEGMENT, type CameraCalibration } from '@autoscore/schema';
import type { MatchTurn, TurnDart } from './match-turns.js';

export interface PairablePhoto {
  readonly id: string;
  readonly series: number;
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
  readonly turn: number;
  readonly dart: number;
  readonly before: P;
  readonly after: P;
  readonly expected: PhotoLabel;
  readonly source: string; // jak TurnDart.source
  readonly verified: boolean; // jak TurnDart.verified
}

export interface PhotoSession<P extends PairablePhoto> {
  readonly name: string;
  readonly calibration: CameraCalibration;
  readonly firstPhoto: P;
  readonly events: readonly PhotoEvent<P>[];
}

interface Pair<P extends PairablePhoto> {
  readonly turn: number;
  readonly hits: readonly TurnDart[];
  readonly photos: ReadonlyMap<number, P>; // po numerze lotki w serii, 0 to pusta tarcza
}

// Nazwa pliku zdjęcia w sesji. Zdjęcie lotki dart z tury turn ma też to samo id zdarzenia.
export function photoFileName(turn: number, dart: number): string {
  return `t${String(turn).padStart(3, '0')}-d${dart}`;
}

// Zła etykieta psuje zestaw testowy bardziej niż jej brak, więc gra dostaje etykiety tylko w całości.
// turns to tury zakończonej gry albo null. Łączymy przy odczycie, więc cofnięcie rzutki przed końcem gry zmienia
// tylko to, co porównujemy po jej końcu. photos to zdjęcia jednej gry w kolejności nadejścia.
export function photoSessions<P extends PairablePhoto>(
  match: { readonly id: string },
  turns: readonly MatchTurn[] | null,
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

  for (const { turn, hits, photos: byDart } of turns === null ? [] : (matchPairs(turns, photos) ?? [])) {
    // Telefon pomija pustą tarczę w serii po starcie obserwacji, bo nie widział wyjęcia, a szybkie wyjęcie starych
    // lotek wygląda wtedy jak lotka 1. Taka seria liczy się do porównania, ale jej zdjęcia nie mają pewnych etykiet.
    if (!byDart.has(0)) {
      continue;
    }
    hits.forEach(({ hit, source, verified }, index) => {
      const dart = index + 1;
      const after = byDart.get(dart);
      const before = byDart.get(index);
      if (after === undefined || before === undefined || calibrationKey(before.calibration) !== calibrationKey(after.calibration)) {
        return;
      }
      const session = sessions.find((candidate) => candidate.key === calibrationKey(after.calibration));
      session?.events.push({
        id: photoFileName(turn, dart),
        turn,
        dart,
        before,
        after,
        expected: { kind: 'dart', segment: hit.segment, multiplier: hit.multiplier, turn },
        source,
        verified,
      });
    });
  }

  return sessions
    .filter((session) => session.events.length > 0)
    .map(({ name, calibration, firstPhoto, events }) => ({ name, calibration, firstPhoto, events }));
}

// Serie z lotkami po kolei odpowiadają turom gry po kolei, przez wszystkie legi. Tura z samymi pudłami nie zostawia
// lotek w tarczy, więc nie ma serii i nie bierze udziału w porównaniu. null, gdy cokolwiek się nie zgadza: liczba
// serii i tur, lotki serii inne niż 1..N, gdzie N to liczba rzutek tury, które nie są pudłem, albo dwa zdjęcia tej
// samej lotki tej samej serii, także dwie puste tarcze (na przykład telefon zaczął numerację od nowa).
function matchPairs<P extends PairablePhoto>(matchTurns: readonly MatchTurn[], photos: readonly P[]): Pair<P>[] | null {
  const bySeries = new Map<number, Map<number, P>>();
  for (const photo of photos) {
    const darts = bySeries.get(photo.series) ?? new Map<number, P>();
    if (darts.has(photo.dart)) {
      return null;
    }
    darts.set(photo.dart, photo);
    bySeries.set(photo.series, darts);
  }
  const series = [...bySeries]
    .filter(([, darts]) => [...darts.keys()].some((dart) => dart > 0))
    .sort(([a], [b]) => a - b)
    .map(([, darts]) => darts);
  const turns = matchTurns
    .map(({ turn, darts }) => ({ turn, hits: darts.filter((dart) => dart.hit.segment !== MISS_SEGMENT) }))
    .filter(({ hits }) => hits.length > 0);
  if (series.length !== turns.length) {
    return null;
  }
  const pairs: Pair<P>[] = [];
  for (const [index, { turn, hits }] of turns.entries()) {
    const darts = series[index];
    if (darts === undefined) {
      return null;
    }
    const dartPhotos = [...darts.keys()].filter((dart) => dart > 0).length;
    if (dartPhotos !== hits.length || hits.some((_, hit) => !darts.has(hit + 1))) {
      return null;
    }
    pairs.push({ turn, hits, photos: darts });
  }
  return pairs;
}

function calibrationKey({ imageWidth, imageHeight, points }: CameraCalibration): string {
  return JSON.stringify([imageWidth, imageHeight, ...points.map(({ x, y }) => [x, y])]);
}
