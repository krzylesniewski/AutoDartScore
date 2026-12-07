import type { RefObject } from 'react';
import type { AutoCalibration } from '../camera/use-auto-calibration';
import { pl } from '../i18n/pl';
import { BoardSearchChecklist } from './BoardSearchChecklist';
import { CalibrationChecklist } from './CalibrationChecklist';
import { CalibrationOverlay } from './CalibrationOverlay';
import { CheckIcon, TargetIcon } from './icons';
import { Notice } from './Notice';

export interface AutoCalibrationViewProps {
  videoRef: RefObject<HTMLVideoElement | null>;
  auto: Pick<AutoCalibration, 'status' | 'result' | 'lighting' | 'miss' | 'twenty' | 'rotation'>;
}

const note = 'text-[17px] leading-snug text-(--color-text-sub)';

// Cały kadr kamery z object-contain, a nad nim SVG z viewBox pełnej klatki i tym samym dopasowaniem (meet), więc siatka leży na tarczy.
export function AutoCalibrationView({ videoRef, auto: { status, result, lighting, miss, twenty, rotation } }: AutoCalibrationViewProps) {
  const valid = result?.status === 'valid' ? result : null;
  // Zgadnięte 20 czeka na sprawdzenie, dopóki gracz nie obróci numeracji sam. Światło jest wtedy na liście kontrolnej niżej.
  const twentyGuessed = status === 'found' && twenty === 'guess' && rotation === 0;
  const size = valid ? { width: valid.calibration.imageWidth, height: valid.calibration.imageHeight } : null;
  return (
    <>
      <div className="relative aspect-video w-full max-w-[min(100%,90dvh)] self-center overflow-hidden rounded-(--radius-card) bg-(--color-bg) shadow-(--shadow-inset-line)">
        <video ref={videoRef} autoPlay muted playsInline aria-label={pl.cameraPreview} className="size-full object-contain" />
        {valid && size && (
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${size.width} ${size.height}`}
            preserveAspectRatio="xMidYMid meet"
            className="pointer-events-none absolute inset-0 size-full"
          >
            <CalibrationOverlay overlay={valid.overlay} size={size} />
          </svg>
        )}
      </div>
      <p className={note}>{pl.calibrationFullFrame}</p>
      <p role="status" className="flex items-center gap-2 font-display text-xl">
        {status === 'found' ? (
          <CheckIcon className="shrink-0 text-(--color-text-sub)" />
        ) : (
          <TargetIcon className="shrink-0 text-(--color-text-sub)" />
        )}
        {status === 'found' ? pl.calibrationFound : pl.calibrationSearching}
      </p>
      {status === 'lost' && <Notice text={pl.calibrationLost} />}
      {status !== 'found' && miss !== null && <BoardSearchChecklist miss={miss} lighting={lighting} />}
      {twentyGuessed && <BoardSearchChecklist miss="twenty_guess" lighting={null} />}
      {result?.status === 'invalid' && <Notice text={result.reason === 'shape' ? pl.calibrationShapeError : pl.calibrationOutsideError} />}
      {valid && (
        <CalibrationChecklist angle={valid.angle} framePercent={valid.framePercent} precision={valid.precision} lighting={lighting} />
      )}
    </>
  );
}
