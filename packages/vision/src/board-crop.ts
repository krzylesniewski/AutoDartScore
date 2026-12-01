import { CameraCalibration, MAX_CAMERA_PHOTO_SIDE } from '@autoscore/schema';
import { BOARD_RADII } from './board.js';
import type { Point } from './board.js';
import { calibrationHomography } from './calibration.js';
import { applyHomography, invertHomography } from './homography.js';

// Zewnętrzna krawędź double plus 10 %, żeby zdjęcie objęło też lotki tuż poza tarczą.
export const BOARD_CROP_RADIUS_MM = Math.round(BOARD_RADII.doubleOuter * 1.1);

const SAMPLES = 72;
const ROUNDING_TOLERANCE = 1e-6;

export interface BoardCropOptions {
  readonly maxSide?: number;
}

// Prostokąt x, y, width, height jest w pikselach pełnej klatki. calibration to ta sama kalibracja w pikselach wycinka.
export interface BoardCrop {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
  readonly calibration: CameraCalibration;
}

export function boardCrop(calibration: CameraCalibration, options: BoardCropOptions = {}): BoardCrop {
  const maxSide = options.maxSide ?? MAX_CAMERA_PHOTO_SIDE;
  const toImage = invertHomography(calibrationHomography(calibration));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < SAMPLES; i += 1) {
    const angle = (2 * Math.PI * i) / SAMPLES;
    const p = applyHomography(toImage, { x: BOARD_CROP_RADIUS_MM * Math.sin(angle), y: BOARD_CROP_RADIUS_MM * Math.cos(angle) });
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  // Tolerancja na błąd zmiennoprzecinkowy, żeby 585.9999999 nie poszerzało wycinka o cały piksel.
  const x = Math.max(0, Math.floor(minX + ROUNDING_TOLERANCE));
  const y = Math.max(0, Math.floor(minY + ROUNDING_TOLERANCE));
  const right = Math.min(calibration.imageWidth, Math.ceil(maxX - ROUNDING_TOLERANCE));
  const bottom = Math.min(calibration.imageHeight, Math.ceil(maxY - ROUNDING_TOLERANCE));
  const width = right - x;
  const height = bottom - y;
  if (!(width > 0 && height > 0)) {
    throw new Error('The board crop lies outside the image');
  }

  const scale = Math.min(1, maxSide / Math.max(width, height));
  const outputWidth = Math.max(1, Math.round(width * scale));
  const outputHeight = Math.max(1, Math.round(height * scale));
  const move = (p: Point): Point => ({
    x: clamp(((p.x - x) * outputWidth) / width, outputWidth),
    y: clamp(((p.y - y) * outputHeight) / height, outputHeight),
  });
  const [p1, p2, p3, p4] = calibration.points;
  return {
    x,
    y,
    width,
    height,
    outputWidth,
    outputHeight,
    calibration: { imageWidth: outputWidth, imageHeight: outputHeight, points: [move(p1), move(p2), move(p3), move(p4)] },
  };
}

// Tylko przeciw błędom zaokrągleń. Punkty kalibracji leżą wewnątrz koła wycinka, więc i wewnątrz prostokąta.
function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max);
}
