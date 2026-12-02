import type { CameraCalibration } from '@autoscore/schema';
import type { Detection } from '@autoscore/vision';
import { useEffect, useRef } from 'react';
import type { DetectorClient } from '../camera/detector-client';
import { useDartCheck } from '../camera/use-dart-check';
import { hitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';
import { DartPhoto } from './DartPhoto';
import { ClockIcon, TargetIcon } from './icons';
import { Notice } from './Notice';

export interface DartCheckProps {
  stream: MediaStream;
  calibration: CameraCalibration;
  detector: () => DetectorClient;
  onClose: () => void;
}

const MAX_CANDIDATES = 3;
const note = 'text-[17px] leading-snug text-(--color-text-sub)';

function Read({ detection }: { detection: Detection | null }) {
  if (detection?.kind !== 'dart' || detection.hit === null) {
    return <p className="font-display text-xl">{pl.dartCheckNoRead}</p>;
  }
  const candidates = [...detection.candidates].sort((a, b) => b.probability - a.probability).slice(0, MAX_CANDIDATES);
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 font-display text-2xl font-bold">
        <TargetIcon className="shrink-0 text-(--color-accent)" />
        {pl.dartCheckRead(hitLabel(detection.hit))}
      </p>
      <p className={note}>{pl.dartCheckConfidence(Math.round(detection.confidence * 100))}</p>
      {detection.reason && <p className={note}>{pl.reviewReason[detection.reason]}</p>}
      {candidates.length > 0 && (
        <section aria-label={pl.reviewCandidatesTitle} className="flex flex-col gap-1">
          <h3 className="font-display text-[15px] font-semibold tracking-[0.04em] text-(--color-text-muted) uppercase">
            {pl.reviewCandidatesTitle}
          </h3>
          <ul className="flex flex-col gap-1">
            {candidates.map((candidate) => (
              <li key={`${candidate.segment}-${candidate.multiplier}`} className="flex justify-between gap-4 text-[17px]">
                <span className="font-display font-bold">{hitLabel(candidate)}</span>
                <span className="text-(--color-text-sub)">{pl.candidatePercent(Math.round(candidate.probability * 100))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// „Sprawdź lotkę” w kroku kalibracji: odczyt detektora na żywo, bez wysyłania trafień i zdjęć na serwer.
export function DartCheck({ stream, calibration, detector, onClose }: DartCheckProps) {
  const video = useRef<HTMLVideoElement>(null);
  const { state, sizeMismatch, next } = useDartCheck({ video, calibration, detector });

  // Jak w kroku „Kalibracja”: Safari na iOS odtwarza sam z siebie tylko wyciszone wideo inline.
  useEffect(() => {
    const element = video.current;
    if (!element) {
      return;
    }
    element.srcObject = stream;
    element.muted = true;
    element.play().catch(() => undefined);
    return () => {
      element.srcObject = null;
    };
  }, [stream]);

  return (
    <section aria-label={pl.dartCheck} className="flex min-w-0 flex-col gap-4">
      <h2 className="font-display text-(length:--text-label) font-bold tracking-[0.18em] text-(--color-text-muted) uppercase">
        {pl.dartCheck}
      </h2>
      <div className="relative aspect-video w-full max-w-[min(100%,90dvh)] self-center overflow-hidden rounded-(--radius-card) bg-(--color-bg) shadow-(--shadow-inset-line)">
        <video ref={video} autoPlay muted playsInline aria-label={pl.cameraPreview} className="size-full object-contain" />
      </div>
      {sizeMismatch && <Notice text={pl.dartCheckSizeMismatch} />}
      {state.status === 'waiting' ? (
        <p role="status" className="flex items-center gap-2 font-display text-xl">
          <ClockIcon className="shrink-0 text-(--color-text-muted)" />
          {pl.dartCheckWaiting}
        </p>
      ) : (
        <div role="status" className="flex flex-col gap-3">
          {state.photo && (
            <DartPhoto
              photo={state.photo}
              tip={state.detection?.kind === 'dart' ? state.detection.tip : undefined}
              dartNumber={state.dart}
            />
          )}
          <Read detection={state.detection} />
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {state.status === 'read' && (
          <button type="button" onClick={next} className="sc-btn sc-btn--primary min-h-11">
            {pl.dartCheckNext}
          </button>
        )}
        <button type="button" onClick={onClose} className="sc-btn sc-btn--outline min-h-11">
          {pl.dartCheckDone}
        </button>
      </div>
    </section>
  );
}
