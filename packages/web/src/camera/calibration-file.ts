import type { CameraCalibration } from '@autoscore/schema';
import { jpegSize } from '@autoscore/vision';
import type { CapturedImage } from './capture-frame';

// Rozmiar z nagłówka SOF, bez obrotu z EXIF, tak jak czytają zdjęcia narzędzia zestawu testowego.
export async function readJpegImage(file: File): Promise<CapturedImage> {
  const { width, height } = jpegSize(new Uint8Array(await file.arrayBuffer()));
  return { url: URL.createObjectURL(file), width, height };
}

// Format calibration.json w fixtures/<sesja>/: obiekt CameraCalibration z punktami zaokrąglonymi do 0,1 px.
export function calibrationJson(calibration: CameraCalibration): string {
  const rounded: CameraCalibration = {
    imageWidth: calibration.imageWidth,
    imageHeight: calibration.imageHeight,
    points: [round(calibration.points[0]), round(calibration.points[1]), round(calibration.points[2]), round(calibration.points[3])],
  };
  return `${JSON.stringify(rounded, null, 2)}\n`;
}

export function downloadCalibration(calibration: CameraCalibration): void {
  const url = URL.createObjectURL(new Blob([calibrationJson(calibration)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'calibration.json';
  document.body.append(link);
  link.click();
  link.remove();
  // Część przeglądarek zaczyna pobieranie dopiero po powrocie do pętli zdarzeń.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function round(point: { x: number; y: number }): { x: number; y: number } {
  return { x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 };
}
