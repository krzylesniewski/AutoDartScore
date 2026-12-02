import type { CameraCalibration } from '@autoscore/schema';
import { BOARD_RADII } from './board.js';
import { calibrationHomography } from './calibration.js';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';
import type { Homography } from './homography.js';

// Tymczasowe progi do sprawdzenia na zdjęciach z prawdziwej tarczy. Tarcza jest w większości ciemna,
// więc dolny próg leży poniżej średniej z domyślnego renderu syntetycznego (około 125), a nie przy środku skali.
export const MIN_MEAN_LUMINANCE = 60;
export const MAX_CLIPPED_FRACTION = 0.05;
export const CLIPPED_LUMINANCE = 250;

export interface LightingAssessment {
  readonly status: 'ok' | 'dark' | 'overexposed';
  // Średnia luminancja 0–255 i część pikseli z luminancją od CLIPPED_LUMINANCE.
  readonly meanLuminance: number;
  readonly clippedFraction: number;
}

// Z kalibracją mierzy wnętrze zewnętrznej krawędzi double, bez niej cały kadr. Kalibracja jest w pikselach tej klatki.
export function assessLighting(frame: Frame, calibration: CameraCalibration | null): LightingAssessment {
  const toBoard = calibration === null ? null : calibrationHomography(calibration);
  const sx = calibration === null ? 1 : calibration.imageWidth / frame.width;
  const sy = calibration === null ? 1 : calibration.imageHeight / frame.height;
  let sum = 0;
  let clipped = 0;
  let count = 0;
  for (let y = 0; y < frame.height; y += 1) {
    for (let x = 0; x < frame.width; x += 1) {
      if (toBoard !== null && !insideBoard(toBoard, (x + 0.5) * sx, (y + 0.5) * sy)) {
        continue;
      }
      const index = (y * frame.width + x) * FRAME_BYTES_PER_PIXEL;
      const luminance = 0.299 * (frame.data[index] ?? 0) + 0.587 * (frame.data[index + 1] ?? 0) + 0.114 * (frame.data[index + 2] ?? 0);
      sum += luminance;
      count += 1;
      if (luminance >= CLIPPED_LUMINANCE) {
        clipped += 1;
      }
    }
  }
  const meanLuminance = count === 0 ? 0 : sum / count;
  const clippedFraction = count === 0 ? 0 : clipped / count;
  const status = clippedFraction > MAX_CLIPPED_FRACTION ? 'overexposed' : meanLuminance < MIN_MEAN_LUMINANCE ? 'dark' : 'ok';
  return { status, meanLuminance, clippedFraction };
}

function insideBoard(h: Homography, x: number, y: number): boolean {
  const w = h[6] * x + h[7] * y + h[8];
  if (w === 0) {
    return false;
  }
  const bx = (h[0] * x + h[1] * y + h[2]) / w;
  const by = (h[3] * x + h[4] * y + h[5]) / w;
  return bx * bx + by * by <= BOARD_RADII.doubleOuter * BOARD_RADII.doubleOuter;
}
