import type { CameraCalibration, Hit } from '@autoscore/schema';
import {
  ANALYSIS_HEIGHT,
  ANALYSIS_WIDTH,
  GLOBAL_SPREAD,
  LARGE_CHANGE,
  MIN_ACTIVE_CELLS,
  MIN_EVENT_CHANGE,
  baselineDetector,
  measureChange,
} from './baseline-detector.js';
import { BOARD_CROP_RADIUS_MM } from './board-crop.js';
import { scorePoint } from './board.js';
import type { Point } from './board.js';
import { calibrationHomography } from './calibration.js';
import { changeMask, closeMask, components, pixelChange, resizeFrame } from './change-mask.js';
import type { ChangeMask, Component } from './change-mask.js';
import { DEFAULT_PENDING_CONFIDENCE } from './detector.js';
import type { Detection, DetectionCandidate, Detector, DetectorInput, DetectorReviewReason } from './detector.js';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';
import { applyHomography, invertHomography } from './homography.js';
import type { Homography } from './homography.js';

// Czubek bliżej drutu niż tyle mm (na płaskiej tarczy) idzie do weryfikacji jako near_wire.
export const NEAR_WIRE_MM = 2;

export interface TipDetectorOptions {
  // Domyślnie NEAR_WIRE_MM.
  readonly nearWireMm?: number;
  // Lotka z pewnością poniżej progu dostaje powód weryfikacji. Domyślnie DEFAULT_PENDING_CONFIDENCE.
  readonly reviewBelow?: number;
}

export const MIN_CALIBRATED_SIDE = 64;

const ANALYSIS_MAX_SIDE = 512;
const CHANGE_THRESHOLD = 30;
const MIN_COMPONENT_CELLS = 6;
// Druga składowa co najmniej tej wielkości (mm² w skali tarczy przy czubku) to część zasłoniętej lotki, a nie szum.
const LARGE_PART_MM2 = 10;
const END_SHARE = 0.3;
const AMBIGUOUS_WIDTH_RATIO = 1.6;
const SHORT_DART_MM = 40;
const REFINE_MARGIN_PX = 3;
const TIP_RADIUS_PX = 2.5;
const AMBIGUOUS_GROWTH = 2;
const SHORT_GROWTH = 1.5;
const FRAGMENT_GROWTH = 1.5;
const SAMPLES_PER_DISC = 64;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
// Wymuszona weryfikacja obniża pewność do tej części progu.
const FORCED_REVIEW_SHARE = 0.9;
const EDGE_MARGIN_PX = 1;
const TOUCH_RADIUS_PX = 5;
const REFERENCE_RADIUS_PX = 24;
const WIRE_MARGIN_MM = 1.5;
const FOREIGN_CHANGE = 50;
const FOREIGN_MIN_PIXELS = 3;
const FOREIGN_MIN_SHARE = 0.1;
const MIN_REFERENCE_PIXELS = 8;
// Najdalej tyle mm za najbliższym drutem szukamy trafienia po jego drugiej stronie.
const OTHER_SIDE_SEARCH_MM = 3;
const OTHER_SIDE_STEP_MM = 0.25;
const OTHER_SIDE_DIRECTIONS = 72;

export function createTipDetector(options: TipDetectorOptions = {}): Detector {
  const nearWireMm = options.nearWireMm ?? NEAR_WIRE_MM;
  const reviewBelow = options.reviewBelow ?? DEFAULT_PENDING_CONFIDENCE;
  if (!(nearWireMm >= 0) || !Number.isFinite(nearWireMm)) {
    throw new Error(`nearWireMm must be a finite number of at least 0, got ${nearWireMm}`);
  }
  if (!(reviewBelow > 0 && reviewBelow <= 1)) {
    throw new Error(`reviewBelow must be in (0, 1], got ${reviewBelow}`);
  }
  const settings = { nearWireMm, reviewBelow };
  return {
    name: 'tip',
    async detect(input: DetectorInput): Promise<Detection> {
      if (input.calibration === null) {
        const detection = await baselineDetector.detect(input);
        return detection.kind === 'dart' ? noRead('low_confidence') : detection;
      }
      return detectCalibrated(input.before, input.after, input.calibration, settings);
    },
  };
}

export const tipDetector: Detector = createTipDetector();

interface Settings {
  readonly nearWireMm: number;
  readonly reviewBelow: number;
}

interface TipEnd {
  // Piksele klatki, środek piksela w (x + 0.5, y + 0.5).
  readonly image: Point;
  readonly board: Point;
  readonly hit: Hit;
  readonly wireDistance: number;
}

function detectCalibrated(before: Frame, after: Frame, calibration: CameraCalibration, settings: Settings): Detection {
  assertCalibratedFrames(before, after, calibration);
  if (!isDartChange(before, after)) {
    return { kind: 'none' };
  }

  const toBoard = calibrationHomography(calibration);
  const step = Math.max(1, Math.round(Math.max(before.width, before.height) / ANALYSIS_MAX_SIDE));
  const mask = closeMask(changeMask(before, after, step, CHANGE_THRESHOLD));
  const onBoard = components(mask, MIN_COMPONENT_CELLS).filter((component) => overlapsBoard(component, mask, toBoard));
  const main = onBoard[0];
  if (main === undefined) {
    return noRead('low_confidence');
  }
  const shape = measureShape(main, mask);
  if (shape === null) {
    return noRead(main.touchesEdge ? 'occlusion' : 'low_confidence');
  }
  const primary = tipEnd(refineTip(before, after, shape.tipCell, shape.tipDirection, step), toBoard);
  if (primary === null) {
    return noRead('low_confidence');
  }
  const secondary = shape.ambiguous
    ? tipEnd(refineTip(before, after, shape.otherCell, scale(shape.tipDirection, -1), step), toBoard)
    : null;

  const pixelsPerMmAtTip = pixelsPerMm(toBoard, primary.board);
  const extra = onBoard.slice(1);
  const largeParts = extra.filter((c) => (c.cells.length * step * step) / pixelsPerMmAtTip ** 2 >= LARGE_PART_MM2);

  // Zasłonięcie: zmiana rozpada się na co najmniej dwie duże składowe (coś przecina lotkę albo
  // przesunęło się coś jeszcze), czubek leży na krawędzi kadru albo dotyka wcześniejszej lotki
  // widocznej już na zdjęciu „przed”.
  const occluded =
    largeParts.length > 0 ||
    primary.image.x < EDGE_MARGIN_PX + 0.5 ||
    primary.image.y < EDGE_MARGIN_PX + 0.5 ||
    primary.image.x > before.width - EDGE_MARGIN_PX - 0.5 ||
    primary.image.y > before.height - EDGE_MARGIN_PX - 0.5 ||
    touchesEarlierDart(before, primary.image, toBoard);

  const lengthMm = shape.lengthPx / pixelsPerMmAtTip;
  let radius = TIP_RADIUS_PX;
  if (shape.ambiguous) {
    radius *= AMBIGUOUS_GROWTH;
  }
  if (lengthMm < SHORT_DART_MM) {
    radius *= SHORT_GROWTH;
  }
  if (extra.length > largeParts.length) {
    radius *= FRAGMENT_GROWTH;
  }

  const shares = new Map<string, Share>();
  const ends = secondary === null ? [primary] : [primary, secondary];
  for (const end of ends) {
    addDiscSamples(shares, end.image, radius, toBoard, 1 / ends.length);
  }

  const required: Hit[] = [];
  const nearWire = primary.wireDistance < settings.nearWireMm;
  if (nearWire) {
    const other = otherSideHit(primary.board, primary.hit, primary.wireDistance);
    if (other !== null) {
      required.push(other);
    }
  }
  const disagree = secondary !== null && hitKey(secondary.hit) !== hitKey(primary.hit);
  if (disagree) {
    required.push(secondary.hit);
  }
  const forced = occluded || nearWire || disagree;
  const candidates = assembleCandidates(shares, primary.hit, required, forced ? settings.reviewBelow * FORCED_REVIEW_SHARE : null);
  const confidence = candidates[0]?.probability ?? 0;

  let reason: DetectorReviewReason | null = null;
  if (occluded) {
    reason = 'occlusion';
  } else if (nearWire) {
    reason = 'near_wire';
  } else if (confidence < settings.reviewBelow) {
    reason = 'low_confidence';
  }
  return {
    kind: 'dart',
    hit: primary.hit,
    confidence,
    candidates,
    ...(reason === null ? {} : { reason }),
    ...(insideFrame(primary.image, before) ? { tip: primary.image } : {}),
  };
}

function assertCalibratedFrames(before: Frame, after: Frame, calibration: CameraCalibration): void {
  if (before.width !== after.width || before.height !== after.height) {
    throw new Error(`Frame sizes differ: ${before.width}x${before.height} and ${after.width}x${after.height}`);
  }
  if (before.width !== calibration.imageWidth || before.height !== calibration.imageHeight) {
    throw new Error(
      `Frame ${before.width}x${before.height} does not match calibration ${calibration.imageWidth}x${calibration.imageHeight}`,
    );
  }
  if (before.width < MIN_CALIBRATED_SIDE || before.height < MIN_CALIBRATED_SIDE) {
    throw new Error(`Frame ${before.width}x${before.height} is smaller than ${MIN_CALIBRATED_SIDE}x${MIN_CALIBRATED_SIDE}`);
  }
}

// Te same reguły co baseline, na klatkach 320×180 jak w obserwatorze lotek. Dzięki temu zdjęcie, które
// wyzwoliło obserwator, nie zostanie tu odrzucone, a wycinek węższy niż 320 px też da się ocenić.
function isDartChange(before: Frame, after: Frame): boolean {
  const { changedFraction, activeCells, spread } = measureChange(
    resizeFrame(before, ANALYSIS_WIDTH, ANALYSIS_HEIGHT),
    resizeFrame(after, ANALYSIS_WIDTH, ANALYSIS_HEIGHT),
  );
  return (
    changedFraction >= MIN_EVENT_CHANGE && spread <= GLOBAL_SPREAD && changedFraction <= LARGE_CHANGE && activeCells >= MIN_ACTIVE_CELLS
  );
}

function noRead(reason: DetectorReviewReason): Detection {
  return { kind: 'dart', hit: null, confidence: 0, candidates: [], reason };
}

// Składowej nie przycinamy do koła tarczy, bo lotki z boku wystają poza nie.
function overlapsBoard(component: Component, mask: ChangeMask, toBoard: Homography): boolean {
  return component.cells.some((cell) => {
    const board = mapPoint(toBoard, cellCenter(cell, mask));
    return board !== null && Math.hypot(board.x, board.y) <= BOARD_CROP_RADIUS_MM;
  });
}

interface Shape {
  readonly tipCell: number;
  readonly otherCell: number;
  // Wektor jednostkowy od lotek do czubka, w pikselach obrazu.
  readonly tipDirection: Point;
  readonly ambiguous: boolean;
  readonly lengthPx: number;
}

// Grot i trzonek są cienkie, a lotka szeroka, więc czubek leży na węższym końcu osi głównej.
// Reguła nie zależy od tego, po której stronie tarczy stoi telefon. Koniec ucięty krawędzią kadru
// nie jest czubkiem: tam zwykle wystaje lotka, a czubek na krawędzi i tak daje occlusion.
function measureShape(component: Component, mask: ChangeMask): Shape | null {
  const { cells } = component;
  let mx = 0;
  let my = 0;
  for (const cell of cells) {
    const p = cellCenter(cell, mask);
    mx += p.x;
    my += p.y;
  }
  mx /= cells.length;
  my /= cells.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const cell of cells) {
    const p = cellCenter(cell, mask);
    sxx += (p.x - mx) ** 2;
    syy += (p.y - my) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const axis = { x: Math.cos(angle), y: Math.sin(angle) };
  const across = { x: -axis.y, y: axis.x };

  const along = cells.map((cell) => {
    const p = cellCenter(cell, mask);
    return { cell, t: (p.x - mx) * axis.x + (p.y - my) * axis.y, s: Math.abs((p.x - mx) * across.x + (p.y - my) * across.y) };
  });
  let tMin = Infinity;
  let tMax = -Infinity;
  for (const { t } of along) {
    tMin = Math.min(tMin, t);
    tMax = Math.max(tMax, t);
  }
  const length = tMax - tMin;
  if (!(length > 0)) {
    return null;
  }

  const binSize = mask.step;
  const bins = Math.max(3, Math.ceil(length / binSize));
  const counts = new Float64Array(bins);
  for (const { t } of along) {
    const bin = Math.min(bins - 1, Math.floor((t - tMin) / binSize));
    counts[bin] = (counts[bin] ?? 0) + 1;
  }
  const endBins = Math.max(1, Math.round(bins * END_SHARE));
  let low = 0;
  let high = 0;
  for (let i = 0; i < endBins; i++) {
    low += counts[i] ?? 0;
    high += counts[bins - 1 - i] ?? 0;
  }
  let lowAtEdge = false;
  let highAtEdge = false;
  for (const { cell, t } of along) {
    if (onMaskEdge(cell, mask)) {
      const bin = Math.floor((t - tMin) / binSize);
      lowAtEdge ||= bin < endBins;
      highAtEdge ||= bin >= bins - endBins;
    }
  }
  const cutEnd = lowAtEdge !== highAtEdge;
  const tipAtLow = cutEnd ? highAtEdge : low <= high;
  const ratio = Math.max(low, high) / Math.max(Math.min(low, high), 1);

  const extreme = (atLow: boolean): number => {
    let best = along[0];
    for (const item of along) {
      if (best === undefined) {
        best = item;
        continue;
      }
      const better = atLow ? item.t < best.t - 1e-9 : item.t > best.t + 1e-9;
      const tie = Math.abs(item.t - best.t) <= 1e-9 && item.s < best.s;
      if (better || tie) {
        best = item;
      }
    }
    return best?.cell ?? 0;
  };
  return {
    tipCell: extreme(tipAtLow),
    otherCell: extreme(!tipAtLow),
    tipDirection: tipAtLow ? scale(axis, -1) : axis,
    ambiguous: !cutEnd && ratio < AMBIGUOUS_WIDTH_RATIO,
    lengthPx: length,
  };
}

// Skrajny zmieniony piksel w pełnej rozdzielczości, w małym oknie wokół końca maski. Piksel bez
// dwóch zmienionych sąsiadów to szum. Wynik to średnia pikseli najdalej wysuniętych w stronę czubka.
function refineTip(before: Frame, after: Frame, cell: number, direction: Point, step: number): Point {
  const maskWidth = Math.floor(before.width / step);
  const cx = (cell % maskWidth) * step + step / 2;
  const cy = Math.floor(cell / maskWidth) * step + step / 2;
  const half = 2 * step + REFINE_MARGIN_PX;
  const x0 = Math.max(0, Math.floor(cx - half));
  const y0 = Math.max(0, Math.floor(cy - half));
  const x1 = Math.min(before.width - 1, Math.ceil(cx + half));
  const y1 = Math.min(before.height - 1, Math.ceil(cy + half));
  const w = x1 - x0 + 1;
  const changed = new Uint8Array(w * (y1 - y0 + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (pixelChange(before, after, x, y) > CHANGE_THRESHOLD) {
        changed[(y - y0) * w + (x - x0)] = 1;
      }
    }
  }

  const found: { readonly point: Point; readonly projection: number }[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (changed[(y - y0) * w + (x - x0)] === 1 && neighbours(changed, w, x - x0, y - y0, y1 - y0 + 1) >= 2) {
        const point = { x: x + 0.5, y: y + 0.5 };
        found.push({ point, projection: point.x * direction.x + point.y * direction.y });
      }
    }
  }
  const best = Math.max(...found.map((item) => item.projection));
  const points = found.filter((item) => item.projection >= best - 0.5).map((item) => item.point);
  if (points.length === 0) {
    return { x: cx, y: cy };
  }
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}

function neighbours(changed: Uint8Array, width: number, x: number, y: number, height: number): number {
  let count = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if ((dx !== 0 || dy !== 0) && nx >= 0 && ny >= 0 && nx < width && ny < height && changed[ny * width + nx] === 1) {
        count++;
      }
    }
  }
  return count;
}

function tipEnd(image: Point, toBoard: Homography): TipEnd | null {
  const board = mapPoint(toBoard, image);
  if (board === null) {
    return null;
  }
  const { hit, wireDistance } = scorePoint(board);
  return { image, board, hit, wireDistance };
}

// Wcześniejsza lotka to piksele zdjęcia „przed” przy czubku, które odbiegają od typowego koloru
// swojego pola tarczy w otoczeniu czubka. Piksele przy drutach pomijamy, bo drut ma inny kolor niż pole.
function touchesEarlierDart(before: Frame, tip: Point, toBoard: Homography): boolean {
  const reference = new Map<string, number[][]>();
  const near: { key: string; color: readonly number[] }[] = [];
  const x0 = Math.max(0, Math.floor(tip.x - REFERENCE_RADIUS_PX));
  const x1 = Math.min(before.width - 1, Math.ceil(tip.x + REFERENCE_RADIUS_PX));
  const y0 = Math.max(0, Math.floor(tip.y - REFERENCE_RADIUS_PX));
  const y1 = Math.min(before.height - 1, Math.ceil(tip.y + REFERENCE_RADIUS_PX));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const distance = Math.hypot(x + 0.5 - tip.x, y + 0.5 - tip.y);
      if (distance > REFERENCE_RADIUS_PX) {
        continue;
      }
      const board = mapPoint(toBoard, { x: x + 0.5, y: y + 0.5 });
      if (board === null) {
        continue;
      }
      const { hit, wireDistance } = scorePoint(board);
      if (wireDistance < WIRE_MARGIN_MM) {
        continue;
      }
      const p = (y * before.width + x) * FRAME_BYTES_PER_PIXEL;
      const color = [before.data[p] ?? 0, before.data[p + 1] ?? 0, before.data[p + 2] ?? 0];
      const key = hitKey(hit);
      const colors = reference.get(key) ?? [];
      reference.set(key, colors);
      colors.push(color);
      if (distance <= TOUCH_RADIUS_PX) {
        near.push({ key, color });
      }
    }
  }

  const medians = new Map<string, number[]>();
  for (const [key, colors] of reference) {
    if (colors.length >= MIN_REFERENCE_PIXELS) {
      medians.set(
        key,
        [0, 1, 2].map((c) => median(colors.map((color) => color[c] ?? 0))),
      );
    }
  }
  let tested = 0;
  let foreign = 0;
  for (const { key, color } of near) {
    const typical = medians.get(key);
    if (typical === undefined) {
      continue;
    }
    tested++;
    if (Math.max(...color.map((value, c) => Math.abs(value - (typical[c] ?? 0)))) > FOREIGN_CHANGE) {
      foreign++;
    }
  }
  return foreign >= FOREIGN_MIN_PIXELS && foreign >= FOREIGN_MIN_SHARE * tested;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
}

// Średnia skala obrazu przy czubku: ile pikseli przypada na 1 mm tarczy.
function pixelsPerMm(toBoard: Homography, board: Point): number {
  const toImage = invertHomography(toBoard);
  const center = applyHomography(toImage, board);
  const dx = applyHomography(toImage, { x: board.x + 1, y: board.y });
  const dy = applyHomography(toImage, { x: board.x, y: board.y + 1 });
  return Math.sqrt(Math.abs((dx.x - center.x) * (dy.y - center.y) - (dx.y - center.y) * (dy.x - center.x)));
}

interface Share {
  readonly hit: Hit;
  weight: number;
}

// Stały wzór próbek: środek dysku i spirala Vogela, bez losowania. Dysk jest w pikselach, więc
// wycinek w niskiej rozdzielczości obejmuje więcej mm i sam daje niższą pewność.
function addDiscSamples(shares: Map<string, Share>, center: Point, radius: number, toBoard: Homography, weight: number): void {
  const points: Point[] = [center];
  for (let i = 0; i < SAMPLES_PER_DISC; i++) {
    const r = radius * Math.sqrt((i + 0.5) / SAMPLES_PER_DISC);
    const angle = i * GOLDEN_ANGLE;
    points.push({ x: center.x + r * Math.cos(angle), y: center.y + r * Math.sin(angle) });
  }
  for (const point of points) {
    const board = mapPoint(toBoard, point);
    if (board === null) {
      continue;
    }
    const { hit } = scorePoint(board);
    const key = hitKey(hit);
    const share = shares.get(key) ?? { hit, weight: 0 };
    shares.set(key, share);
    share.weight += weight / points.length;
  }
}

// Kandydaci: najpierw hit, potem wymagane odczyty (druga strona drutu, drugi koniec lotki), potem
// najczęstsze z próbek. Przy wymuszonej weryfikacji pewność spada do cap, a reszta prawdopodobieństwa
// trafia do pierwszego wymaganego odczytu. Nikt nie ma wyższego prawdopodobieństwa niż hit.
function assembleCandidates(shares: Map<string, Share>, hit: Hit, required: readonly Hit[], cap: number | null): DetectionCandidate[] {
  const total = [...shares.values()].reduce((sum, share) => sum + share.weight, 0);
  const shareOf = (h: Hit): number => (total > 0 ? (shares.get(hitKey(h))?.weight ?? 0) / total : 0);
  const hitShare = shareOf(hit);
  const confidence = cap === null ? hitShare : Math.min(hitShare, cap);

  const seen = new Set([hitKey(hit)]);
  const requiredHits = required.filter((h) => {
    const key = hitKey(h);
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
  const others = [...shares.values()]
    .filter((share) => !seen.has(hitKey(share.hit)))
    .sort((a, b) => b.weight - a.weight || hitKey(a.hit).localeCompare(hitKey(b.hit)))
    .slice(0, Math.max(0, 2 - requiredHits.length))
    .map((share) => ({ hit: share.hit, probability: shareOf(share.hit) }));

  let rest: { hit: Hit; probability: number }[];
  if (requiredHits.length === 0) {
    rest = others;
  } else {
    const pool = 1 - confidence;
    const minimum = pool / (2 * requiredHits.length);
    rest = [...requiredHits.slice(0, 2).map((h) => ({ hit: h, probability: Math.max(shareOf(h), minimum) })), ...others];
    const used = rest.reduce((sum, item) => sum + item.probability, 0);
    const first = rest[0];
    if (used < pool && first !== undefined) {
      first.probability += pool - used;
    } else if (used > pool) {
      for (const item of rest) {
        item.probability *= pool / used;
      }
    }
  }
  rest = rest
    .filter((item) => item.probability > 0)
    .sort((a, b) => b.probability - a.probability)
    .map((item) => ({ hit: item.hit, probability: Math.min(item.probability, confidence) }));
  return [{ ...hit, probability: confidence }, ...rest.map((item) => ({ ...item.hit, probability: item.probability }))].slice(0, 3);
}

// Trafienie tuż za najbliższym drutem: punkty na coraz większych okręgach wokół czubka, aż któryś
// wypadnie w innym polu. Za zewnętrzną krawędzią double to miss.
function otherSideHit(board: Point, hit: Hit, wireDistance: number): Hit | null {
  const key = hitKey(hit);
  for (let r = wireDistance + OTHER_SIDE_STEP_MM; r <= wireDistance + OTHER_SIDE_SEARCH_MM; r += OTHER_SIDE_STEP_MM) {
    const found = new Map<string, Share>();
    for (let i = 0; i < OTHER_SIDE_DIRECTIONS; i++) {
      const angle = (2 * Math.PI * i) / OTHER_SIDE_DIRECTIONS;
      const other = scorePoint({ x: board.x + r * Math.cos(angle), y: board.y + r * Math.sin(angle) }).hit;
      const otherKey = hitKey(other);
      if (otherKey !== key) {
        const share = found.get(otherKey) ?? { hit: other, weight: 0 };
        found.set(otherKey, share);
        share.weight++;
      }
    }
    const best = [...found.values()].sort((a, b) => b.weight - a.weight)[0];
    if (best !== undefined) {
      return best.hit;
    }
  }
  return null;
}

function hitKey(hit: Hit): string {
  return `${hit.segment}x${hit.multiplier}`;
}

function cellCenter(cell: number, mask: ChangeMask): Point {
  const x = cell % mask.width;
  const y = (cell - x) / mask.width;
  return { x: (x + 0.5) * mask.step, y: (y + 0.5) * mask.step };
}

function mapPoint(h: Homography, point: Point): Point | null {
  try {
    const mapped = applyHomography(h, point);
    return Number.isFinite(mapped.x) && Number.isFinite(mapped.y) ? mapped : null;
  } catch {
    return null;
  }
}

function onMaskEdge(cell: number, mask: ChangeMask): boolean {
  const x = cell % mask.width;
  const y = (cell - x) / mask.width;
  return x === 0 || y === 0 || x === mask.width - 1 || y === mask.height - 1;
}

function insideFrame(point: Point, frame: Frame): boolean {
  return point.x >= 0 && point.y >= 0 && point.x < frame.width && point.y < frame.height;
}

function scale(point: Point, factor: number): Point {
  return { x: point.x * factor, y: point.y * factor };
}
