import type { CameraCalibration } from '@autoscore/schema';
import { BOARD_RADII, BOARD_SEGMENTS } from './board.js';
import type { Point } from './board.js';
import { calibrationHomography } from './calibration.js';
import { applyHomography, invertHomography } from './homography.js';

// Siatka tarczy w pikselach obrazu. rings idą w kolejności BOARD_RADII, od Bull do zewnętrznej krawędzi double.
export interface BoardOverlay {
  readonly rings: Point[][];
  readonly wires: [Point, Point][];
  readonly labels: { segment: number; at: Point }[];
}

const RING_POINTS = 120;
const LABEL_RADIUS = 185;
const SEGMENT_ANGLE = 360 / BOARD_SEGMENTS.length;

// Rzuca błąd, gdy homografia nie istnieje albo punkt tarczy trafia w nieskończoność obrazu.
export function boardOverlay(calibration: CameraCalibration): BoardOverlay {
  const toImage = invertHomography(calibrationHomography(calibration));
  const map = (radius: number, degrees: number) => applyHomography(toImage, boardPoint(radius, degrees));
  const rings = Object.values(BOARD_RADII).map((radius) => {
    const ring: Point[] = [];
    for (let k = 0; k < RING_POINTS; k += 1) {
      ring.push(map(radius, (360 * k) / RING_POINTS));
    }
    return ring;
  });
  // Homografia zachowuje proste, więc drut wyznaczają jego dwa końce.
  const wires = BOARD_SEGMENTS.map((_, k): [Point, Point] => {
    const degrees = SEGMENT_ANGLE / 2 + SEGMENT_ANGLE * k;
    return [map(BOARD_RADII.outerBull, degrees), map(BOARD_RADII.doubleOuter, degrees)];
  });
  const labels = BOARD_SEGMENTS.map((segment, k) => ({ segment, at: map(LABEL_RADIUS, SEGMENT_ANGLE * k) }));
  return { rings, wires, labels };
}

// Kąt zgodnie z ruchem wskazówek zegara od góry, jak w board.ts.
function boardPoint(radius: number, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  return { x: radius * Math.sin(radians), y: radius * Math.cos(radians) };
}
