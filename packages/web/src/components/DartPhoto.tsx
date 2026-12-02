import type { ReviewTip } from '@autoscore/schema';
import type { ThrowPhoto } from '../camera/use-throw-photo';
import { pl } from '../i18n/pl';

export interface DartPhotoProps {
  photo: ThrowPhoto;
  tip?: ReviewTip | undefined;
  dartNumber: number;
}

// Kadr wokół czubka to 2/5 krótszego boku zdjęcia, czyli mniej więcej ćwierć tarczy.
const ZOOM = 2.5;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

// Kwadrat wokół czubka, przesunięty do środka zdjęcia, gdy czubek leży przy krawędzi. Bez czubka całe zdjęcie.
export function dartPhotoViewBox(width: number, height: number, tip?: ReviewTip): string {
  if (tip === undefined) {
    return `0 0 ${width} ${height}`;
  }
  const side = Math.round(Math.min(width, height) / ZOOM);
  const x = clamp(tip.x - side / 2, 0, width - side);
  const y = clamp(tip.y - side / 2, 0, height - side);
  return `${x} ${y} ${side} ${side}`;
}

export function DartPhoto({ photo, tip, dartNumber }: DartPhotoProps) {
  const { url, width, height } = photo;
  const side = Math.min(width, height) / ZOOM;
  return (
    <svg
      role="img"
      aria-label={pl.dartPhoto(dartNumber)}
      viewBox={dartPhotoViewBox(width, height, tip)}
      style={{ aspectRatio: tip ? '1' : `${width} / ${height}` }}
      className="relative max-h-[38dvh] w-full rounded-(--radius-card) bg-(--color-bg) shadow-(--shadow-inset-line)"
    >
      <image href={url} width={width} height={height} />
      {tip && (
        <circle
          aria-hidden="true"
          cx={tip.x}
          cy={tip.y}
          r={side / 14}
          fill="none"
          strokeWidth={side / 70}
          style={{ stroke: 'var(--color-accent)' }}
        />
      )}
    </svg>
  );
}
