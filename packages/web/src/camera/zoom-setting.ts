import { ZOOM_LEVELS, type ZoomLevel } from './camera-zoom';

export const CAMERA_ZOOM_STORAGE_KEY = 'autoscore.cameraZoom';

// Zapas na niedostępny localStorage: wybór działa do przeładowania strony.
let memoryZoom: ZoomLevel = 1;

function parseZoom(value: string | null): ZoomLevel | null {
  return ZOOM_LEVELS.find((level) => String(level) === value) ?? null;
}

// Kalibracja i zdjęcia w kolejnych krokach zakładają ten sam kadr, więc wybór jest zapisany na urządzeniu.
export function readCameraZoom(): ZoomLevel {
  try {
    return parseZoom(localStorage.getItem(CAMERA_ZOOM_STORAGE_KEY)) ?? 1;
  } catch {
    return memoryZoom;
  }
}

export function writeCameraZoom(level: ZoomLevel): void {
  memoryZoom = level;
  try {
    localStorage.setItem(CAMERA_ZOOM_STORAGE_KEY, String(level));
  } catch {
    // Wybór zostaje tylko w pamięci.
  }
}
