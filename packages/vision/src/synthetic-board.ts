import type { CameraCalibration } from '@autoscore/schema';
import { BOARD_RADII, BOARD_SEGMENTS } from './board.js';
import type { Point } from './board.js';
import { CALIBRATION_BOARD_POINTS } from './calibration.js';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';
import { applyHomography, invertHomography, type Homography } from './homography.js';

type Rgb = readonly [number, number, number];

export type SyntheticGroup = 'clean' | 'degraded' | 'no_board' | 'partial';

export interface SyntheticClutter {
  // Środek i promień w mm na płaszczyźnie ściany, czyli tarczy.
  readonly shape: 'disc' | 'square';
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly color: Rgb;
}

export interface SyntheticScene {
  readonly name: string;
  readonly group: SyntheticGroup;
  readonly width: number;
  readonly height: number;
  // 90 to tarcza na wprost, mniej to bardziej z boku.
  readonly viewingAngle: number;
  readonly side: 'left' | 'right';
  readonly roll: number;
  // Część krótszego boku obrazu, którą zajmuje średnica zewnętrznej krawędzi double przy patrzeniu na wprost.
  readonly span: number;
  // Przesunięcie środka tarczy od środka obrazu w ułamkach szerokości i wysokości.
  readonly offsetX?: number;
  readonly offsetY?: number;
  readonly distanceMm?: number;
  readonly board?: boolean;
  readonly clutter?: readonly SyntheticClutter[];
  // Odchylenie standardowe szumu w poziomach 0–255.
  readonly noise?: number;
  // Odchylenie standardowe rozmycia Gaussa w pikselach.
  readonly blur?: number;
  // Mnożnik jasności od lewej do prawej krawędzi.
  readonly gradient?: readonly [number, number];
  readonly gain?: number;
  readonly seed?: number;
}

export interface SyntheticRender {
  readonly frame: Frame;
  // CALIBRATION_BOARD_POINTS rzutowane na obraz. Bez tarczy w scenie to miejsce, gdzie by była, a w scenie częściowej punkty mogą wyjść poza obraz.
  readonly calibration: CameraCalibration;
}

const DEFAULT_DISTANCE_MM = 1200;
const SURROUND_RADIUS = 225;
const WIRE_WIDTH_MM = 1;
const SUPERSAMPLING = 3;
const SEGMENT_ANGLE = 360 / BOARD_SEGMENTS.length;

const WALL: Rgb = [150, 145, 135];
const SURROUND: Rgb = [22, 22, 24];
const SINGLE_DARK: Rgb = [30, 28, 28];
const SINGLE_LIGHT: Rgb = [228, 220, 196];
const RED: Rgb = [196, 36, 40];
const GREEN: Rgb = [28, 140, 72];
const WIRE: Rgb = [200, 200, 205];

const RING_RADII = Object.values(BOARD_RADII);

// Kamera otworkowa patrzy na środek tarczy z odległości distanceMm. Zwraca homografię tarcza (mm, y w górę) → obraz.
export function syntheticHomography(scene: SyntheticScene): Homography {
  const distance = scene.distanceMm ?? DEFAULT_DISTANCE_MM;
  const alpha = (scene.viewingAngle * Math.PI) / 180;
  const sign = scene.side === 'left' ? -1 : 1;
  const camera = [sign * distance * Math.cos(alpha), 0, distance * Math.sin(alpha)] as const;
  const forward = normalize([-camera[0], -camera[1], -camera[2]]);
  const right0 = normalize(cross(forward, [0, 1, 0]));
  const down0 = cross(forward, right0);
  const roll = (scene.roll * Math.PI) / 180;
  const right = combine(right0, Math.cos(roll), down0, Math.sin(roll));
  const down = combine(right0, -Math.sin(roll), down0, Math.cos(roll));
  const focal = (scene.span * Math.min(scene.width, scene.height) * distance) / (2 * BOARD_RADII.doubleOuter);
  const cx = scene.width * (0.5 + (scene.offsetX ?? 0));
  const cy = scene.height * (0.5 + (scene.offsetY ?? 0));
  const t = [-dot(right, camera), -dot(down, camera), -dot(forward, camera)] as const;
  // K · [r1 r2 t], gdzie r1 i r2 to kierunki osi x i y tarczy w układzie kamery.
  const r1 = [right[0], down[0], forward[0]] as const;
  const r2 = [right[1], down[1], forward[1]] as const;
  return [
    focal * r1[0] + cx * r1[2],
    focal * r2[0] + cx * r2[2],
    focal * t[0] + cx * t[2],
    focal * r1[1] + cy * r1[2],
    focal * r2[1] + cy * r2[2],
    focal * t[1] + cy * t[2],
    r1[2],
    r2[2],
    t[2],
  ];
}

export function renderBoardScene(scene: SyntheticScene): SyntheticRender {
  const toImage = syntheticHomography(scene);
  const toBoard = invertHomography(toImage);
  const { width, height } = scene;
  const withBoard = scene.board ?? true;
  const clutter = scene.clutter ?? [];
  const light = new Float32Array(width * height * 3);
  const sample: [number, number, number] = [0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const center = mapPoint(toBoard, x + 0.5, y + 0.5);
      const right = mapPoint(toBoard, x + 1.5, y + 0.5);
      const below = mapPoint(toBoard, x + 0.5, y + 1.5);
      // Wygładzanie krawędzi tylko tam, gdzie piksel może sięgać granicy pól. Reszta kadru to jedna próbka.
      const footprint =
        center === null || right === null || below === null
          ? Infinity
          : Math.max(Math.hypot(right.x - center.x, right.y - center.y), Math.hypot(below.x - center.x, below.y - center.y));
      const levels = center !== null && boundaryDistance(center, withBoard, clutter) > footprint ? 1 : SUPERSAMPLING;
      const step = 1 / levels;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < levels; sy += 1) {
        for (let sx = 0; sx < levels; sx += 1) {
          const point = levels === 1 ? center : mapPoint(toBoard, x + (sx + 0.5) * step, y + (sy + 0.5) * step);
          colorAt(point, withBoard, clutter, sample);
          r += sample[0];
          g += sample[1];
          b += sample[2];
        }
      }
      const index = (y * width + x) * 3;
      const count = levels * levels;
      light[index] = r / count;
      light[index + 1] = g / count;
      light[index + 2] = b / count;
    }
  }
  applyLight(light, scene);
  if (scene.blur !== undefined && scene.blur > 0) {
    gaussianBlur(light, width, height, scene.blur);
  }
  const random = seededRandom(scene.seed ?? 1);
  const data = new Uint8Array(width * height * FRAME_BYTES_PER_PIXEL);
  for (let i = 0; i < width * height; i += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      const noise = scene.noise !== undefined && scene.noise > 0 ? scene.noise * gaussian(random) : 0;
      data[i * FRAME_BYTES_PER_PIXEL + channel] = Math.min(255, Math.max(0, Math.round((light[i * 3 + channel] ?? 0) + noise)));
    }
    data[i * FRAME_BYTES_PER_PIXEL + 3] = 255;
  }
  const [p1, p2, p3, p4] = CALIBRATION_BOARD_POINTS.map((point) => applyHomography(toImage, point));
  if (p1 === undefined || p2 === undefined || p3 === undefined || p4 === undefined) {
    throw new Error('Calibration needs four points');
  }
  return {
    frame: { width, height, data, timestamp: 0 },
    calibration: { imageWidth: width, imageHeight: height, points: [p1, p2, p3, p4] },
  };
}

function scene(fields: SyntheticScene): SyntheticScene {
  return fields;
}

const CLEAN_ANGLES = [35, 40, 45, 50, 55] as const;
const SIDES = ['left', 'right'] as const;
const ROLLS = [-5, 0, 5] as const;

const CLUTTER: readonly SyntheticClutter[] = [
  { shape: 'square', x: -420, y: 150, size: 70, color: [40, 60, 150] },
  { shape: 'disc', x: 380, y: -200, size: 60, color: [200, 50, 45] },
  { shape: 'square', x: 330, y: 260, size: 50, color: [210, 190, 60] },
  { shape: 'disc', x: -350, y: -260, size: 80, color: [35, 120, 70] },
  { shape: 'square', x: 0, y: -330, size: 45, color: [240, 240, 235] },
];

function cleanScenes(): SyntheticScene[] {
  const scenes: SyntheticScene[] = [];
  let index = 0;
  for (const angle of CLEAN_ANGLES) {
    for (const side of SIDES) {
      for (const roll of ROLLS) {
        // Kadr nie zawsze idealnie na środku: lekkie przesunięcia i różne przybliżenia z kreatora.
        const offsetX = ((index % 5) - 2) * 0.03;
        const offsetY = ((index % 3) - 1) * 0.03;
        scenes.push(
          scene({
            name: `clean-${angle}-${side}-roll${roll}`,
            group: 'clean',
            width: 960,
            height: 540,
            viewingAngle: angle,
            side,
            roll,
            span: 0.55 + 0.05 * (index % 3),
            offsetX,
            offsetY,
            seed: index + 1,
          }),
        );
        index += 1;
      }
    }
  }
  for (const side of SIDES) {
    scenes.push(
      scene({ name: `clean-portrait-45-${side}`, group: 'clean', width: 540, height: 960, viewingAngle: 45, side, roll: 0, span: 0.65 }),
    );
  }
  return scenes;
}

type Degradation = Pick<SyntheticScene, 'noise' | 'blur' | 'gradient' | 'gain'>;

const DEGRADATIONS: readonly (readonly [string, Degradation])[] = [
  ['noise', { noise: 12 }],
  ['blur', { blur: 1.5, noise: 2 }],
  ['gradient', { gradient: [0.45, 1.25], noise: 3 }],
  ['dim', { gain: 0.35, noise: 3 }],
  ['bright', { gain: 2.2, noise: 3 }],
];

function degradedScenes(): SyntheticScene[] {
  return DEGRADATIONS.flatMap(([label, degradation], index) =>
    SIDES.map((side, sideIndex) =>
      scene({
        name: `degraded-${label}-${side}`,
        group: 'degraded',
        width: 960,
        height: 540,
        viewingAngle: 45,
        side,
        roll: 0,
        span: 0.6,
        seed: 100 + 2 * index + sideIndex,
        clutter: CLUTTER,
        ...degradation,
      }),
    ),
  );
}

const NO_BOARD_BASE = {
  group: 'no_board',
  width: 960,
  height: 540,
  viewingAngle: 45,
  side: 'left',
  roll: 0,
  span: 0.6,
  board: false,
} as const;

function noBoardScenes(): SyntheticScene[] {
  return [
    scene({ ...NO_BOARD_BASE, name: 'no-board-wall' }),
    scene({ ...NO_BOARD_BASE, name: 'no-board-noise', noise: 14, seed: 200 }),
    scene({
      ...NO_BOARD_BASE,
      name: 'no-board-clutter',
      clutter: [
        ...CLUTTER,
        { shape: 'disc', x: 0, y: 0, size: 120, color: [196, 36, 40] },
        { shape: 'square', x: 150, y: 80, size: 60, color: [28, 140, 72] },
      ],
    }),
  ];
}

function partialScenes(): SyntheticScene[] {
  const base = { group: 'partial', width: 960, height: 540, viewingAngle: 45, roll: 0, span: 0.65 } as const;
  return [
    scene({ ...base, name: 'partial-right-edge', side: 'left', offsetX: 0.42 }),
    scene({ ...base, name: 'partial-top-edge', side: 'right', offsetY: -0.42 }),
    scene({ ...base, name: 'partial-corner', side: 'left', offsetX: -0.4, offsetY: 0.35 }),
  ];
}

// Stała lista dla testów i komendy eval:calibration. Zmiana listy zmienia porównywalność wyników.
export const SYNTHETIC_SCENES: readonly SyntheticScene[] = [...cleanScenes(), ...degradedScenes(), ...noBoardScenes(), ...partialScenes()];

function mapPoint(h: Homography, x: number, y: number): Point | null {
  const w = (h[6] ?? 0) * x + (h[7] ?? 0) * y + (h[8] ?? 0);
  if (w === 0) {
    return null;
  }
  return { x: ((h[0] ?? 0) * x + (h[1] ?? 0) * y + (h[2] ?? 0)) / w, y: ((h[3] ?? 0) * x + (h[4] ?? 0) * y + (h[5] ?? 0)) / w };
}

function colorAt(point: Point | null, withBoard: boolean, clutter: readonly SyntheticClutter[], out: [number, number, number]): void {
  if (point === null) {
    set(out, WALL);
    return;
  }
  const r = Math.hypot(point.x, point.y);
  if (withBoard && r <= SURROUND_RADIUS) {
    set(out, boardColor(point, r));
    return;
  }
  for (const item of clutter) {
    const dx = point.x - item.x;
    const dy = point.y - item.y;
    const inside = item.shape === 'disc' ? Math.hypot(dx, dy) <= item.size : Math.abs(dx) <= item.size && Math.abs(dy) <= item.size;
    if (inside) {
      set(out, item.color);
      return;
    }
  }
  set(out, WALL);
}

// Dolne oszacowanie odległości w mm od najbliższej granicy kolorów: okręgu, drutu promieniowego albo kształtu na ścianie.
function boundaryDistance(point: Point, withBoard: boolean, clutter: readonly SyntheticClutter[]): number {
  const r = Math.hypot(point.x, point.y);
  let nearest = Infinity;
  if (withBoard) {
    nearest = Math.abs(r - SURROUND_RADIUS);
    for (const radius of RING_RADII) {
      nearest = Math.min(nearest, Math.abs(r - radius) - WIRE_WIDTH_MM / 2);
    }
    if (r <= BOARD_RADII.doubleOuter + WIRE_WIDTH_MM) {
      const theta = ((Math.atan2(point.x, point.y) * 180) / Math.PI + 360) % 360;
      const fromWire = Math.abs(
        ((((theta - SEGMENT_ANGLE / 2) % SEGMENT_ANGLE) + SEGMENT_ANGLE * 1.5) % SEGMENT_ANGLE) - SEGMENT_ANGLE / 2,
      );
      nearest = Math.min(nearest, r * Math.sin((fromWire * Math.PI) / 180) - WIRE_WIDTH_MM / 2);
    }
  }
  for (const item of clutter) {
    const dx = Math.abs(point.x - item.x) - item.size;
    const dy = Math.abs(point.y - item.y) - item.size;
    const distance =
      item.shape === 'disc'
        ? Math.abs(Math.hypot(point.x - item.x, point.y - item.y) - item.size)
        : dx > 0 || dy > 0
          ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0))
          : Math.min(-dx, -dy);
    nearest = Math.min(nearest, distance);
  }
  return nearest;
}

function boardColor(point: Point, r: number): Rgb {
  const half = WIRE_WIDTH_MM / 2;
  if (r > BOARD_RADII.doubleOuter + half) {
    return SURROUND;
  }
  for (const radius of RING_RADII) {
    if (Math.abs(r - radius) <= half) {
      return WIRE;
    }
  }
  if (r <= BOARD_RADII.bull) {
    return RED;
  }
  if (r <= BOARD_RADII.outerBull) {
    return GREEN;
  }
  const theta = ((Math.atan2(point.x, point.y) * 180) / Math.PI + 360) % 360;
  // Odległość do najbliższego drutu promieniowego (granice segmentów w 9° + 18°·k), w mm wzdłuż łuku.
  const fromWire = Math.abs(((((theta - SEGMENT_ANGLE / 2) % SEGMENT_ANGLE) + SEGMENT_ANGLE * 1.5) % SEGMENT_ANGLE) - SEGMENT_ANGLE / 2);
  if (r * Math.sin((fromWire * Math.PI) / 180) <= half) {
    return WIRE;
  }
  const index = Math.floor(((theta + SEGMENT_ANGLE / 2) % 360) / SEGMENT_ANGLE);
  const even = index % 2 === 0;
  const colored = (r >= BOARD_RADII.trebleInner && r <= BOARD_RADII.trebleOuter) || r >= BOARD_RADII.doubleInner;
  if (colored) {
    return even ? RED : GREEN;
  }
  return even ? SINGLE_DARK : SINGLE_LIGHT;
}

function applyLight(light: Float32Array, scene: SyntheticScene): void {
  const gain = scene.gain ?? 1;
  const [left, right] = scene.gradient ?? [1, 1];
  if (gain === 1 && left === 1 && right === 1) {
    return;
  }
  const { width, height } = scene;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const factor = gain * (left + ((right - left) * (x + 0.5)) / width);
      const index = (y * width + x) * 3;
      for (let channel = 0; channel < 3; channel += 1) {
        light[index + channel] = (light[index + channel] ?? 0) * factor;
      }
    }
  }
}

function gaussianBlur(light: Float32Array, width: number, height: number, sigma: number): void {
  const radius = Math.ceil(sigma * 3);
  const kernel: number[] = [];
  for (let i = -radius; i <= radius; i += 1) {
    kernel.push(Math.exp(-(i * i) / (2 * sigma * sigma)));
  }
  const total = kernel.reduce((sum, value) => sum + value, 0);
  const weights = kernel.map((value) => value / total);
  const copy = new Float32Array(light.length);
  pass(light, copy, width, height, weights, radius, 1, 0);
  pass(copy, light, width, height, weights, radius, 0, 1);
}

function pass(
  source: Float32Array,
  target: Float32Array,
  width: number,
  height: number,
  weights: readonly number[],
  radius: number,
  dx: number,
  dy: number,
): void {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        let sum = 0;
        for (let k = -radius; k <= radius; k += 1) {
          const sx = Math.min(Math.max(x + k * dx, 0), width - 1);
          const sy = Math.min(Math.max(y + k * dy, 0), height - 1);
          sum += (weights[k + radius] ?? 0) * (source[(sy * width + sx) * 3 + channel] ?? 0);
        }
        target[(y * width + x) * 3 + channel] = sum;
      }
    }
  }
}

function set(out: [number, number, number], color: Rgb): void {
  out[0] = color[0];
  out[1] = color[1];
  out[2] = color[2];
}

// mulberry32: ten sam ciąg dla tego samego ziarna, więc szum jest powtarzalny między uruchomieniami.
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(random: () => number): number {
  const u = Math.max(random(), Number.EPSILON);
  const v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

type Vec3 = readonly [number, number, number];

function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
}

function combine(a: Vec3, wa: number, b: Vec3, wb: number): Vec3 {
  return [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
}
