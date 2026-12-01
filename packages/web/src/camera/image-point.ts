import type { Point } from '@autoscore/vision';

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface DisplayRect extends Size {
  readonly left: number;
  readonly top: number;
}

export interface LoupeLayout extends Size {
  readonly left: number;
  readonly top: number;
}

// Zdjęcie jest pokazane w swoich proporcjach, więc każda oś skaluje się osobno do pikseli obrazu.
export function toImagePoint(clientX: number, clientY: number, rect: DisplayRect, size: Size): Point {
  return {
    x: toImageAxis(clientX - rect.left, rect.width, size.width),
    y: toImageAxis(clientY - rect.top, rect.height, size.height),
  };
}

// Kopia zdjęcia powiększona zoom razy. left i top liczą się od środka lupy, więc point wypada na jej środku.
export function loupeLayout(point: Point, size: Size, displayed: Size, zoom: number): LoupeLayout {
  const width = displayed.width * zoom;
  const height = displayed.height * zoom;
  return { width, height, left: -(point.x / size.width) * width, top: -(point.y / size.height) * height };
}

function toImageAxis(offset: number, displayed: number, natural: number): number {
  const value = displayed > 0 ? (offset / displayed) * natural : 0;
  return Math.round(Math.min(Math.max(value, 0), natural) * 10) / 10;
}
