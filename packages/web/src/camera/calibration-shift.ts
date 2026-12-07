import type { CameraCalibration } from '@autoscore/schema';
import { readingPrecision, rotateCalibration } from '@autoscore/vision';

const SEGMENT_COUNT = 20;
// Dopuszczalne przesunięcie punktów kalibracji w mm tarczy. Szum automatu to 1-2 px, czyli około 1 mm.
export const MAX_SHIFT_MM = 4;

export type CalibrationShift =
  { readonly status: 'same' } | { readonly status: 'moved'; readonly mm: number } | { readonly status: 'resolution' };

function largestDistance(a: CameraCalibration, b: CameraCalibration): number {
  let largest = 0;
  a.points.forEach((point, index) => {
    const other = b.points[index];
    if (other) {
      largest = Math.max(largest, Math.hypot(point.x - other.x, point.y - other.y));
    }
  });
  return largest;
}

// Obrót o całe pola, przy którym punkty leżą najbliżej punktów odniesienia, i największa odległość punktów przy tym obrocie.
// Ten sam rozmiar obrazu jest warunkiem wywołującego.
function closestRotation(next: CameraCalibration, reference: CameraCalibration): { calibration: CameraCalibration; pixels: number } {
  let best = { calibration: next, pixels: largestDistance(next, reference) };
  for (let segments = 1; segments < SEGMENT_COUNT; segments += 1) {
    try {
      const rotated = rotateCalibration(next, segments);
      const pixels = largestDistance(rotated, reference);
      if (pixels < best.pixels) {
        best = { calibration: rotated, pixels };
      }
    } catch {
      // Obrót z niepoprawnej homografii pomijamy.
    }
  }
  return best;
}

// Zgadnięte 20 może przeskakiwać między dwoma obrotami z próbki na próbkę. Nowy wynik dostaje wtedy obrót poprzedniego,
// żeby siatka i „20 nie tutaj” nie skakały. Bez poprzedniego wyniku albo przy innym rozmiarze obrazu zostaje bez zmian.
export function keepRotation(next: CameraCalibration, previous: CameraCalibration | null): CameraCalibration {
  if (previous === null || next.imageWidth !== previous.imageWidth || next.imageHeight !== previous.imageHeight) {
    return next;
  }
  return closestRotation(next, previous).calibration;
}

// Czy tarcza znaleziona teraz leży tam, gdzie przy zapisanej kalibracji. Automat może wybrać inne 20 niż zapis,
// więc liczy się najlepszy z 20 obrotów: sama zmiana „gdzie jest 20” nie znaczy, że kamera się ruszyła.
export function calibrationShift(found: CameraCalibration, saved: CameraCalibration): CalibrationShift {
  if (found.imageWidth !== saved.imageWidth || found.imageHeight !== saved.imageHeight) {
    return { status: 'resolution' };
  }
  const mm = closestRotation(found, saved).pixels * readingPrecision(saved);
  return mm <= MAX_SHIFT_MM ? { status: 'same' } : { status: 'moved', mm };
}
