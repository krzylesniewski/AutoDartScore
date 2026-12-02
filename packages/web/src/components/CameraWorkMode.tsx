import type { CameraCalibration } from '@autoscore/schema';
import { useEffect, useRef, type ReactNode } from 'react';
import { createWorkerDetectorClient } from '../camera/detector-worker';
import { usePhotoCollector } from '../camera/use-photo-collector';
import type { LastRead } from '../camera/use-live-hits';
import { hitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';
import { CameraReview } from './CameraReview';
import { CameraIcon, CheckIcon, ClockIcon, TargetIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

export interface CameraWorkModeProps {
  stream: MediaStream | null;
  cameraId: string;
  token: string;
  calibration: CameraCalibration;
  screenMayDim: boolean;
  onBack: () => void;
}

const note = 'text-[17px] leading-snug text-(--color-text-sub)';

function StatusLine({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <li className="flex min-w-0 items-start gap-2 text-[17px] leading-snug">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">{text}</span>
    </li>
  );
}

function readText({ hit, confidence }: LastRead): string {
  return hit === null ? pl.lastReadNone : pl.lastRead(hitLabel(hit), Math.round(confidence * 100));
}

// Tryb pracy telefonu: podgląd, stan zbierania i ostatnie zdjęcie. Strumień i blokada wygaszania należą do kreatora.
export function CameraWorkMode({ stream, cameraId, token, calibration, screenMayDim, onBack }: CameraWorkModeProps) {
  const video = useRef<HTMLVideoElement>(null);
  const { match, liveHits, sizeMismatch, lastPhoto, sent, pending, failed, hits, lastRead } = usePhotoCollector({
    video,
    live: stream !== null,
    cameraId,
    token,
    calibration,
    detector: createWorkerDetectorClient,
  });

  // Jak w kroku „Kalibracja”: Safari na iOS odtwarza sam z siebie tylko wyciszone wideo inline.
  useEffect(() => {
    const element = video.current;
    if (!element || !stream) {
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
    <div className="flex min-w-0 flex-col gap-4">
      <h1 className="font-display text-[clamp(36px,10vw,48px)] leading-[0.9] font-black tracking-[0.01em] uppercase">
        {pl.photoWorkTitle}
      </h1>
      <p className={note}>{liveHits && match ? pl.photoWorkHintLive : pl.photoWorkHint}</p>
      <CameraReview matchId={match?.id ?? null} token={token} />
      {stream ? (
        <div className="relative aspect-video w-full max-w-[min(100%,90dvh)] self-center overflow-hidden rounded-(--radius-card) bg-(--color-bg) shadow-(--shadow-inset-line)">
          <video ref={video} autoPlay muted playsInline aria-label={pl.cameraPreview} className="size-full object-contain" />
        </div>
      ) : (
        <Notice text={pl.calibrationNeedsCamera} />
      )}
      <ul className="flex flex-col gap-2">
        {match ? (
          <StatusLine icon={<TargetIcon className="text-(--color-accent)" />} text={pl.photoMatchActive} />
        ) : (
          <StatusLine icon={<ClockIcon className="text-(--color-text-muted)" />} text={pl.photoNoMatch} />
        )}
        <StatusLine icon={<CheckIcon className="text-(--color-status-ok)" />} text={pl.photoSent(sent)} />
        {pending > 0 && <StatusLine icon={<ClockIcon className="text-(--color-text-muted)" />} text={pl.photoPending(pending)} />}
        {failed > 0 && <StatusLine icon={<WarningIcon className="text-(--color-accent)" />} text={pl.photoFailed(failed)} />}
        {liveHits ? (
          <StatusLine icon={<TargetIcon className="text-(--color-status-ok)" />} text={pl.liveHitsOn} />
        ) : (
          <StatusLine icon={<CameraIcon className="text-(--color-text-muted)" />} text={pl.liveHitsOff} />
        )}
        {hits.sent > 0 && <StatusLine icon={<CheckIcon className="text-(--color-status-ok)" />} text={pl.hitSent(hits.sent)} />}
        {hits.pending > 0 && <StatusLine icon={<ClockIcon className="text-(--color-text-muted)" />} text={pl.hitPending(hits.pending)} />}
        {hits.failed > 0 && <StatusLine icon={<WarningIcon className="text-(--color-accent)" />} text={pl.hitFailed(hits.failed)} />}
      </ul>
      {sizeMismatch && <Notice text={pl.photoSizeMismatch} />}
      {screenMayDim && (
        <Notice tone="status" text={pl.cameraWakeLockMissing} icon={<WarningIcon className="shrink-0 text-(--color-accent)" />} />
      )}
      <section aria-label={pl.photoLast} className="flex min-w-0 flex-col gap-2">
        <h2 className="font-display text-(length:--text-label) font-bold tracking-[0.18em] text-(--color-text-muted) uppercase">
          {pl.photoLast}
        </h2>
        {lastPhoto ? (
          <figure className="flex min-w-0 flex-col gap-2">
            <img
              src={lastPhoto.url}
              alt={pl.photoLast}
              className="max-h-[40dvh] w-full rounded-(--radius-card) bg-(--color-bg) object-contain shadow-(--shadow-inset-line)"
            />
            <figcaption className="flex items-center gap-2 font-display text-xl">
              <CameraIcon className="shrink-0 text-(--color-text-sub)" />
              {pl.photoCaption(lastPhoto.series, lastPhoto.dart)}
            </figcaption>
          </figure>
        ) : (
          <p className={note}>{pl.photoLastNone}</p>
        )}
        {lastRead && (
          <p className="flex items-center gap-2 font-display text-xl">
            <TargetIcon className="shrink-0 text-(--color-text-sub)" />
            {readText(lastRead)}
          </p>
        )}
      </section>
      <button type="button" onClick={onBack} className="sc-btn sc-btn--outline min-h-11 self-start">
        {pl.photoBackToSettings}
      </button>
    </div>
  );
}
