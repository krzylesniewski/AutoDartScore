import { CameraCalibration } from '@autoscore/schema';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';

// Średnia po polu: piksel wyniku to średnia ważona pikseli wejścia, które przykrywa, także ułamkowo.
// Współrzędne ciągłe skalują się wtedy dokładnie o width / out.width, jak w scaleCalibration.
export function resizeFrame(frame: Frame, maxSide: number): Frame {
  const longer = Math.max(frame.width, frame.height);
  if (!(maxSide > 0) || longer <= maxSide) {
    return frame;
  }
  const scale = maxSide / longer;
  const width = Math.max(1, Math.round(frame.width * scale));
  const height = Math.max(1, Math.round(frame.height * scale));
  const channels = FRAME_BYTES_PER_PIXEL;
  // Najpierw wiersze (szerokość), potem kolumny (wysokość): dwa przejścia zamiast pełnego okna.
  const xs = spans(frame.width, width);
  const rows = new Float32Array(frame.height * width * channels);
  for (let y = 0; y < frame.height; y += 1) {
    const source = y * frame.width * channels;
    const target = y * width * channels;
    for (let x = 0; x < width; x += 1) {
      for (let k = xs.start[x] ?? 0; k < (xs.start[x + 1] ?? 0); k += 1) {
        const from = source + (xs.index[k] ?? 0) * channels;
        const weight = xs.weight[k] ?? 0;
        for (let c = 0; c < channels; c += 1) {
          rows[target + x * channels + c] = (rows[target + x * channels + c] ?? 0) + weight * (frame.data[from + c] ?? 0);
        }
      }
    }
  }
  const ys = spans(frame.height, height);
  const sums = new Float32Array(width * height * channels);
  const line = width * channels;
  for (let y = 0; y < height; y += 1) {
    const target = y * line;
    for (let k = ys.start[y] ?? 0; k < (ys.start[y + 1] ?? 0); k += 1) {
      const source = (ys.index[k] ?? 0) * line;
      const weight = ys.weight[k] ?? 0;
      for (let i = 0; i < line; i += 1) {
        sums[target + i] = (sums[target + i] ?? 0) + weight * (rows[source + i] ?? 0);
      }
    }
  }
  const data = new Uint8Array(sums.length);
  for (let i = 0; i < sums.length; i += 1) {
    data[i] = Math.round(sums[i] ?? 0);
  }
  return { width, height, data, timestamp: frame.timestamp };
}

// Ten sam obraz w innym rozmiarze: x i y skalują się osobno, bo zaokrąglenie rozmiaru zmienia proporcje o ułamek piksela.
export function scaleCalibration(calibration: CameraCalibration, imageWidth: number, imageHeight: number): CameraCalibration {
  const sx = imageWidth / calibration.imageWidth;
  const sy = imageHeight / calibration.imageHeight;
  // Przycięcie usuwa tylko błąd zaokrąglenia dla punktu leżącego dokładnie na krawędzi obrazu.
  const [p1, p2, p3, p4] = calibration.points.map(({ x, y }) => ({
    x: Math.min(Math.max(x * sx, 0), imageWidth),
    y: Math.min(Math.max(y * sy, 0), imageHeight),
  }));
  if (p1 === undefined || p2 === undefined || p3 === undefined || p4 === undefined) {
    throw new Error('Calibration needs four points');
  }
  return CameraCalibration.parse({ imageWidth, imageHeight, points: [p1, p2, p3, p4] });
}

interface Spans {
  // Wagi piksela wyniku i to pozycje od start[i] do start[i + 1] − 1 w index i weight.
  readonly start: Int32Array;
  readonly index: Int32Array;
  readonly weight: Float32Array;
}

// Piksel wyniku i pokrywa przedział [i·s, (i+1)·s) wejścia. Wagi każdego piksela sumują się do 1.
function spans(sourceSize: number, targetSize: number): Spans {
  const step = sourceSize / targetSize;
  const start = new Int32Array(targetSize + 1);
  const index: number[] = [];
  const weight: number[] = [];
  for (let i = 0; i < targetSize; i += 1) {
    start[i] = index.length;
    const from = i * step;
    const to = Math.min((i + 1) * step, sourceSize);
    for (let source = Math.floor(from); source < Math.ceil(to); source += 1) {
      const covered = Math.min(to, source + 1) - Math.max(from, source);
      if (covered > 0) {
        index.push(source);
        weight.push(covered / (to - from));
      }
    }
  }
  start[targetSize] = index.length;
  return { start, index: Int32Array.from(index), weight: Float32Array.from(weight) };
}
