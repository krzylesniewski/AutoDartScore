import type { Point } from '@autoscore/vision';
import { loupeLayout, type Size } from '../camera/image-point';

export interface CalibrationLoupeProps {
  src: string;
  point: Point;
  size: Size;
  displayed: Size;
}

const LOUPE_SIZE = 132;
const LOUPE_ZOOM = 3;
// Lupa stoi nad palcem, żeby go nie zasłaniał. Przy górnej krawędzi zdjęcia przechodzi pod palec.
const LOUPE_GAP = 56;

// Druga kopia <img> zamiast tła CSS, bo przeglądarki różnie stosują EXIF do obrazów w tle.
export function CalibrationLoupe({ src, point, size, displayed }: CalibrationLoupeProps) {
  const x = (point.x / size.width) * displayed.width;
  const y = (point.y / size.height) * displayed.height;
  const above = y - LOUPE_GAP - LOUPE_SIZE;
  const layout = loupeLayout(point, size, displayed, LOUPE_ZOOM);
  return (
    <div
      data-testid="calibration-loupe"
      aria-hidden="true"
      style={{ left: x - LOUPE_SIZE / 2, top: above >= 0 ? above : y + LOUPE_GAP, width: LOUPE_SIZE, height: LOUPE_SIZE }}
      className="pointer-events-none absolute z-10 overflow-hidden rounded-full bg-(--color-bg) shadow-(--shadow-card) ring-2 ring-(--color-text)"
    >
      <img
        src={src}
        alt=""
        draggable={false}
        style={{
          imageOrientation: 'none',
          width: layout.width,
          height: layout.height,
          left: LOUPE_SIZE / 2 + layout.left,
          top: LOUPE_SIZE / 2 + layout.top,
        }}
        className="absolute block max-w-none"
      />
      <span className="absolute top-0 left-1/2 h-full w-px -translate-x-1/2 bg-(--color-accent)" />
      <span className="absolute top-1/2 left-0 h-px w-full -translate-y-1/2 bg-(--color-accent)" />
    </div>
  );
}
