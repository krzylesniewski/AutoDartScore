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

// Czy tarcza znaleziona teraz leży tam, gdzie przy zapisanej kalibracji. Automat może wybrać inne 20 niż zapis,
// więc liczy się najlepszy z 20 obrotów: sama zmiana „gdzie jest 20” nie znaczy, że kamera się ruszyła.
export function calibrationShift(found: CameraCalibration, saved: CameraCalibration): CalibrationShift {
  if (found.imageWidth !== saved.imageWidth || found.imageHeight !== saved.imageHeight) {
    return { status: 'resolution' };
  }
  let pixels = largestDistance(found, saved);
  for (let segments = 1; segments < SEGMENT_COUNT; segments += 1) {
    try {
      pixels = Math.min(pixels, largestDistance(rotateCalibration(found, segments), saved));
    } catch {
      // Obrót z niepoprawnej homografii pomijamy, zostaje wynik bez obrotu.
    }
  }
  const mm = pixels * readingPrecision(saved);
  return mm <= MAX_SHIFT_MM ? { status: 'same' } : { status: 'moved', mm };
}
