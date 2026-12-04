import type { LightingAssessment } from '@autoscore/vision';
import { pl } from '../i18n/pl';
import { CalibrationChecklistItem } from './CalibrationChecklistItem';

export interface CalibrationChecklistProps {
  angle: number;
  framePercent: number;
  // mm tarczy na piksel obrazu z readingPrecision.
  precision: number;
  // Bez oceny światła (tryb pliku) pozycja się nie pokazuje.
  lighting?: LightingAssessment | null;
}

const ANGLE_MIN = 40;
const ANGLE_MAX = 50;
const ANGLE_SCALE = 90;
// Tymczasowy próg do sprawdzenia na zdjęciach z prawdziwej tarczy.
export const MAX_MM_PER_PIXEL = 1;

const LIGHT_PROBLEM: Readonly<Record<LightingAssessment['status'], string | null>> = {
  ok: null,
  dark: pl.calibrationTooDark,
  overexposed: pl.calibrationOverexposed,
};

function angleProblem(degrees: number): string | null {
  if (degrees < ANGLE_MIN) {
    return pl.calibrationTooFlat;
  }
  if (degrees > ANGLE_MAX) {
    return pl.calibrationTooHeadOn;
  }
  return null;
}

function share(value: number): string {
  return `${(value / ANGLE_SCALE) * 100}%`;
}

// Wszystkie pozycje tylko informują i nigdy nie blokują zapisu. Ocena idzie z zaokrąglonych wartości, tych samych co na ekranie.
export function CalibrationChecklist({ angle, framePercent, precision, lighting = null }: CalibrationChecklistProps) {
  const degrees = Math.round(angle);
  const percent = Math.round(framePercent);
  const marker = Math.min(Math.max(degrees, 0), ANGLE_SCALE);
  const mmPerPixel = Math.round(precision * 10) / 10;
  return (
    <ul aria-label={pl.calibrationChecklist} className="flex flex-col gap-2.5">
      <CalibrationChecklistItem label={pl.calibrationAngle} value={pl.calibrationAngleValue(degrees)} problem={angleProblem(degrees)}>
        <div className="flex flex-col gap-1 pl-8">
          <div
            role="meter"
            aria-label={pl.calibrationAngle}
            aria-valuemin={0}
            aria-valuemax={ANGLE_SCALE}
            aria-valuenow={degrees}
            aria-valuetext={pl.calibrationAngleMeter(degrees)}
            className="relative h-2.5 rounded-(--radius-pill) bg-(--color-progress-track)"
          >
            <span
              aria-hidden="true"
              style={{ left: share(ANGLE_MIN), width: share(ANGLE_MAX - ANGLE_MIN) }}
              className="absolute inset-y-0 bg-(--color-text-sub)"
            />
            <span
              aria-hidden="true"
              style={{ left: share(marker) }}
              className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--color-accent) ring-2 ring-(--color-bg)"
            />
          </div>
          <div aria-hidden="true" className="flex justify-between text-sm text-(--color-text-muted)">
            <span>{pl.calibrationAngleFlat}</span>
            <span>{pl.calibrationAngleHeadOn}</span>
          </div>
        </div>
      </CalibrationChecklistItem>
      <CalibrationChecklistItem
        label={pl.calibrationFrame}
        value={pl.calibrationFrameValue(percent)}
        problem={null}
        // Zdjęcia lotek to wycinek samej tarczy z pełnej klatki, więc o jakości decyduje dokładność odczytu, a nie udział tarczy w kadrze.
        pending={pl.calibrationFrameInfo}
      />
      {lighting && (
        <CalibrationChecklistItem
          label={pl.calibrationLight}
          value={pl.calibrationLightValue(Math.round((lighting.meanLuminance / 255) * 100))}
          problem={LIGHT_PROBLEM[lighting.status]}
        />
      )}
      <CalibrationChecklistItem
        label={pl.calibrationPrecision}
        value={pl.calibrationPrecisionValue(mmPerPixel.toFixed(1).replace('.', ','))}
        problem={mmPerPixel > MAX_MM_PER_PIXEL ? pl.calibrationZoomIn : null}
      />
    </ul>
  );
}
