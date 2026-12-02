import type { Point } from '@autoscore/vision';
import { useRef, useState, type PointerEvent } from 'react';
import {
  CALIBRATION_POINT_SEGMENTS,
  EMPTY_DRAFT,
  placeActive,
  rotateDraft,
  selectPoint,
  type CalibrationDraft,
  type CalibrationResult,
} from '../camera/calibration-steps';
import type { CapturedImage } from '../camera/capture-frame';
import { toImagePoint, type Size } from '../camera/image-point';
import { pl } from '../i18n/pl';
import { CalibrationLoupe } from './CalibrationLoupe';
import { CalibrationOverlay } from './CalibrationOverlay';
import { CalibrationPointGuide } from './CalibrationPointGuide';
import { Notice } from './Notice';

export interface CalibrationEditorProps {
  image: CapturedImage;
  draft: CalibrationDraft;
  result: CalibrationResult;
  onDraftChange(next: CalibrationDraft): void;
}

interface Loupe {
  readonly point: Point;
  readonly displayed: Size;
}

export function CalibrationEditor({ image, draft, result, onDraftChange }: CalibrationEditorProps) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [loupe, setLoupe] = useState<Loupe | null>(null);
  const size = { width: image.width, height: image.height };
  const active = draft.active === null ? undefined : CALIBRATION_POINT_SEGMENTS[draft.active];
  const unit = Math.max(image.width, image.height) / 40;
  const canRotate = result.status === 'valid' || (result.status === 'invalid' && result.reason === 'outside');

  function track(event: PointerEvent<HTMLDivElement>): Loupe | null {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) {
      return null;
    }
    return { point: toImagePoint(event.clientX, event.clientY, rect, size), displayed: { width: rect.width, height: rect.height } };
  }

  function handleDown(event: PointerEvent<HTMLDivElement>): void {
    if (draft.active === null || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    // jsdom i starsze przeglądarki nie mają setPointerCapture.
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    dragging.current = true;
    setLoupe(track(event));
  }

  function handleMove(event: PointerEvent<HTMLDivElement>): void {
    if (dragging.current) {
      setLoupe(track(event));
    }
  }

  function handleUp(event: PointerEvent<HTMLDivElement>): void {
    if (!dragging.current) {
      return;
    }
    dragging.current = false;
    const last = track(event);
    setLoupe(null);
    if (last) {
      onDraftChange(placeActive(draft, last.point));
    }
  }

  function handleCancel(): void {
    dragging.current = false;
    setLoupe(null);
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex items-center gap-4">
        <CalibrationPointGuide active={draft.active} />
        <div className="flex min-w-0 flex-col gap-1">
          {draft.active !== null && active ? (
            <>
              <p className="font-display text-(length:--text-label) font-bold tracking-[0.18em] text-(--color-text-muted) uppercase">
                {pl.calibrationPointOf(draft.active + 1)}
              </p>
              <p className="font-display text-2xl leading-tight font-extrabold">{pl.calibrationBoundary(active[0], active[1])}</p>
              <p className="text-[17px] leading-snug text-(--color-text-sub)">{pl.calibrationOnEdge}</p>
            </>
          ) : (
            <p className="font-display text-xl leading-snug font-bold">{pl.calibrationAllSet}</p>
          )}
        </div>
      </div>
      <div
        ref={box}
        data-testid="calibration-photo"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleCancel}
        style={{ aspectRatio: `${image.width} / ${image.height}`, width: `min(100%, calc(70dvh * ${image.width / image.height}))` }}
        className={`relative touch-none self-center select-none ${draft.active === null ? '' : 'cursor-crosshair'}`}
      >
        <img
          src={image.url}
          alt={pl.calibrationPhoto}
          draggable={false}
          style={{ imageOrientation: 'none' }}
          className="block size-full rounded-(--radius-card)"
        />
        <svg viewBox={`0 0 ${image.width} ${image.height}`} className="pointer-events-none absolute inset-0 size-full">
          {result.status === 'valid' && <CalibrationOverlay overlay={result.overlay} size={size} />}
          {draft.points.map((point, index) =>
            point ? (
              <g key={index} data-testid={`calibration-marker-${index + 1}`} data-x={point.x} data-y={point.y}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={unit * 0.45}
                  className="fill-none stroke-(--color-accent)"
                  strokeWidth={2.5}
                  vectorEffect="non-scaling-stroke"
                />
                <circle cx={point.x} cy={point.y} r={unit * 0.08} className="fill-(--color-accent)" />
                <text
                  x={point.x + unit * 0.6}
                  y={point.y - unit * 0.6}
                  fontSize={unit * 0.9}
                  fontWeight={800}
                  strokeWidth={unit / 6}
                  paintOrder="stroke"
                  className="fill-(--color-text) stroke-(--color-bg) font-display"
                >
                  {index + 1}
                </text>
              </g>
            ) : null,
          )}
        </svg>
        {loupe && <CalibrationLoupe src={image.url} point={loupe.point} size={size} displayed={loupe.displayed} />}
      </div>
      {result.status === 'invalid' && <Notice text={result.reason === 'shape' ? pl.calibrationShapeError : pl.calibrationOutsideError} />}
      <div role="group" aria-label={pl.calibrationPoints} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {CALIBRATION_POINT_SEGMENTS.map(([first, second], index) => {
          const pressed = draft.active === index;
          return (
            <button
              key={index}
              type="button"
              aria-pressed={pressed}
              onClick={() => onDraftChange(selectPoint(draft, index))}
              className={`min-h-11 min-w-0 rounded-(--radius-button) px-2 font-display text-lg ${pressed ? 'bg-(--color-text) font-extrabold text-(--color-text-inverse)' : 'bg-(--color-surface-softer) font-semibold text-(--color-text-sub) shadow-(--shadow-inset-line)'}`}
            >
              {pl.calibrationPointButton(index + 1, first, second)}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!canRotate}
          onClick={() => onDraftChange(rotateDraft(draft))}
          className="sc-btn sc-btn--outline min-h-11"
        >
          {pl.calibrationRotate}
        </button>
        <button type="button" onClick={() => onDraftChange(EMPTY_DRAFT)} className="sc-btn sc-btn--outline sc-btn--quiet min-h-11">
          {pl.calibrationClear}
        </button>
      </div>
      <p className="text-[15px] leading-snug text-(--color-text-sub)">{pl.calibrationRotateHint}</p>
    </div>
  );
}
