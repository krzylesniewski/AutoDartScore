import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';

// Kopia w module: vite-node i jiti czytają importowaną stałą przez getter, co w pętli po pikselach
// spowalnia testy kilkukrotnie.
const BYTES = FRAME_BYTES_PER_PIXEL;

// Maska zmian w siatce analizy: komórka to blok step × step pikseli klatki.
export interface ChangeMask {
  readonly width: number;
  readonly height: number;
  readonly step: number;
  readonly data: Uint8Array;
}

export interface Component {
  // Indeksy komórek maski (y * width + x).
  readonly cells: readonly number[];
  readonly touchesEdge: boolean;
}

// Średnia z bloku źródłowego przy zmniejszaniu, najbliższy piksel przy powiększaniu. Tak jak canvas
// w obserwatorze lotek zmienia proporcje, gdy wycinek nie ma 16:9.
export function resizeFrame(frame: Frame, width: number, height: number): Frame {
  const data = new Uint8Array(width * height * BYTES);
  const columns = blockBounds(frame.width, width);
  const rows = blockBounds(frame.height, height);
  const sums = new Float64Array(width * BYTES);
  const source = frame.data;
  for (let y = 0; y < height; y++) {
    sums.fill(0);
    const y0 = rows[2 * y] ?? 0;
    const y1 = rows[2 * y + 1] ?? 0;
    for (let sy = y0; sy < y1; sy++) {
      const rowStart = sy * frame.width;
      for (let x = 0; x < width; x++) {
        const x1 = columns[2 * x + 1] ?? 0;
        const q = x * BYTES;
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let sx = columns[2 * x] ?? 0; sx < x1; sx++) {
          const p = (rowStart + sx) * BYTES;
          r += source[p] ?? 0;
          g += source[p + 1] ?? 0;
          b += source[p + 2] ?? 0;
          a += source[p + 3] ?? 0;
        }
        sums[q] = (sums[q] ?? 0) + r;
        sums[q + 1] = (sums[q + 1] ?? 0) + g;
        sums[q + 2] = (sums[q + 2] ?? 0) + b;
        sums[q + 3] = (sums[q + 3] ?? 0) + a;
      }
    }
    for (let x = 0; x < width; x++) {
      const count = (y1 - y0) * ((columns[2 * x + 1] ?? 0) - (columns[2 * x] ?? 0));
      const q = x * BYTES;
      const out = (y * width + x) * BYTES;
      for (let c = 0; c < BYTES; c++) {
        data[out + c] = Math.round((sums[q + c] ?? 0) / count);
      }
    }
  }
  return { width, height, data, timestamp: frame.timestamp };
}

// Pary [początek, koniec) bloku źródłowego dla każdej współrzędnej wyjściowej, co najmniej jeden piksel.
function blockBounds(source: number, target: number): Int32Array {
  const bounds = new Int32Array(2 * target);
  for (let t = 0; t < target; t++) {
    const start = Math.min(source - 1, Math.floor((t * source) / target));
    bounds[2 * t] = start;
    bounds[2 * t + 1] = Math.max(start + 1, Math.floor(((t + 1) * source) / target));
  }
  return bounds;
}

// Największa różnica na kanałach R, G, B. Luma gubi lotkę w kolorze o tej samej jasności co pole tarczy.
export function pixelChange(before: Frame, after: Frame, x: number, y: number): number {
  const p = (y * before.width + x) * BYTES;
  const r = Math.abs((before.data[p] ?? 0) - (after.data[p] ?? 0));
  const g = Math.abs((before.data[p + 1] ?? 0) - (after.data[p + 1] ?? 0));
  const b = Math.abs((before.data[p + 2] ?? 0) - (after.data[p + 2] ?? 0));
  return Math.max(r, g, b);
}

// Komórka jest zmieniona, gdy średnia zmiana jej pikseli przekracza próg.
export function changeMask(before: Frame, after: Frame, step: number, threshold: number): ChangeMask {
  const width = Math.floor(before.width / step);
  const height = Math.floor(before.height / step);
  const data = new Uint8Array(width * height);
  const area = step * step;
  for (let cy = 0; cy < height; cy++) {
    for (let cx = 0; cx < width; cx++) {
      let sum = 0;
      for (let y = cy * step; y < (cy + 1) * step; y++) {
        for (let x = cx * step; x < (cx + 1) * step; x++) {
          sum += pixelChange(before, after, x, y);
        }
      }
      if (sum / area > threshold) {
        data[cy * width + cx] = 1;
      }
    }
  }
  return { width, height, step, data };
}

// Domknięcie 3×3 łączy przerwy w lotce na drucie, a nie zjada cienkiego grotu jak otwarcie.
export function closeMask(mask: ChangeMask): ChangeMask {
  return { ...mask, data: morph(morph(mask, 1, 0), 0, 1).data };
}

// Składowe 8-spójne z co najmniej minArea komórkami.
export function components(mask: ChangeMask, minArea: number): Component[] {
  const { width, height, data } = mask;
  const seen = new Uint8Array(width * height);
  const stack = new Int32Array(width * height);
  const found: Component[] = [];
  for (let start = 0; start < data.length; start++) {
    if (data[start] !== 1 || seen[start] === 1) {
      continue;
    }
    const cells: number[] = [];
    let touchesEdge = false;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top > 0) {
      const i = stack[--top] ?? 0;
      cells.push(i);
      const x = i % width;
      const y = (i - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        touchesEdge = true;
      }
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
            continue;
          }
          const n = ny * width + nx;
          if (data[n] === 1 && seen[n] !== 1) {
            seen[n] = 1;
            stack[top++] = n;
          }
        }
      }
    }
    if (cells.length >= minArea) {
      found.push({ cells, touchesEdge });
    }
  }
  return found.sort((a, b) => b.cells.length - a.cells.length);
}

// set = 1 to dylatacja, set = 0 to erozja. Poza obrazem liczy się wartość outside.
function morph(mask: ChangeMask, set: 0 | 1, outside: 0 | 1): ChangeMask {
  const { width, height, data } = mask;
  const result = new Uint8Array(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = 1 - set;
      for (let dy = -1; dy <= 1 && value !== set; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          const v = nx < 0 || ny < 0 || nx >= width || ny >= height ? outside : (data[ny * width + nx] ?? 0);
          if (v === set) {
            value = set;
            break;
          }
        }
      }
      result[y * width + x] = value;
    }
  }
  return { ...mask, data: result };
}
