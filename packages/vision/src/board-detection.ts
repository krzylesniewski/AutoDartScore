import { CameraCalibration } from '@autoscore/schema';
import { BOARD_RADII, BOARD_SEGMENTS } from './board.js';
import type { Point } from './board.js';
import { CALIBRATION_BOARD_POINTS } from './calibration.js';
import { calibrationPointsInOrder } from './calibration-geometry.js';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';
import { resizeFrame } from './frame-resize.js';
import { invertHomography, type Homography } from './homography.js';

export const BOARD_DETECT_MAX_SIDE = 1024;
// Tymczasowy próg do sprawdzenia na zdjęciach z prawdziwej tarczy.
export const MIN_BOARD_QUALITY = 0.5;

export interface BoardDetectionOptions {
  readonly maxSide?: number;
  readonly minQuality?: number;
}

// twenty: sure, gdy jedna czerwona dwudziestka jest wyraźnie najbliżej góry obrazu. guess, gdy dwie są prawie tak samo blisko:
// geometria tarczy jest wtedy pewna, a położenie 20 to lepszy z dwóch obrotów i trzeba je potwierdzić („20 nie tutaj”).
export type TwentyCertainty = 'sure' | 'guess';

export type BoardDetection =
  | { status: 'found'; calibration: CameraCalibration; quality: number; twenty: TwentyCertainty }
  | { status: 'not_found'; reason: 'no_board' | 'partial' };

// Drut leży na granicy pól, więc kolorowe pole kończy się pół drutu przed promieniem z BOARD_RADII.
const WIRE_HALF_WIDTH = 0.5;
const UNIT = BOARD_RADII.doubleOuter;
const SEGMENT_ANGLE = 360 / BOARD_SEGMENTS.length;
const DOUBLE_MID = (BOARD_RADII.doubleInner + BOARD_RADII.doubleOuter) / 2;

const MASK_LEVEL = 0.15;
const MASK_PERCENTILE = 0.995;
const MIN_MASK_LEVEL = 20;
const MIN_RING_PIXELS = 150;
const MIN_RING_RADIUS_PX = 25;
const RING_BAND = 0.18;
const MIN_RING_SHARE = 0.85;
const RING_SECTORS = 36;
const MIN_AXIS_RATIO = 0.3;
const PARTIAL_FILL = 0.35;
// Na drucie czerwone i zielone pole mieszają się w szarobrązowy kolor bez nasycenia. Składowa przeskakuje taką przerwę.
const BRIDGE = 3;

const RAYS = 360;
const EDGE_STEP = 0.1;
const LEVEL_NEAR = 1;
const LEVEL_FAR = 4;
const MIN_EDGE_CONTRAST = 0.3;
const MIN_RING_EDGES = 0.6;
const PASSES = [
  { window: 6, bull: false },
  { window: 3, bull: true },
  { window: 2, bull: true },
] as const;
const MAX_RMS_MM = 1;

const PHASE_SAMPLES = 720;
const COLOR_RADII = [163.5, 166, 168.5, 100.5, 103, 105.5] as const;
const SINGLE_RADII = [30, 50, 70, 90, 125, 145] as const;
const MIN_COLOR_ALTERNATION = 0.5;
const MIN_SINGLE_ALTERNATION = 0.4;
const MAX_PHASE_DISAGREEMENT = 3;
// Dwie czerwone dwudziestki bliżej góry obrazu niż ten margines to dwa możliwe obroty: wynik ma wtedy twenty: 'guess'.
const AMBIGUOUS_MARGIN = 8;

interface Ring {
  readonly radius: number;
  // outer: kolor po stronie środka tarczy, inner: kolor na zewnątrz.
  readonly kind: 'outer' | 'inner';
}

const RINGS: readonly Ring[] = [
  { radius: BOARD_RADII.doubleOuter - WIRE_HALF_WIDTH, kind: 'outer' },
  { radius: BOARD_RADII.doubleInner + WIRE_HALF_WIDTH, kind: 'inner' },
  { radius: BOARD_RADII.trebleOuter - WIRE_HALF_WIDTH, kind: 'outer' },
  { radius: BOARD_RADII.trebleInner + WIRE_HALF_WIDTH, kind: 'inner' },
];
const BULL_RING: Ring = { radius: BOARD_RADII.outerBull - WIRE_HALF_WIDTH, kind: 'outer' };

// Wynik jest w pikselach klatki wejściowej. Analiza idzie na kopii zmniejszonej do maxSide.
export function detectBoard(frame: Frame, options: BoardDetectionOptions = {}): BoardDetection {
  const small = resizeFrame(frame, options.maxSide ?? BOARD_DETECT_MAX_SIDE);
  const image = analyse(small);
  const { rings, partial } = ringComponents(image);
  let outcome: Outcome = { status: 'not_found', reason: partial ? 'partial' : 'no_board' };
  for (const ring of rings) {
    const inner = rings.find((candidate) => candidate !== ring && isTrebleOf(candidate, ring));
    if (inner === undefined) {
      continue;
    }
    const result = fitBoard(image, ring, inner);
    if (result.status === 'found') {
      outcome = result;
      break;
    }
    if (result.reason !== 'no_board') {
      outcome = result;
    }
  }
  if (outcome.status === 'not_found') {
    return outcome;
  }
  if (outcome.quality < (options.minQuality ?? MIN_BOARD_QUALITY)) {
    return { status: 'not_found', reason: 'no_board' };
  }
  const sx = frame.width / small.width;
  const sy = frame.height / small.height;
  const [p1, p2, p3, p4] = outcome.points.map(({ x, y }) => ({ x: x * sx, y: y * sy }));
  const parsed = CameraCalibration.safeParse({ imageWidth: frame.width, imageHeight: frame.height, points: [p1, p2, p3, p4] });
  if (!parsed.success) {
    return { status: 'not_found', reason: 'partial' };
  }
  return { status: 'found', calibration: parsed.data, quality: outcome.quality, twenty: outcome.twenty };
}

type Outcome =
  | { status: 'found'; points: readonly Point[]; quality: number; twenty: TwentyCertainty }
  | { status: 'not_found'; reason: 'no_board' | 'partial' };

interface Image {
  readonly width: number;
  readonly height: number;
  readonly rgb: Float32Array;
  // Chroma (max − min kanałów) po rozmyciu 3×3: liniowa względem mieszania kolorów, więc połowa kontrastu wypada na krawędzi.
  readonly chroma: Float32Array;
  // chroma² / max: wysoka tylko dla nasyconych kolorów, także w ciemnym kadrze, a niska dla kremowych pól i szumu w czerni.
  readonly vivid: Float32Array;
}

function analyse(frame: Frame): Image {
  const { width, height, data } = frame;
  const count = width * height;
  const rgb = new Float32Array(count * 3);
  const chroma = new Float32Array(count);
  const vivid = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const r = data[i * FRAME_BYTES_PER_PIXEL] ?? 0;
    const g = data[i * FRAME_BYTES_PER_PIXEL + 1] ?? 0;
    const b = data[i * FRAME_BYTES_PER_PIXEL + 2] ?? 0;
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
    const max = Math.max(r, g, b);
    const c = max - Math.min(r, g, b);
    chroma[i] = c;
    vivid[i] = max > 0 ? (c * c) / max : 0;
  }
  return { width, height, rgb, chroma: boxBlur(chroma, width, height), vivid: boxBlur(vivid, width, height) };
}

function boxBlur(source: Float32Array, width: number, height: number): Float32Array {
  const horizontal = new Float32Array(source.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(x - 1, 0);
      const right = Math.min(x + 1, width - 1);
      const row = y * width;
      horizontal[row + x] = ((source[row + left] ?? 0) + (source[row + x] ?? 0) + (source[row + right] ?? 0)) / 3;
    }
  }
  const result = new Float32Array(source.length);
  for (let y = 0; y < height; y += 1) {
    const up = Math.max(y - 1, 0) * width;
    const down = Math.min(y + 1, height - 1) * width;
    for (let x = 0; x < width; x += 1) {
      result[y * width + x] = ((horizontal[up + x] ?? 0) + (horizontal[y * width + x] ?? 0) + (horizontal[down + x] ?? 0)) / 3;
    }
  }
  return result;
}

interface RingComponent {
  readonly pixels: number;
  readonly conic: Conic;
  readonly center: Point;
  // Średni promień w pikselach, tylko do porównań między pierścieniami.
  readonly size: number;
  readonly chroma: number;
}

// Kolorowe pierścienie (double, treble) jako spójne składowe maski nasyconych kolorów, od największego.
function ringComponents(image: Image): { rings: RingComponent[]; partial: boolean } {
  const { width, height, vivid } = image;
  const level = Math.max(MIN_MASK_LEVEL, MASK_LEVEL * percentile(vivid, MASK_PERCENTILE));
  const labels = new Int32Array(width * height).fill(-1);
  const stack = new Int32Array(width * height);
  const rings: RingComponent[] = [];
  let partial = false;
  let label = 0;
  for (let start = 0; start < width * height; start += 1) {
    if (labels[start] !== -1 || (vivid[start] ?? 0) < level) {
      continue;
    }
    const pixels: number[] = [];
    let top = 0;
    stack[top++] = start;
    labels[start] = label;
    while (top > 0) {
      const index = stack[--top] ?? 0;
      pixels.push(index);
      const x = index % width;
      const y = (index - x) / width;
      for (let dy = -BRIDGE; dy <= BRIDGE; dy += 1) {
        for (let dx = -BRIDGE; dx <= BRIDGE; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
            continue;
          }
          const next = ny * width + nx;
          if (labels[next] === -1 && (vivid[next] ?? 0) >= level) {
            labels[next] = label;
            stack[top++] = next;
          }
        }
      }
    }
    label += 1;
    if (pixels.length < MIN_RING_PIXELS) {
      continue;
    }
    const ring = ringFrom(pixels, image);
    if (ring !== null) {
      rings.push(ring);
    } else if (looksCut(pixels, width, height)) {
      partial = true;
    }
  }
  rings.sort((a, b) => b.size - a.size || b.pixels - a.pixels);
  return { rings, partial };
}

// Łuk ucięty krawędzią kadru: dotyka brzegu i wypełnia mało swojego prostokąta, w przeciwieństwie do plamy koloru.
function looksCut(pixels: readonly number[], width: number, height: number): boolean {
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  for (const index of pixels) {
    const x = index % width;
    const y = (index - x) / width;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const touches = minX === 0 || minY === 0 || maxX === width - 1 || maxY === height - 1;
  const fill = pixels.length / ((maxX - minX + 1) * (maxY - minY + 1));
  return touches && fill < PARTIAL_FILL && Math.max(maxX - minX, maxY - minY) >= 2 * MIN_RING_RADIUS_PX;
}

function ringFrom(pixels: readonly number[], image: Image): RingComponent | null {
  const { width } = image;
  const points = pixels.map((index) => {
    const x = index % width;
    return { x: x + 0.5, y: (index - x) / width + 0.5 };
  });
  const conic = fitConic(points);
  const ellipse = conic === null ? null : ellipseOf(conic);
  if (conic === null || ellipse === null) {
    return null;
  }
  const { center, axes } = ellipse;
  if (axes[1] < MIN_RING_RADIUS_PX || axes[0] / axes[1] < MIN_AXIS_RATIO) {
    return null;
  }
  const sectors = new Uint8Array(RING_SECTORS);
  let near = 0;
  for (const point of points) {
    const rho = ellipseRadius(ellipse, point);
    if (Math.abs(rho - 1) <= RING_BAND) {
      near += 1;
      const angle = Math.atan2(point.y - center.y, point.x - center.x);
      sectors[Math.floor(((angle / (2 * Math.PI) + 1) % 1) * RING_SECTORS) % RING_SECTORS] = 1;
    }
  }
  if (near < MIN_RING_SHARE * points.length || sectors.some((filled) => filled === 0)) {
    return null;
  }
  const chroma = median(pixels.map((index) => image.chroma[index] ?? 0));
  return { pixels: pixels.length, conic, center, size: Math.sqrt(axes[0] * axes[1]), chroma };
}

function isTrebleOf(candidate: RingComponent, ring: RingComponent): boolean {
  const ratio = candidate.size / ring.size;
  const offset = Math.hypot(candidate.center.x - ring.center.x, candidate.center.y - ring.center.y);
  return ratio > 0.45 && ratio < 0.8 && offset < 0.25 * ring.size;
}

// Model: homografia z obrazu (piksele) na tarczę w jednostkach UNIT, z dokładnością do obrotu wokół środka.
interface Model {
  readonly toBoard: Homography;
  readonly toImage: Homography;
}

function modelOf(toBoard: Homography): Model | null {
  try {
    return { toBoard, toImage: invertHomography(toBoard) };
  } catch {
    return null;
  }
}

function fitBoard(image: Image, ring: RingComponent, inner: RingComponent): Outcome {
  let model = initialModel(ring, inner);
  if (model === null) {
    return { status: 'not_found', reason: 'no_board' };
  }
  const contrast = MIN_EDGE_CONTRAST * ring.chroma;
  let rms = Infinity;
  let coverage = 0;
  for (const pass of PASSES) {
    const rings = pass.bull ? [...RINGS, BULL_RING] : RINGS;
    const edges: Edge[] = [];
    coverage = 1;
    for (const target of rings) {
      const found = ringEdges(image, model, target, pass.window, contrast);
      if (found === 'outside') {
        return { status: 'not_found', reason: 'partial' };
      }
      coverage = Math.min(coverage, found.length / RAYS);
      edges.push(...found);
    }
    if (coverage < MIN_RING_EDGES) {
      return { status: 'not_found', reason: 'no_board' };
    }
    const fitted = refineModel(model, edges);
    if (fitted === null) {
      return { status: 'not_found', reason: 'no_board' };
    }
    model = fitted.model;
    rms = fitted.rms;
  }
  if (!(rms <= MAX_RMS_MM)) {
    return { status: 'not_found', reason: 'no_board' };
  }
  if (outerRingLeavesImage(model, image)) {
    return { status: 'not_found', reason: 'partial' };
  }
  const phase = segmentPhase(image, model);
  if (phase === null) {
    return { status: 'not_found', reason: 'no_board' };
  }
  const twenty = pickTwenty(model, phase.redCenter);
  if (twenty === null) {
    return { status: 'not_found', reason: 'no_board' };
  }
  const points: Point[] = [];
  for (const point of CALIBRATION_BOARD_POINTS) {
    const angle = Math.atan2(point.x, point.y) * (180 / Math.PI) + twenty.angle;
    const mapped = project(model.toImage, polar(BOARD_RADII.doubleOuter / UNIT, angle));
    if (mapped === null) {
      return { status: 'not_found', reason: 'no_board' };
    }
    points.push(mapped);
  }
  const [p1, p2, p3, p4] = points;
  if (p1 === undefined || p2 === undefined || p3 === undefined || p4 === undefined || !calibrationPointsInOrder([p1, p2, p3, p4])) {
    return { status: 'not_found', reason: 'no_board' };
  }
  const quality = Math.min(clamp01(1 - rms / (2 * MAX_RMS_MM)), clamp01(phase.alternation), clamp01(coverage));
  return { status: 'found', points, quality, twenty: twenty.sure ? 'sure' : 'guess' };
}

// Środek tarczy na obrazie to nie środek elipsy. Dwa współśrodkowe okręgi wyznaczają go jako wierzchołek
// zdegenerowanej stożkowej z ich pęku, a biegunowa środka względem pierścienia to obraz prostej w nieskończoności.
function initialModel(ring: RingComponent, inner: RingComponent): Model | null {
  const outer = ring.conic;
  const center = pencilCenter(outer, inner.conic) ?? ring.center;
  // Prostą w nieskończoności przenosi P = [I; l], a elipsę na okrąg dalej sprowadza przekształcenie afiniczne.
  const line = multiplyVector(outer, [center.x, center.y, 1]);
  const scale = Math.hypot(line[0], line[1], line[2]);
  if (!(scale > 0)) {
    return null;
  }
  const l: Vec3 = [line[0] / scale, line[1] / scale, line[2] / scale];
  if (Math.abs(l[0] * center.x + l[1] * center.y + l[2]) < 1e-12) {
    return null;
  }
  const lifted: Homography = [1, 0, 0, 0, 1, 0, l[0], l[1], l[2]];
  let lifting: Homography;
  try {
    lifting = invertHomography(lifted);
  } catch {
    return null;
  }
  const conic = transformConicBy(outer, lifting);
  const ellipse = ellipseOf(conic);
  if (ellipse === null) {
    return null;
  }
  const root = sqrtSymmetric(ellipse.form);
  if (root === null) {
    return null;
  }
  const radius = DOUBLE_MID / UNIT;
  const { x: mx, y: my } = ellipse.center;
  // Obraz ma y w dół, tarcza y w górę: odbicie osi y zachowuje kierunek zgodny z ruchem wskazówek zegara.
  const a = radius * root[0];
  const b = radius * root[1];
  const c = -radius * root[1];
  const d = -radius * root[2];
  const affine: Homography = [a, b, -(a * mx + b * my), c, d, -(c * mx + d * my), 0, 0, 1];
  return modelOf(normalizeH(multiply(affine, lifted)));
}

interface Edge {
  readonly point: Point;
  readonly radius: number;
}

function ringEdges(image: Image, model: Model, ring: Ring, window: number, contrast: number): Edge[] | 'outside' {
  const edges: Edge[] = [];
  const reach = window + LEVEL_FAR;
  const steps = Math.round((2 * reach) / EDGE_STEP);
  const profile = new Float32Array(steps + 1);
  for (let ray = 0; ray < RAYS; ray += 1) {
    const angle = (360 * ray) / RAYS;
    const start = ring.radius - reach;
    let outside = false;
    for (let i = 0; i <= steps; i += 1) {
      const value = sampleAt(image, image.chroma, model, start + i * EDGE_STEP, angle);
      if (value === null) {
        outside = true;
        break;
      }
      profile[i] = value;
    }
    if (outside) {
      if (ring.radius >= BOARD_RADII.doubleInner) {
        return 'outside';
      }
      continue;
    }
    const at = edgeIn(profile, start, ring, window, contrast);
    if (at === null) {
      continue;
    }
    const point = project(model.toImage, polar(at / UNIT, angle));
    if (point !== null) {
      edges.push({ point, radius: ring.radius });
    }
  }
  return edges;
}

// Krawędź to przejście przez połowę kontrastu najbliżej oczekiwanego promienia, z poziomami z najbliższego otoczenia.
function edgeIn(profile: Float32Array, start: number, ring: Ring, window: number, contrast: number): number | null {
  const index = (radius: number) => Math.round((radius - start) / EDGE_STEP);
  const from = index(ring.radius - window);
  const to = index(ring.radius + window);
  let hi = -Infinity;
  let lo = Infinity;
  for (let i = 0; i < profile.length; i += 1) {
    hi = Math.max(hi, profile[i] ?? 0);
    lo = Math.min(lo, profile[i] ?? 0);
  }
  if (hi - lo < contrast) {
    return null;
  }
  const first = crossing(profile, from, to, (hi + lo) / 2, ring, index(ring.radius));
  if (first === null) {
    return null;
  }
  const at = start + first * EDGE_STEP;
  const inward = ring.kind === 'outer' ? 1 : -1;
  const high = median(slice(profile, index(at - inward * LEVEL_FAR), index(at - inward * LEVEL_NEAR)));
  const low = median(slice(profile, index(at + inward * LEVEL_NEAR), index(at + inward * LEVEL_FAR)));
  if (high - low < contrast) {
    return null;
  }
  const second = crossing(profile, from, to, (high + low) / 2, ring, Math.round(first));
  return second === null ? null : start + second * EDGE_STEP;
}

// Ułamkowy indeks przejścia w kierunku pierścienia (z koloru w tło dla outer) najbliżej expected.
function crossing(profile: Float32Array, from: number, to: number, level: number, ring: Ring, expected: number): number | null {
  let best: number | null = null;
  for (let i = Math.max(from, 0); i < Math.min(to, profile.length - 1); i += 1) {
    const a = profile[i] ?? 0;
    const b = profile[i + 1] ?? 0;
    const falls = a >= level && b < level;
    const rises = a < level && b >= level;
    if ((ring.kind === 'outer' && falls) || (ring.kind === 'inner' && rises)) {
      const at = i + (a - level) / (a - b);
      if (best === null || Math.abs(at - expected) < Math.abs(best - expected)) {
        best = at;
      }
    }
  }
  return best;
}

function slice(profile: Float32Array, a: number, b: number): number[] {
  const values: number[] = [];
  for (let i = Math.max(Math.min(a, b), 0); i <= Math.min(Math.max(a, b), profile.length - 1); i += 1) {
    values.push(profile[i] ?? 0);
  }
  return values;
}

const LM_ITERATIONS = 40;
const TRIM_ROUNDS = 2;
const MIN_TRIM_MM = 0.4;

// Levenberg–Marquardt na 8 współczynnikach homografii: odległość krawędzi od jej okręgu w mm.
// Okręgi nie wyznaczają obrotu, więc dodatkowy składnik trzyma punkt odniesienia na osi y.
function refineModel(model: Model, edges: readonly Edge[]): { model: Model; rms: number } | null {
  const center = project(model.toImage, { x: 0, y: 0 });
  const top = project(model.toImage, { x: 0, y: 1 });
  if (center === null || top === null) {
    return null;
  }
  const scale = Math.hypot(top.x - center.x, top.y - center.y);
  // Współrzędne obrazu względem środka tarczy i w skali jej promienia, żeby współczynniki miały podobny rząd.
  const normalizer: Homography = [1 / scale, 0, -center.x / scale, 0, 1 / scale, -center.y / scale, 0, 0, 1];
  const denormalizer = invertHomography(normalizer);
  const start = normalizeH(multiply(model.toBoard, denormalizer));
  const reference = { x: (top.x - center.x) / scale, y: (top.y - center.y) / scale };
  let active = edges.map((edge) => ({
    x: (edge.point.x - center.x) / scale,
    y: (edge.point.y - center.y) / scale,
    radius: edge.radius / UNIT,
  }));
  let params = start.slice(0, 8);
  for (let round = 0; round <= TRIM_ROUNDS; round += 1) {
    params = levenbergMarquardt(params, active, reference);
    const residuals = active.map((edge) => UNIT * edgeResidual(params, edge));
    const spread = 1.4826 * median(residuals.map(Math.abs));
    const limit = Math.max(MIN_TRIM_MM, 3 * spread);
    if (round < TRIM_ROUNDS) {
      active = active.filter((_, i) => Math.abs(residuals[i] ?? Infinity) <= limit);
    }
    if (active.length < 20) {
      return null;
    }
  }
  const residuals = active.map((edge) => UNIT * edgeResidual(params, edge));
  const rms = Math.sqrt(residuals.reduce((sum, r) => sum + r * r, 0) / residuals.length);
  const fitted = modelOf(normalizeH(multiply(toHomography([...params, 1]), normalizer)));
  return fitted === null ? null : { model: fitted, rms };
}

interface NormalizedEdge {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

const GAUGE_WEIGHT = 10;

function edgeResidual(params: readonly number[], edge: NormalizedEdge): number {
  const mapped = mapWith(params, edge.x, edge.y);
  return mapped === null ? 1 : Math.hypot(mapped.x, mapped.y) - edge.radius;
}

function residualsOf(params: readonly number[], edges: readonly NormalizedEdge[], reference: Point): number[] {
  const residuals = edges.map((edge) => edgeResidual(params, edge));
  const anchor = mapWith(params, reference.x, reference.y);
  residuals.push(GAUGE_WEIGHT * Math.sqrt(edges.length) * (anchor === null ? 1 : anchor.x));
  return residuals;
}

// Pochodne residualsOf po a…h dla odwzorowania (X, Y) = ((ax + by + c) / w, (dx + ey + f) / w), w = gx + hy + 1.
function jacobianRows(params: readonly number[], edges: readonly NormalizedEdge[], reference: Point): number[][] {
  const rows = edges.map((edge) => {
    const mapped = mapWith(params, edge.x, edge.y);
    const w = (params[6] ?? 0) * edge.x + (params[7] ?? 0) * edge.y + 1;
    if (mapped === null) {
      return new Array<number>(8).fill(0);
    }
    const r = Math.hypot(mapped.x, mapped.y);
    if (!(r > 0)) {
      return new Array<number>(8).fill(0);
    }
    const ux = mapped.x / r / w;
    const uy = mapped.y / r / w;
    return [ux * edge.x, ux * edge.y, ux, uy * edge.x, uy * edge.y, uy, (-r * edge.x) / w, (-r * edge.y) / w];
  });
  const anchor = mapWith(params, reference.x, reference.y);
  const w = (params[6] ?? 0) * reference.x + (params[7] ?? 0) * reference.y + 1;
  const weight = GAUGE_WEIGHT * Math.sqrt(edges.length);
  rows.push(
    anchor === null
      ? new Array<number>(8).fill(0)
      : [
          (weight * reference.x) / w,
          (weight * reference.y) / w,
          weight / w,
          0,
          0,
          0,
          (-weight * anchor.x * reference.x) / w,
          (-weight * anchor.x * reference.y) / w,
        ],
  );
  return rows;
}

function levenbergMarquardt(initial: readonly number[], edges: readonly NormalizedEdge[], reference: Point): number[] {
  let params = [...initial];
  let residuals = residualsOf(params, edges, reference);
  let cost = sumSquares(residuals);
  let lambda = 1e-3;
  for (let iteration = 0; iteration < LM_ITERATIONS; iteration += 1) {
    const n = params.length;
    const jtj: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const jtr = new Array<number>(n).fill(0);
    const rows = jacobianRows(params, edges, reference);
    rows.forEach((row, i) => {
      const residual = residuals[i] ?? 0;
      for (let a = 0; a < n; a += 1) {
        const ja = row[a] ?? 0;
        if (ja === 0) {
          continue;
        }
        jtr[a] = (jtr[a] ?? 0) + ja * residual;
        const target = jtj[a] ?? [];
        for (let b = 0; b < n; b += 1) {
          target[b] = (target[b] ?? 0) + ja * (row[b] ?? 0);
        }
      }
    });
    let improved = false;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const system = jtj.map((row, a) => [...row.map((value, b) => (a === b ? value * (1 + lambda) : value)), -(jtr[a] ?? 0)]);
      const step = solveLinear(system);
      if (step === null) {
        lambda *= 10;
        continue;
      }
      const candidate = params.map((value, k) => value + (step[k] ?? 0));
      const candidateResiduals = residualsOf(candidate, edges, reference);
      const candidateCost = sumSquares(candidateResiduals);
      if (candidateCost < cost) {
        const gain = (cost - candidateCost) / Math.max(cost, 1e-30);
        params = candidate;
        residuals = candidateResiduals;
        cost = candidateCost;
        lambda = Math.max(lambda / 10, 1e-9);
        improved = true;
        if (gain < 1e-8) {
          return params;
        }
        break;
      }
      lambda *= 10;
    }
    if (!improved) {
      break;
    }
  }
  return params;
}

function outerRingLeavesImage(model: Model, image: Image): boolean {
  for (let k = 0; k < RAYS; k += 1) {
    const point = project(model.toImage, polar(1, (360 * k) / RAYS));
    if (point === null || point.x < 1 || point.y < 1 || point.x > image.width - 1 || point.y > image.height - 1) {
      return true;
    }
  }
  return false;
}

interface Phase {
  // Kąt środka czerwonego pola w układzie modelu, modulo 36°.
  readonly redCenter: number;
  readonly alternation: number;
}

// Pola double i treble zmieniają się czerwone/zielone co 18°, a single ciemne/jasne w tym samym rytmie (ciemne przy czerwonych).
// Faza pierwszej harmonicznej o okresie 36° daje położenie pól bez zgadywania cyfr.
function segmentPhase(image: Image, model: Model): Phase | null {
  const color = harmonic(image, model, COLOR_RADII, redness);
  const single = harmonic(image, model, SINGLE_RADII, darkness);
  if (color === null || single === null || color.alternation < MIN_COLOR_ALTERNATION || single.alternation < MIN_SINGLE_ALTERNATION) {
    return null;
  }
  const colorAngle = color.phase / 10;
  const singleAngle = single.phase / 10;
  if (Math.abs(wrap(colorAngle - singleAngle, 2 * SEGMENT_ANGLE)) > MAX_PHASE_DISAGREEMENT) {
    return null;
  }
  const re = color.re + single.re;
  const im = color.im + single.im;
  const redCenter = ((((-Math.atan2(im, re) * 180) / Math.PI / 10) % (2 * SEGMENT_ANGLE)) + 2 * SEGMENT_ANGLE) % (2 * SEGMENT_ANGLE);
  return { redCenter, alternation: Math.min(color.alternation, single.alternation) / 0.9 };
}

interface Harmonic {
  readonly re: number;
  readonly im: number;
  readonly phase: number;
  readonly alternation: number;
}

function harmonic(image: Image, model: Model, radii: readonly number[], measure: (rgb: Vec3) => number): Harmonic | null {
  const values: number[] = [];
  const angles: number[] = [];
  for (let k = 0; k < PHASE_SAMPLES; k += 1) {
    const angle = (360 * k) / PHASE_SAMPLES;
    let sum = 0;
    for (const radius of radii) {
      const rgb = sampleRgb(image, model, radius, angle);
      if (rgb === null) {
        return null;
      }
      sum += measure(rgb);
    }
    values.push(sum / radii.length);
    angles.push(angle);
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  let re = 0;
  let im = 0;
  let energy = 0;
  values.forEach((value, k) => {
    const centered = value - mean;
    const radians = ((angles[k] ?? 0) * Math.PI * 10) / 180;
    re += centered * Math.cos(radians);
    im -= centered * Math.sin(radians);
    energy += centered * centered;
  });
  if (!(energy > 0)) {
    return null;
  }
  // Korelacja z najlepiej dopasowaną sinusoidą: 1 dla czystej sinusoidy, około 0,9 dla fali prostokątnej, blisko 0 dla szumu.
  const norm = Math.sqrt((energy * values.length) / 2);
  const alternation = Math.hypot(re, im) / norm;
  return { re: re / norm, im: im / norm, phase: (-Math.atan2(im, re) * 180) / Math.PI, alternation };
}

function redness([r, g, b]: Vec3): number {
  return (r - g) / (r + g + b + 1);
}

function darkness([r, g, b]: Vec3): number {
  return -(0.299 * r + 0.587 * g + 0.114 * b);
}

// 20 ma czerwone double i treble jak co drugie pole, a z nich 20 jest na górze obrazu.
// Czerwona dwudziestka najbliżej góry obrazu. sure: false, gdy druga jest bliżej niż AMBIGUOUS_MARGIN, np. przy kamerze obróconej o pół pola.
// null tylko wtedy, gdy rzutowanie się nie udało.
function pickTwenty(model: Model, redCenter: number): { angle: number; sure: boolean } | null {
  const center = project(model.toImage, { x: 0, y: 0 });
  if (center === null) {
    return null;
  }
  const deviations: { angle: number; deviation: number }[] = [];
  for (let k = 0; k < BOARD_SEGMENTS.length / 2; k += 1) {
    const angle = redCenter + 2 * SEGMENT_ANGLE * k;
    const point = project(model.toImage, polar(DOUBLE_MID / UNIT, angle));
    if (point === null) {
      return null;
    }
    const deviation = (Math.abs(Math.atan2(point.x - center.x, center.y - point.y)) * 180) / Math.PI;
    deviations.push({ angle, deviation });
  }
  deviations.sort((a, b) => a.deviation - b.deviation);
  const [best, second] = deviations;
  if (best === undefined) {
    return null;
  }
  return { angle: best.angle, sure: second === undefined || second.deviation - best.deviation >= AMBIGUOUS_MARGIN };
}

function sampleAt(image: Image, channel: Float32Array, model: Model, radius: number, angle: number): number | null {
  const point = project(model.toImage, polar(radius / UNIT, angle));
  if (point === null || point.x < 0.5 || point.y < 0.5 || point.x > image.width - 0.5 || point.y > image.height - 0.5) {
    return null;
  }
  return bilinear(channel, image.width, image.height, point.x, point.y, 1, 0);
}

function sampleRgb(image: Image, model: Model, radius: number, angle: number): Vec3 | null {
  const point = project(model.toImage, polar(radius / UNIT, angle));
  if (point === null || point.x < 0.5 || point.y < 0.5 || point.x > image.width - 0.5 || point.y > image.height - 0.5) {
    return null;
  }
  return [
    bilinear(image.rgb, image.width, image.height, point.x, point.y, 3, 0),
    bilinear(image.rgb, image.width, image.height, point.x, point.y, 3, 1),
    bilinear(image.rgb, image.width, image.height, point.x, point.y, 3, 2),
  ];
}

// Środek piksela (i, j) leży w (i + 0,5; j + 0,5), jak w resizeFrame i scaleCalibration.
function bilinear(values: Float32Array, width: number, height: number, x: number, y: number, stride: number, offset: number): number {
  const u = Math.min(Math.max(x - 0.5, 0), width - 1);
  const v = Math.min(Math.max(y - 0.5, 0), height - 1);
  const x0 = Math.min(Math.floor(u), width - 2);
  const y0 = Math.min(Math.floor(v), height - 2);
  const fx = u - x0;
  const fy = v - y0;
  const at = (xx: number, yy: number) => values[(yy * width + xx) * stride + offset] ?? 0;
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + bottom * fy;
}

// Kąt w stopniach zgodnie z ruchem wskazówek zegara od +y, jak w board.ts.
function polar(radius: number, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  return { x: radius * Math.sin(radians), y: radius * Math.cos(radians) };
}

function project(h: Homography, point: Point): Point | null {
  const w = h[6] * point.x + h[7] * point.y + h[8];
  if (!(Math.abs(w) > 1e-12)) {
    return null;
  }
  return { x: (h[0] * point.x + h[1] * point.y + h[2]) / w, y: (h[3] * point.x + h[4] * point.y + h[5]) / w };
}

function mapWith(params: readonly number[], x: number, y: number): Point | null {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = params;
  const w = g * x + h * y + 1;
  if (!(Math.abs(w) > 1e-12)) {
    return null;
  }
  return { x: (a * x + b * y + c) / w, y: (d * x + e * y + f) / w };
}

// Stożkowa ax² + bxy + cy² + dx + ey + f = 0 jako macierz symetryczna 3×3 wierszami.
type Conic = Homography;
type Vec3 = readonly [number, number, number];

interface Ellipse {
  readonly center: Point;
  // Forma kwadratowa [q11, q12, q22] taka, że (p − c)ᵀ Q (p − c) = 1.
  readonly form: readonly [number, number, number];
  // Półosie w pikselach, mniejsza pierwsza.
  readonly axes: readonly [number, number];
}

// Algebraiczne dopasowanie stożkowej do pikseli pierścienia po normalizacji Hartleya.
function fitConic(points: readonly Point[]): Conic | null {
  const n = points.length;
  const cx = points.reduce((sum, p) => sum + p.x, 0) / n;
  const cy = points.reduce((sum, p) => sum + p.y, 0) / n;
  const spread = Math.sqrt(points.reduce((sum, p) => sum + (p.x - cx) ** 2 + (p.y - cy) ** 2, 0) / n);
  if (!(spread > 0)) {
    return null;
  }
  const scatter = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
  for (const p of points) {
    const x = (p.x - cx) / spread;
    const y = (p.y - cy) / spread;
    const row = [x * x, x * y, y * y, x, y, 1];
    for (let a = 0; a < 6; a += 1) {
      for (let b = a; b < 6; b += 1) {
        const target = scatter[a];
        if (target !== undefined) {
          target[b] = (target[b] ?? 0) + (row[a] ?? 0) * (row[b] ?? 0);
        }
      }
    }
  }
  for (let a = 0; a < 6; a += 1) {
    for (let b = 0; b < a; b += 1) {
      const target = scatter[a];
      if (target !== undefined) {
        target[b] = scatter[b]?.[a] ?? 0;
      }
    }
  }
  const v = smallestEigenvector(scatter);
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = v;
  const normalized: Conic = [a, b / 2, d / 2, b / 2, c, e / 2, d / 2, e / 2, f];
  // Powrót do pikseli: p_n = T p, więc stożkowa w pikselach to Tᵀ C T.
  const t: Homography = [1 / spread, 0, -cx / spread, 0, 1 / spread, -cy / spread, 0, 0, 1];
  return transformConicBy(normalized, t);
}

function ellipseOf(conic: Conic): Ellipse | null {
  let [a, b, d, , c, e, , , f] = conic;
  if (a + c < 0) {
    [a, b, d, c, e, f] = [-a, -b, -d, -c, -e, -f];
  }
  const det = a * c - b * b;
  if (!(det > 0) || !(a > 0)) {
    return null;
  }
  const x = (b * e - c * d) / det;
  const y = (b * d - a * e) / det;
  const k = -(d * x + e * y + f);
  if (!(k > 0)) {
    return null;
  }
  const q11 = a / k;
  const q12 = b / k;
  const q22 = c / k;
  const mean = (q11 + q22) / 2;
  const spread = Math.hypot((q11 - q22) / 2, q12);
  const larger = mean + spread;
  const smaller = mean - spread;
  if (!(smaller > 0)) {
    return null;
  }
  return { center: { x, y }, form: [q11, q12, q22], axes: [1 / Math.sqrt(larger), 1 / Math.sqrt(smaller)] };
}

function ellipseRadius(ellipse: Ellipse, point: Point): number {
  const dx = point.x - ellipse.center.x;
  const dy = point.y - ellipse.center.y;
  const [q11, q12, q22] = ellipse.form;
  return Math.sqrt(Math.max(q11 * dx * dx + 2 * q12 * dx * dy + q22 * dy * dy, 0));
}

function sqrtSymmetric([a, b, c]: readonly [number, number, number]): readonly [number, number, number] | null {
  // √M dla dodatnio określonej 2×2: (M + √det·I) / √(tr + 2√det).
  const det = a * c - b * b;
  if (!(det > 0) || !(a + c > 0)) {
    return null;
  }
  const s = Math.sqrt(det);
  const t = Math.sqrt(a + c + 2 * s);
  return [(a + s) / t, b / t, (c + s) / t];
}

// Pęk A, B współśrodkowych okręgów ma jedną wartość własną pojedynczą. B − λA jest wtedy parą prostych przez środek.
// Liczy w układzie względem środka elipsy i w skali jej półosi, bo w pikselach wyrazy stożkowej różnią się o wiele rzędów.
function pencilCenter(outerPixels: Conic, innerPixels: Conic): Point | null {
  const ellipse = ellipseOf(outerPixels);
  if (ellipse === null) {
    return null;
  }
  const s = ellipse.axes[1];
  const { x: cx, y: cy } = ellipse.center;
  const back: Homography = [s, 0, cx, 0, s, cy, 0, 0, 1];
  const outer = scaleToUnit(transformConicBy(outerPixels, back));
  const inner = scaleToUnit(transformConicBy(innerPixels, back));
  let inverse: Homography;
  try {
    inverse = invertHomography(outer);
  } catch {
    return null;
  }
  const local = pencilVertex(multiply(inverse, inner), outer, inner);
  return local === null ? null : { x: cx + s * local.x, y: cy + s * local.y };
}

function scaleToUnit(conic: Conic): Conic {
  const scale = Math.max(...conic.map(Math.abs));
  return toHomography(conic.map((value) => value / scale));
}

function pencilVertex(m: Homography, outer: Conic, inner: Conic): Point | null {
  const roots = eigenvalues3(m);
  if (roots.length === 0) {
    return null;
  }
  let lambda = roots[0] ?? 0;
  if (roots.length === 3) {
    let bestGap = -Infinity;
    for (const root of roots) {
      const gap = Math.min(...roots.filter((other) => other !== root).map((other) => Math.abs(other - root)));
      if (gap > bestGap) {
        bestGap = gap;
        lambda = root;
      }
    }
  }
  const degenerate = inner.map((value, i) => value - lambda * (outer[i] ?? 0));
  const rows: Vec3[] = [0, 1, 2].map((r) => [degenerate[r * 3] ?? 0, degenerate[r * 3 + 1] ?? 0, degenerate[r * 3 + 2] ?? 0]);
  let best: Vec3 | null = null;
  let bestNorm = 0;
  for (const [i, j] of [
    [0, 1],
    [0, 2],
    [1, 2],
  ] as const) {
    const candidate = cross(rows[i] ?? [0, 0, 0], rows[j] ?? [0, 0, 0]);
    const norm = Math.hypot(...candidate);
    if (norm > bestNorm) {
      bestNorm = norm;
      best = candidate;
    }
  }
  if (best === null || !(Math.abs(best[2]) > 1e-12 * bestNorm)) {
    return null;
  }
  return { x: best[0] / best[2], y: best[1] / best[2] };
}

// Pierwiastki rzeczywiste wielomianu charakterystycznego 3×3 (metoda trygonometryczna albo Cardano).
function eigenvalues3(m: Homography): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const trace = a + e + i;
  const minors = a * e - b * d + a * i - c * g + e * i - f * h;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  // λ³ − trace·λ² + minors·λ − det = 0, po podstawieniu λ = t + trace/3.
  const shift = trace / 3;
  const p = minors - (trace * trace) / 3;
  const q = (-2 * trace ** 3) / 27 + (trace * minors) / 3 - det;
  const discriminant = (q / 2) ** 2 + (p / 3) ** 3;
  if (discriminant > 0) {
    const root = Math.cbrt(-q / 2 + Math.sqrt(discriminant)) + Math.cbrt(-q / 2 - Math.sqrt(discriminant));
    return [root + shift];
  }
  const r = Math.sqrt(Math.max(-p / 3, 0));
  if (!(r > 0)) {
    return [shift];
  }
  const phi = Math.acos(Math.min(Math.max(-q / (2 * r ** 3), -1), 1));
  return [0, 1, 2].map((k) => 2 * r * Math.cos((phi - 2 * Math.PI * k) / 3) + shift);
}

// Jacobi dla macierzy symetrycznej: stała liczba przebiegów, więc wynik jest deterministyczny.
function smallestEigenvector(matrix: number[][]): number[] {
  const n = matrix.length;
  const a = matrix.map((row) => [...row]);
  const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  const get = (m: number[][], i: number, j: number) => m[i]?.[j] ?? 0;
  const put = (m: number[][], i: number, j: number, value: number) => {
    const row = m[i];
    if (row !== undefined) {
      row[j] = value;
    }
  };
  for (let sweep = 0; sweep < 60; sweep += 1) {
    let off = 0;
    for (let p = 0; p < n; p += 1) {
      for (let q = p + 1; q < n; q += 1) {
        off += get(a, p, q) ** 2;
      }
    }
    if (off < 1e-30) {
      break;
    }
    for (let p = 0; p < n; p += 1) {
      for (let q = p + 1; q < n; q += 1) {
        const apq = get(a, p, q);
        if (Math.abs(apq) < 1e-300) {
          continue;
        }
        const theta = (get(a, q, q) - get(a, p, p)) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const cos = 1 / Math.sqrt(t * t + 1);
        const sin = t * cos;
        for (let k = 0; k < n; k += 1) {
          const akp = get(a, k, p);
          const akq = get(a, k, q);
          put(a, k, p, cos * akp - sin * akq);
          put(a, k, q, sin * akp + cos * akq);
        }
        for (let k = 0; k < n; k += 1) {
          const apk = get(a, p, k);
          const aqk = get(a, q, k);
          put(a, p, k, cos * apk - sin * aqk);
          put(a, q, k, sin * apk + cos * aqk);
        }
        for (let k = 0; k < n; k += 1) {
          const vkp = get(v, k, p);
          const vkq = get(v, k, q);
          put(v, k, p, cos * vkp - sin * vkq);
          put(v, k, q, sin * vkp + cos * vkq);
        }
      }
    }
  }
  let smallest = 0;
  for (let i = 1; i < n; i += 1) {
    if (get(a, i, i) < get(a, smallest, smallest)) {
      smallest = i;
    }
  }
  return Array.from({ length: n }, (_, k) => get(v, k, smallest));
}

// Stożkowa w nowych współrzędnych q, gdy stare to p = H q: Hᵀ C H.
function transformConicBy(conic: Conic, h: Homography): Conic {
  return multiply(transpose(h), multiply(conic, h));
}

function transpose(m: Homography): Homography {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

function multiply(left: Homography, right: Homography): Homography {
  const result: number[] = [];
  for (let row = 0; row < 3; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      let sum = 0;
      for (let k = 0; k < 3; k += 1) {
        sum += (left[row * 3 + k] ?? 0) * (right[k * 3 + col] ?? 0);
      }
      result.push(sum);
    }
  }
  return toHomography(result);
}

function multiplyVector(m: Homography, v: Vec3): Vec3 {
  return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
}

function normalizeH(h: Homography): Homography {
  const scale = Math.abs(h[8]) > 1e-12 ? h[8] : Math.max(...h.map(Math.abs));
  return toHomography(h.map((value) => value / scale));
}

function toHomography(values: readonly number[]): Homography {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0] = values;
  return [a, b, c, d, e, f, g, h, i];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dotArrays(a: readonly number[], b: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    sum += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return sum;
}

function sumSquares(values: readonly number[]): number {
  return dotArrays(values, values);
}

// Eliminacja Gaussa z częściowym wyborem elementu głównego. null dla układu osobliwego.
function solveLinear(augmented: number[][]): number[] | null {
  const n = augmented.length;
  const rows = augmented.map((row) => [...row]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(rows[row]?.[col] ?? 0) > Math.abs(rows[pivot]?.[col] ?? 0)) {
        pivot = row;
      }
    }
    const pivotRow = rows[pivot];
    const current = rows[col];
    if (pivotRow === undefined || current === undefined || !(Math.abs(pivotRow[col] ?? 0) > 1e-300)) {
      return null;
    }
    rows[col] = pivotRow;
    rows[pivot] = current;
    for (let row = col + 1; row < n; row += 1) {
      const target = rows[row];
      if (target === undefined) {
        continue;
      }
      const factor = (target[col] ?? 0) / (pivotRow[col] ?? 1);
      for (let k = col; k <= n; k += 1) {
        target[k] = (target[k] ?? 0) - factor * (pivotRow[k] ?? 0);
      }
    }
  }
  const solution = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    const current = rows[row] ?? [];
    let sum = current[n] ?? 0;
    for (let k = row + 1; k < n; k += 1) {
      sum -= (current[k] ?? 0) * (solution[k] ?? 0);
    }
    solution[row] = sum / (current[row] ?? 1);
  }
  return solution.every(Number.isFinite) ? solution : null;
}

const HISTOGRAM_BINS = 1024;
const HISTOGRAM_MAX = 256;

// Histogram zamiast sortowania: wartości mieszczą się w 0–255, a dokładność 0,25 wystarcza na próg maski.
function percentile(values: Float32Array, fraction: number): number {
  const counts = new Uint32Array(HISTOGRAM_BINS);
  for (const value of values) {
    const bin = Math.min(HISTOGRAM_BINS - 1, Math.max(0, Math.floor((value / HISTOGRAM_MAX) * HISTOGRAM_BINS)));
    counts[bin] = (counts[bin] ?? 0) + 1;
  }
  const target = fraction * values.length;
  let seen = 0;
  for (let bin = 0; bin < HISTOGRAM_BINS; bin += 1) {
    seen += counts[bin] ?? 0;
    if (seen > target) {
      return ((bin + 0.5) * HISTOGRAM_MAX) / HISTOGRAM_BINS;
    }
  }
  return HISTOGRAM_MAX;
}

function median(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

function wrap(value: number, period: number): number {
  return ((((value + period / 2) % period) + period) % period) - period / 2;
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}
