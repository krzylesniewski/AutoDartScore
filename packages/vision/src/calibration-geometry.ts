import type { CameraCalibration } from '@autoscore/schema';
import { BOARD_RADII, BOARD_SEGMENTS } from './board.js';
import type { Point } from './board.js';
import { CALIBRATION_BOARD_POINTS, calibrationHomography } from './calibration.js';
import { applyHomography, invertHomography, type Homography } from './homography.js';

type Quad = readonly [Point, Point, Point, Point];

const SEGMENT_ANGLE = 360 / BOARD_SEGMENTS.length;
const FRAME_CIRCLE_POINTS = 180;
const EIGENVALUE_TOLERANCE = 1e-12;

// Tylna kamera nie odbija tarczy, a cztery punkty elipsy w kolejności kątów tworzą czworokąt wypukły.
// Na ekranie (y w dół) idzie on zgodnie z ruchem wskazówek zegara, więc każdy iloczyn wektorowy kolejnych krawędzi jest dodatni.
export function calibrationPointsInOrder(points: Quad): boolean {
  for (let i = 0; i < 4; i += 1) {
    const a = quadPoint(points, i);
    const b = quadPoint(points, i + 1);
    const c = quadPoint(points, i + 2);
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!(cross > 0)) {
      return false;
    }
  }
  return true;
}

// Przesuwa etykietę 20 o segments pól zgodnie z ruchem wskazówek zegara. Punkty mogą wypaść poza obraz, sprawdza to wywołujący.
export function rotateCalibration(calibration: CameraCalibration, segments: number): CameraCalibration {
  const toImage = invertHomography(calibrationHomography(calibration));
  const degrees = SEGMENT_ANGLE * segments;
  const [p1, p2, p3, p4] = CALIBRATION_BOARD_POINTS.map((point) => applyHomography(toImage, rotateClockwise(point, degrees)));
  if (p1 === undefined || p2 === undefined || p3 === undefined || p4 === undefined) {
    throw new Error('Calibration needs four points');
  }
  return { imageWidth: calibration.imageWidth, imageHeight: calibration.imageHeight, points: [p1, p2, p3, p4] };
}

// Kąt w stopniach między linią patrzenia a płaszczyzną tarczy: 90 na wprost, mniej to bardziej płasko.
// Okrąg widziany pod kątem α jest elipsą o stosunku osi sin α, a osie wynikają z wartości własnych części kwadratowej jej równania.
export function viewingAngle(calibration: CameraCalibration): number {
  const [h11, h12, , h21, h22, , h31, h32] = calibrationHomography(calibration);
  const r2 = BOARD_RADII.doubleOuter ** 2;
  // Lewy górny blok 2×2 macierzy Hᵀ · diag(1, 1, −r²) · H.
  const a = h11 * h11 + h21 * h21 - r2 * h31 * h31;
  const b = h11 * h12 + h21 * h22 - r2 * h31 * h32;
  const c = h12 * h12 + h22 * h22 - r2 * h32 * h32;
  const mean = (a + c) / 2;
  const spread = Math.hypot((a - c) / 2, b);
  const first = mean + spread;
  const second = mean - spread;
  const larger = Math.max(Math.abs(first), Math.abs(second));
  const smaller = Math.min(Math.abs(first), Math.abs(second));
  if (!(larger > 0) || smaller <= EIGENVALUE_TOLERANCE * larger || Math.sign(first) !== Math.sign(second)) {
    throw new Error('The outer double ring does not map to an ellipse');
  }
  return (Math.asin(Math.sqrt(smaller / larger)) * 180) / Math.PI;
}

// Procent kadru zajęty przez obraz koła r = 170 mm, po przycięciu do granic obrazu.
export function boardFramePercent(calibration: CameraCalibration): number {
  const toImage = invertHomography(calibrationHomography(calibration));
  const outline: Point[] = [];
  for (let k = 0; k < FRAME_CIRCLE_POINTS; k += 1) {
    const radians = (2 * Math.PI * k) / FRAME_CIRCLE_POINTS;
    outline.push(
      applyHomography(toImage, { x: BOARD_RADII.doubleOuter * Math.sin(radians), y: BOARD_RADII.doubleOuter * Math.cos(radians) }),
    );
  }
  const { imageWidth: width, imageHeight: height } = calibration;
  const clipped = clipToRect(outline, width, height);
  return Math.min(100, (100 * polygonArea(clipped)) / (width * height));
}

const PRECISION_SAMPLES = 72;

// Największa wartość osobliwa jakobianu homografii obraz → tarcza, czyli kierunek, w którym piksel obejmuje najwięcej tarczy.
export function readingPrecision(calibration: CameraCalibration): number {
  const toBoard = calibrationHomography(calibration);
  const toImage = invertHomography(toBoard);
  let worst = 0;
  for (const radius of [BOARD_RADII.doubleInner, BOARD_RADII.doubleOuter]) {
    for (let k = 0; k < PRECISION_SAMPLES; k += 1) {
      const image = applyHomography(toImage, boardPolar(radius, (360 * k) / PRECISION_SAMPLES));
      worst = Math.max(worst, largestSingularValue(homographyJacobian(toBoard, image)));
    }
  }
  return worst;
}

export interface CalibrationError {
  readonly meanMm: number;
  readonly maxMm: number;
}

// Środek, końce drutów 20 na zewnętrznej krawędzi double i środki pól na treble i double.
const ERROR_BOARD_POINTS: readonly Point[] = [
  { x: 0, y: 0 },
  boardPolar(BOARD_RADII.doubleOuter, -SEGMENT_ANGLE / 2),
  boardPolar(BOARD_RADII.doubleOuter, SEGMENT_ANGLE / 2),
  ...BOARD_SEGMENTS.flatMap((_, k) => [
    boardPolar((BOARD_RADII.trebleInner + BOARD_RADII.trebleOuter) / 2, SEGMENT_ANGLE * k),
    boardPolar((BOARD_RADII.doubleInner + BOARD_RADII.doubleOuter) / 2, SEGMENT_ANGLE * k),
  ]),
];

// Punkty tarczy idą na obraz przez kalibrację wzorcową i wracają przez kandydata. Błąd to odległość w mm na tarczy.
export function calibrationErrorMm(reference: CameraCalibration, candidate: CameraCalibration): CalibrationError {
  if (reference.imageWidth !== candidate.imageWidth || reference.imageHeight !== candidate.imageHeight) {
    throw new Error(
      `Calibration sizes differ: ${reference.imageWidth}x${reference.imageHeight} and ${candidate.imageWidth}x${candidate.imageHeight}`,
    );
  }
  const toImage = invertHomography(calibrationHomography(reference));
  const toBoard = calibrationHomography(candidate);
  let sum = 0;
  let max = 0;
  for (const point of ERROR_BOARD_POINTS) {
    const back = applyHomography(toBoard, applyHomography(toImage, point));
    const distance = Math.hypot(back.x - point.x, back.y - point.y);
    sum += distance;
    max = Math.max(max, distance);
  }
  return { meanMm: sum / ERROR_BOARD_POINTS.length, maxMm: max };
}

// Kąt jak w board.ts: zgodnie z ruchem wskazówek zegara od +y.
function boardPolar(radius: number, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  return { x: radius * Math.sin(radians), y: radius * Math.cos(radians) };
}

type Matrix2 = readonly [number, number, number, number];

function homographyJacobian(h: Homography, point: Point): Matrix2 {
  const [h11, h12, h13, h21, h22, h23, h31, h32, h33] = h;
  const u = h11 * point.x + h12 * point.y + h13;
  const v = h21 * point.x + h22 * point.y + h23;
  const w = h31 * point.x + h32 * point.y + h33;
  const w2 = w * w;
  return [(h11 * w - u * h31) / w2, (h12 * w - u * h32) / w2, (h21 * w - v * h31) / w2, (h22 * w - v * h32) / w2];
}

// Pierwiastek z większej wartości własnej JᵀJ.
function largestSingularValue([a, b, c, d]: Matrix2): number {
  const p = a * a + c * c;
  const q = a * b + c * d;
  const r = b * b + d * d;
  return Math.sqrt((p + r) / 2 + Math.hypot((p - r) / 2, q));
}

function quadPoint(points: Quad, index: number): Point {
  const point = points[index % 4];
  if (point === undefined) {
    throw new Error(`Missing point ${index % 4}`);
  }
  return point;
}

// Kąt jak w board.ts: zgodnie z ruchem wskazówek zegara od +y.
function rotateClockwise(point: Point, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: point.x * cos + point.y * sin, y: point.y * cos - point.x * sin };
}

interface Edge {
  inside(point: Point): boolean;
  cross(from: Point, to: Point): Point;
}

// Sutherland–Hodgman: przycina wielokąt kolejno do każdej krawędzi prostokąta.
function clipToRect(polygon: readonly Point[], width: number, height: number): Point[] {
  const edges: Edge[] = [
    { inside: (p) => p.x >= 0, cross: (p, q) => atX(p, q, 0) },
    { inside: (p) => p.x <= width, cross: (p, q) => atX(p, q, width) },
    { inside: (p) => p.y >= 0, cross: (p, q) => atY(p, q, 0) },
    { inside: (p) => p.y <= height, cross: (p, q) => atY(p, q, height) },
  ];
  let result: Point[] = [...polygon];
  for (const edge of edges) {
    const input = result;
    result = [];
    for (let i = 0; i < input.length; i += 1) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      if (current === undefined || previous === undefined) {
        continue;
      }
      if (edge.inside(current)) {
        if (!edge.inside(previous)) {
          result.push(edge.cross(previous, current));
        }
        result.push(current);
      } else if (edge.inside(previous)) {
        result.push(edge.cross(previous, current));
      }
    }
  }
  return result;
}

function atX(p: Point, q: Point, x: number): Point {
  const t = (x - p.x) / (q.x - p.x);
  return { x, y: p.y + t * (q.y - p.y) };
}

function atY(p: Point, q: Point, y: number): Point {
  const t = (y - p.y) / (q.y - p.y);
  return { x: p.x + t * (q.x - p.x), y };
}

function polygonArea(polygon: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const p = polygon[i];
    const q = polygon[(i + 1) % polygon.length];
    if (p === undefined || q === undefined) {
      continue;
    }
    sum += p.x * q.y - q.x * p.y;
  }
  return Math.abs(sum) / 2;
}
