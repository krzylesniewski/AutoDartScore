import { useEffect, useRef, useState } from 'react';
import type { CameraErrorKind } from '../camera/camera-error';
import { cameraSupport, type CameraSupport } from '../camera/camera-support';
import { planZoom, ZOOM_LEVELS, zoomRange, type ZoomConstraintSet, type ZoomLevel } from '../camera/camera-zoom';
import type { useCameraStream } from '../camera/use-camera-stream';
import { readCameraZoom, writeCameraZoom } from '../camera/zoom-setting';
import { pl } from '../i18n/pl';
import { CameraIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

const ERROR_TEXT: Readonly<Record<CameraErrorKind, string>> = {
  denied: pl.cameraDenied,
  not_found: pl.cameraNotFound,
  busy: pl.cameraBusy,
  failed: pl.cameraFailed,
};

const SUPPORT_TEXT: Readonly<Record<Exclude<CameraSupport, 'ok'>, string>> = {
  insecure: pl.cameraInsecure,
  unsupported: pl.cameraUnsupported,
};

function readSupport(): CameraSupport {
  const devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices;
  return cameraSupport({ isSecureContext: window.isSecureContext, hasGetUserMedia: typeof devices?.getUserMedia === 'function' });
}

function zoomText(level: ZoomLevel): string {
  return level === 'fit' ? pl.cameraZoomFit : pl.cameraZoomLevel(level);
}

const note = 'text-[17px] leading-snug text-(--color-text-sub)';

export interface CameraPreviewProps {
  stream: Pick<ReturnType<typeof useCameraStream>, 'state' | 'start'>;
  screenMayDim: boolean;
}

// Strumień i blokada wygaszania należą do kreatora, żeby kalibracja w kolejnym kroku miała tę samą ścieżkę i to samo przybliżenie.
export function CameraPreview({ stream: { state, start }, screenMayDim }: CameraPreviewProps) {
  const [support] = useState(readSupport);
  const [level, setLevel] = useState<ZoomLevel>(readCameraZoom);
  // Ścieżka, na której przybliżenie w kamerze się nie udało. Wtedy całe przybliżenie robi podgląd.
  const [failedTrack, setFailedTrack] = useState<MediaStreamTrack | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  const stream = state.status === 'live' ? state.stream : null;
  const track = stream?.getVideoTracks()[0] ?? null;
  const range = track && track !== failedTrack ? zoomRange(track) : null;
  const plan = planZoom(level, range);

  // React ustawia muted jako właściwość, a nie atrybut. Safari na iOS odtwarza sam z siebie tylko wyciszone wideo inline.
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

  const hardware = plan.hardware;
  useEffect(() => {
    if (!track || hardware === null) {
      return;
    }
    const zoom: ZoomConstraintSet = { zoom: hardware };
    track.applyConstraints({ advanced: [zoom] }).catch(() => setFailedTrack(track));
  }, [track, hardware]);

  function changeLevel(next: ZoomLevel): void {
    writeCameraZoom(next);
    setLevel(next);
  }

  if (support !== 'ok') {
    return <Notice text={SUPPORT_TEXT[support]} />;
  }

  if (!stream) {
    return (
      <div className="flex flex-col items-start gap-4">
        {state.status === 'error' ? (
          <Notice text={ERROR_TEXT[state.kind]} />
        ) : (
          <p className={note}>{state.status === 'starting' ? pl.cameraStarting : pl.cameraStartHint}</p>
        )}
        <button type="button" onClick={start} disabled={state.status === 'starting'} className="sc-btn sc-btn--primary min-h-11">
          <CameraIcon />
          {state.status === 'error' ? pl.cameraRetry : pl.cameraStart}
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="relative aspect-square w-full max-w-[min(100%,60dvh)] self-center overflow-hidden rounded-(--radius-card) bg-(--color-bg) shadow-(--shadow-inset-line)">
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          aria-label={pl.cameraPreview}
          className={`size-full ${plan.fit ? 'object-contain' : 'object-cover'}`}
          style={{ transform: `scale(${plan.crop})` }}
        />
      </div>
      <p className={note}>{pl.cameraFrameHint}</p>
      <div
        role="group"
        aria-label={pl.cameraZoom}
        className="grid grid-cols-5 gap-1 rounded-(--radius-button) bg-(--color-surface-softer) p-1"
      >
        {ZOOM_LEVELS.map((option) => {
          const pressed = option === level;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={pressed}
              onClick={() => changeLevel(option)}
              className={`min-h-11 min-w-0 rounded-(--radius-button) px-1 font-display text-lg ${pressed ? 'bg-(--color-text) font-extrabold text-(--color-text-inverse)' : 'font-semibold text-(--color-text-sub)'}`}
            >
              {zoomText(option)}
            </button>
          );
        })}
      </div>
      {screenMayDim && (
        <Notice tone="status" text={pl.cameraWakeLockMissing} icon={<WarningIcon className="shrink-0 text-(--color-accent)" />} />
      )}
    </div>
  );
}
