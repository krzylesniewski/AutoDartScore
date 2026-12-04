export type ZoomLevel = 1 | 1.5 | 2 | 3 | 'fit';

export const ZOOM_LEVELS: readonly ZoomLevel[] = [1, 1.5, 2, 3, 'fit'];

export interface ZoomRange {
  readonly min: number;
  readonly max: number;
}

export interface ZoomPlan {
  // Przybliżenie optyczne lub cyfrowe w kamerze. null, gdy kamera go nie obsługuje.
  readonly hardware: number | null;
  // Reszta przybliżenia jako powiększenie podglądu.
  readonly crop: number;
  // Cały kadr kamery w podglądzie, bez przycinania do ramki.
  readonly fit: boolean;
}

// DOM w TypeScript 6.0 zna zoom tylko w MediaTrackSettings.
export interface ZoomCapabilities extends MediaTrackCapabilities {
  zoom?: ZoomRange;
}

export interface ZoomConstraintSet extends MediaTrackConstraintSet {
  zoom?: number;
}

// Kamery USB w Chrome podają zoom w jednostkach urządzenia, np. 100–500 w kamerach Logitech, gdzie minimum to brak przybliżenia.
// Telefony podają krotność (1 = główny obiektyw, poniżej 1 szeroki kąt), więc tam wartość jest brana wprost.
const DEVICE_UNITS_ABOVE = 20;

function inDeviceUnits(range: ZoomRange): boolean {
  return range.max > DEVICE_UNITS_ABOVE && range.min >= 1;
}

export function planZoom(level: ZoomLevel, range: ZoomRange | null): ZoomPlan {
  if (level === 'fit') {
    return { hardware: range ? range.min : null, crop: 1, fit: true };
  }
  if (!range) {
    return { hardware: null, crop: level, fit: false };
  }
  const unit = inDeviceUnits(range) ? range.min : 1;
  const hardware = Math.min(Math.max(level * unit, range.min), range.max);
  return { hardware, crop: Math.max(level / (hardware / unit), 1), fit: false };
}

// Starsze Safari nie mają getCapabilities, a bez zakresu nie wiadomo, jakie wartości kamera przyjmie.
export function zoomRange(track: object): ZoomRange | null {
  const getCapabilities = (track as { getCapabilities?: () => ZoomCapabilities }).getCapabilities;
  const zoom = getCapabilities?.call(track).zoom;
  if (!zoom || !Number.isFinite(zoom.min) || !Number.isFinite(zoom.max) || zoom.max < zoom.min) {
    return null;
  }
  return { min: zoom.min, max: zoom.max };
}
