import type { CameraCalibration } from '@autoscore/schema';
import { BOARD_CROP_RADIUS_MM } from './board-crop.js';
import { BOARD_RADII, BOARD_SEGMENTS, scorePoint } from './board.js';
import type { Point } from './board.js';
import { CALIBRATION_BOARD_POINTS, calibrationHomography } from './calibration.js';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';
import { applyHomography } from './homography.js';

// Wsparcie testów: syntetyczne pary zdjęć „przed” i „po” z tarczą widzianą z boku. Eksportowane dla testów
// e2e, aplikacja go nie importuje.

export type PhoneSide = 'left' | 'right';

export interface SceneOptions {
  readonly side: PhoneSide;
  // Kąt między linią patrzenia a płaszczyzną tarczy, 90 to widok na wprost. Domyślnie 45.
  readonly viewingAngle?: number;
  // Domyślnie 640. Bez width obraz ma szerokość obrysu koła wycinka, jak zdjęcie z telefonu.
  readonly height?: number;
  readonly width?: number;
}

export interface Scene {
  readonly side: PhoneSide;
  readonly width: number;
  readonly height: number;
  readonly calibration: CameraCalibration;
  // Punkt w mm nad tarczą (z w stronę rzucającego) na piksele obrazu.
  project(point: Vector): Point;
  // Rozmiar w pikselach odcinka o długości 1 mm w odległości punktu od aparatu.
  pixelsPerMm(point: Vector): number;
}

export interface Vector {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface DartPlacement {
  // Czubek na tarczy w mm.
  readonly tip: Point;
  // Odchylenie lotki od prostopadłej do tarczy (x, y na 1 mm wysunięcia). Domyślnie lekko w górę.
  readonly tilt?: Point;
}

export interface PairOptions {
  // Nowa lotka, tylko na zdjęciu „po”.
  readonly dart?: DartPlacement;
  // Wcześniejsze lotki na obu zdjęciach.
  readonly earlier?: readonly DartPlacement[];
  // Wcześniejsza lotka na obu zdjęciach, na zdjęciu „po” narysowana na nowej lotce.
  readonly occluder?: DartPlacement;
  // Zmiana jasności całego zdjęcia „po”, jak przy zmianie ekspozycji.
  readonly brightness?: { readonly gain: number; readonly offset: number };
  readonly seed?: number;
}

export interface ScenePair {
  readonly before: Frame;
  readonly after: Frame;
  // Czubek nowej lotki w pikselach obrazu.
  readonly tip: Point | null;
}

type Color = readonly [number, number, number];

// Kopia w module: vite-node czyta importowaną stałą przez getter, co w pętli po pikselach spowalnia testy.
const BYTES = FRAME_BYTES_PER_PIXEL;

const CAMERA_DISTANCE_MM = 600;
const NOISE = 5;
const WIRE_HALF_WIDTH_MM = 0.6;
const SUBSAMPLES = 4;
const DEFAULT_TILT: Point = { x: 0.05, y: 0.25 };

const WALL: Color = [40, 34, 30];
const DARK: Color = [25, 25, 25];
const LIGHT: Color = [240, 215, 160];
const RED: Color = [200, 35, 35];
const GREEN: Color = [20, 130, 60];
const WIRE: Color = [200, 200, 200];

interface DartPart {
  readonly from: number;
  readonly to: number;
  readonly widthFrom: number;
  readonly widthTo: number;
  readonly color: Color;
}

// mm od czubka wzdłuż lotki. Kolejność rysowania od lotek do grotu.
const DART_PARTS: readonly DartPart[] = [
  { from: 100, to: 140, widthFrom: 6, widthTo: 30, color: [255, 60, 255] },
  { from: 72, to: 105, widthFrom: 4.5, widthTo: 4.5, color: [235, 235, 235] },
  { from: 26, to: 30, widthFrom: 2.2, widthTo: 6.5, color: [95, 100, 110] },
  { from: 30, to: 72, widthFrom: 6.5, widthTo: 6.5, color: [95, 100, 110] },
  { from: 3, to: 28, widthFrom: 2.2, widthTo: 2.2, color: [150, 150, 160] },
  { from: 0, to: 3, widthFrom: 0.8, widthTo: 2.2, color: [150, 150, 160] },
];

const boardCache = new Map<string, Uint8Array>();

// Kamera w odległości 600 mm od środka tarczy, obrócona wokół pionu. Telefon po lewej patrzy z lewej strony.
export function createScene(options: SceneOptions): Scene {
  const angle = ((options.viewingAngle ?? 45) * Math.PI) / 180;
  const sign = options.side === 'left' ? -1 : 1;
  const camera: Vector = {
    x: sign * CAMERA_DISTANCE_MM * Math.cos(angle),
    y: 0,
    z: CAMERA_DISTANCE_MM * Math.sin(angle),
  };
  const forward = normalize({ x: -camera.x, y: -camera.y, z: -camera.z });
  const right = normalize(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const raw = (p: Vector): Point => {
    const d = { x: p.x - camera.x, y: p.y - camera.y, z: p.z - camera.z };
    const depth = dot(d, forward);
    return { x: dot(d, right) / depth, y: -dot(d, up) / depth };
  };

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 360; i++) {
    const a = (i * Math.PI) / 180;
    const p = raw({ x: BOARD_CROP_RADIUS_MM * Math.sin(a), y: BOARD_CROP_RADIUS_MM * Math.cos(a), z: 0 });
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const height = options.height ?? 640;
  const focal = options.width === undefined ? height / (maxY - minY) : Math.min(options.width / (maxX - minX), height / (maxY - minY));
  const width = options.width ?? Math.ceil((maxX - minX) * focal);
  const offsetX = (width - (maxX - minX) * focal) / 2 - minX * focal;
  const offsetY = (height - (maxY - minY) * focal) / 2 - minY * focal;
  const project = (p: Vector): Point => {
    const q = raw(p);
    return { x: offsetX + q.x * focal, y: offsetY + q.y * focal };
  };
  const pixelsPerMm = (p: Vector): number => {
    const d = { x: p.x - camera.x, y: p.y - camera.y, z: p.z - camera.z };
    return focal / dot(d, forward);
  };

  const [p1, p2, p3, p4] = CALIBRATION_BOARD_POINTS.map((p) => project({ x: p.x, y: p.y, z: 0 }));
  if (p1 === undefined || p2 === undefined || p3 === undefined || p4 === undefined) {
    throw new Error('Missing calibration point');
  }
  return {
    side: options.side,
    width,
    height,
    calibration: { imageWidth: width, imageHeight: height, points: [p1, p2, p3, p4] },
    project,
    pixelsPerMm,
  };
}

export function renderPair(scene: Scene, options: PairOptions = {}): ScenePair {
  const base = renderBoard(scene);
  const before = new Uint8Array(base);
  for (const dart of [...(options.earlier ?? []), ...(options.occluder === undefined ? [] : [options.occluder])]) {
    drawDart(scene, before, dart);
  }

  const after = new Uint8Array(base);
  for (const dart of options.earlier ?? []) {
    drawDart(scene, after, dart);
  }
  if (options.dart !== undefined) {
    drawDart(scene, after, options.dart);
  }
  if (options.occluder !== undefined) {
    drawDart(scene, after, options.occluder);
  }
  if (options.brightness !== undefined) {
    const { gain, offset } = options.brightness;
    for (let i = 0; i < after.length; i++) {
      if (i % BYTES !== 3) {
        after[i] = clampByte((after[i] ?? 0) * gain + offset);
      }
    }
  }

  const seed = options.seed ?? 1;
  addNoise(before, seed * 2 + 1);
  addNoise(after, seed * 2 + 2);
  const tip = options.dart === undefined ? null : scene.project({ ...options.dart.tip, z: 0 });
  return {
    before: { width: scene.width, height: scene.height, data: before, timestamp: 0 },
    after: { width: scene.width, height: scene.height, data: after, timestamp: 1000 },
    tip,
  };
}

// Punkt na tarczy w mm z kąta (zgodnie z ruchem wskazówek zegara od góry) i promienia.
export function boardPoint(degrees: number, radius: number): Point {
  const a = (degrees * Math.PI) / 180;
  return { x: radius * Math.sin(a), y: radius * Math.cos(a) };
}

// Kąt środka segmentu w stopniach zgodnie z ruchem wskazówek zegara od góry.
export function segmentAngle(segment: number): number {
  const index = BOARD_SEGMENTS.indexOf(segment as (typeof BOARD_SEGMENTS)[number]);
  if (index < 0) {
    throw new Error(`Unknown segment ${segment}`);
  }
  return index * (360 / BOARD_SEGMENTS.length);
}

// Pusta tarcza raz na stronę i rozmiar: scorePoint dla każdego piksela przy każdym zdarzeniu spowolniłby testy.
function renderBoard(scene: Scene): Uint8Array {
  const key = `${scene.side}:${scene.width}x${scene.height}:${scene.calibration.points.map((p) => `${p.x},${p.y}`).join(';')}`;
  const cached = boardCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const toBoard = calibrationHomography(scene.calibration);
  const data = new Uint8Array(scene.width * scene.height * BYTES);
  for (let y = 0; y < scene.height; y++) {
    for (let x = 0; x < scene.width; x++) {
      const color = boardColor(applyHomography(toBoard, { x: x + 0.5, y: y + 0.5 }));
      const p = (y * scene.width + x) * BYTES;
      data[p] = color[0];
      data[p + 1] = color[1];
      data[p + 2] = color[2];
      data[p + 3] = 255;
    }
  }
  boardCache.set(key, data);
  return data;
}

function boardColor(point: Point): Color {
  const r = Math.hypot(point.x, point.y);
  const { hit, wireDistance } = scorePoint(point);
  if (r <= BOARD_RADII.doubleOuter + WIRE_HALF_WIDTH_MM && wireDistance < WIRE_HALF_WIDTH_MM) {
    return WIRE;
  }
  if (hit.multiplier === 0) {
    return WALL;
  }
  if (hit.segment === 25) {
    return hit.multiplier === 2 ? RED : GREEN;
  }
  const even = BOARD_SEGMENTS.indexOf(hit.segment as (typeof BOARD_SEGMENTS)[number]) % 2 === 0;
  if (hit.multiplier === 1) {
    return even ? DARK : LIGHT;
  }
  return even ? RED : GREEN;
}

// Lotka wystaje z tarczy w stronę rzucającego, więc na zdjęciu z boku jej lotki leżą po stronie dalszej od telefonu.
function drawDart(scene: Scene, data: Uint8Array, dart: DartPlacement): void {
  const tilt = dart.tilt ?? DEFAULT_TILT;
  const direction = normalize({ x: tilt.x, y: tilt.y, z: 1 });
  const at = (t: number): Vector => ({ x: dart.tip.x + direction.x * t, y: dart.tip.y + direction.y * t, z: direction.z * t });
  for (const part of DART_PARTS) {
    const from = at(part.from);
    const to = at(part.to);
    drawTaper(
      scene,
      data,
      scene.project(from),
      scene.project(to),
      part.widthFrom * scene.pixelsPerMm(from),
      part.widthTo * scene.pixelsPerMm(to),
      part.color,
    );
  }
}

// Odcinek o liniowo zmiennej szerokości, z wygładzeniem krawędzi przez 4×4 podpróbki na piksel.
function drawTaper(scene: Scene, data: Uint8Array, a: Point, b: Point, widthA: number, widthB: number, color: Color): void {
  const reach = Math.max(widthA, widthB) / 2 + 1;
  const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - reach));
  const x1 = Math.min(scene.width - 1, Math.ceil(Math.max(a.x, b.x) + reach));
  const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - reach));
  const y1 = Math.min(scene.height - 1, Math.ceil(Math.max(a.y, b.y) + reach));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return;
  }
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      let inside = 0;
      for (let sy = 0; sy < SUBSAMPLES; sy++) {
        for (let sx = 0; sx < SUBSAMPLES; sx++) {
          const qx = x + (sx + 0.5) / SUBSAMPLES;
          const qy = y + (sy + 0.5) / SUBSAMPLES;
          const u = ((qx - a.x) * dx + (qy - a.y) * dy) / lengthSquared;
          if (u < 0 || u > 1) {
            continue;
          }
          const half = (widthA + (widthB - widthA) * u) / 2;
          const ox = qx - a.x - u * dx;
          const oy = qy - a.y - u * dy;
          if (ox * ox + oy * oy <= half * half) {
            inside++;
          }
        }
      }
      if (inside === 0) {
        continue;
      }
      const coverage = inside / (SUBSAMPLES * SUBSAMPLES);
      const p = (y * scene.width + x) * BYTES;
      for (let c = 0; c < 3; c++) {
        data[p + c] = Math.round((data[p + c] ?? 0) * (1 - coverage) + (color[c] ?? 0) * coverage);
      }
    }
  }
}

// mulberry32: szybki generator z ziarnem, żeby każdy przebieg testów dał te same obrazy.
function addNoise(data: Uint8Array, seed: number): void {
  let state = seed >>> 0;
  for (let i = 0; i < data.length; i++) {
    if (i % BYTES === 3) {
      continue;
    }
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const random = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    data[i] = clampByte((data[i] ?? 0) + Math.round((random * 2 - 1) * NOISE));
  }
}

function clampByte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

function normalize(v: Vector): Vector {
  const length = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / length, y: v.y / length, z: v.z / length };
}

function cross(a: Vector, b: Vector): Vector {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function dot(a: Vector, b: Vector): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
