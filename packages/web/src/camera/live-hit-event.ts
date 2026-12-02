import { phoneHitSource, type HitEvent } from '@autoscore/schema';
import type { Detection } from '@autoscore/vision';

// Tyle kandydatów przyjmuje HitReview.
const MAX_CANDIDATES = 10;

export interface LiveHitMeta {
  readonly eventId: string;
  readonly cameraId: string;
  readonly matchId: string;
  readonly series: number;
  readonly dart: number; // 1-3 w serii
  readonly takenAt: string;
  readonly photoId: string | null; // null, gdy zdjęcia nie dało się zakodować i nie idzie na serwer
}

// Trafienie z odczytu detektora. null dla wyjęcia i braku lotki, bo wtedy nic nie wysyłamy. Brak odczytu (także błąd
// albo przekroczony czas detektora, czyli detection null) idzie jako pudło z pewnością 0, więc serwer odkłada je do
// potwierdzenia przy każdym progu poza 0 (próg 0 to jawne wyłączenie weryfikacji). review idzie też przy pewnym
// odczycie, żeby późniejsze ręczne oznaczenie miało kandydatów i czubek.
export function liveHitEvent(detection: Detection | null, meta: LiveHitMeta): HitEvent | null {
  if (detection !== null && detection.kind !== 'dart') {
    return null;
  }
  const base = {
    eventId: meta.eventId,
    matchId: meta.matchId,
    source: phoneHitSource(meta.cameraId),
    sequence: (meta.series - 1) * 3 + meta.dart,
    detectedAt: meta.takenAt,
    ...(meta.photoId === null ? {} : { photoId: meta.photoId }),
  };
  const reason = detection?.reason ?? 'low_confidence';
  if (detection === null || detection.hit === null) {
    return { ...base, segment: 0, multiplier: 0, confidence: 0, review: { reason, candidates: [] } };
  }
  const { hit, confidence, candidates, tip } = detection;
  return {
    ...base,
    segment: hit.segment,
    multiplier: hit.multiplier,
    confidence,
    review: {
      reason,
      candidates: candidates.slice(0, MAX_CANDIDATES).map(({ segment, multiplier, probability }) => ({ segment, multiplier, probability })),
      ...(tip === undefined ? {} : { tip: { x: Math.max(0, tip.x), y: Math.max(0, tip.y) } }),
    },
  };
}
