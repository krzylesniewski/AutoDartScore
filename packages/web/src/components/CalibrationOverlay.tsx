import type { BoardOverlay, Point } from '@autoscore/vision';
import type { Size } from '../camera/image-point';

export interface CalibrationOverlayProps {
  overlay: BoardOverlay;
  size: Size;
}

function polygon(points: readonly Point[]): string {
  return points.map(({ x, y }) => `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`).join(' ');
}

// Siatka w pikselach zdjęcia, więc leży w SVG z viewBox zdjęcia. Grubość linii nie skaluje się razem z nim.
export function CalibrationOverlay({ overlay, size }: CalibrationOverlayProps) {
  const unit = Math.max(size.width, size.height) / 40;
  const outer = overlay.rings.length - 1;
  return (
    <g aria-hidden="true" data-testid="calibration-overlay" className="font-display">
      {overlay.rings.map((ring, index) => (
        <polygon
          key={index}
          points={polygon(ring)}
          className={`fill-none ${index === outer ? 'stroke-(--color-accent)' : 'stroke-(--color-text)'}`}
          strokeWidth={index === outer ? 2.5 : 1.5}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {overlay.wires.map(([from, to], index) => (
        <line
          key={index}
          x1={from.x}
          y1={from.y}
          x2={to.x}
          y2={to.y}
          className="stroke-(--color-text)"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {overlay.labels.map((label) => (
        <text
          key={label.segment}
          x={label.at.x}
          y={label.at.y}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={unit}
          fontWeight={800}
          strokeWidth={unit / 6}
          paintOrder="stroke"
          className={`stroke-(--color-bg) ${label.segment === 20 ? 'fill-(--color-accent)' : 'fill-(--color-text)'}`}
        >
          {label.segment}
        </text>
      ))}
    </g>
  );
}
