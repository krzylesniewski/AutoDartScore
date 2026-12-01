import type { CameraCalibration } from '@autoscore/schema';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getCameraCalibration, saveCameraCalibration } from '../api/client';
import { draftFromCalibration, EMPTY_DRAFT, evaluateDraft, isEmptyDraft, type CalibrationDraft } from '../camera/calibration-steps';
import { captureVideoFrame, type CapturedImage } from '../camera/capture-frame';
import type { CameraStreamState } from '../camera/use-camera-stream';
import { pl } from '../i18n/pl';
import { CalibrationChecklist } from './CalibrationChecklist';
import { CalibrationEditor } from './CalibrationEditor';
import { CameraIcon, CheckIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

export interface CalibrationStepProps {
  stream: CameraStreamState;
  cameraId: string | null;
  token: string;
  screenMayDim: boolean;
  onCollect: (calibration: CameraCalibration) => void;
}

interface Editor {
  // Ostatnie zdjęcie. Zostaje przy „Nowe zdjęcie”, żeby kolejne o tym samym rozmiarze zachowało punkty.
  readonly still: CapturedImage | null;
  readonly draft: CalibrationDraft;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const note = 'text-[17px] leading-snug text-(--color-text-sub)';

function fits(calibration: CameraCalibration | null, image: CapturedImage): calibration is CameraCalibration {
  return calibration !== null && calibration.imageWidth === image.width && calibration.imageHeight === image.height;
}

export function CalibrationStep({ stream, cameraId, token, screenMayDim, onCollect }: CalibrationStepProps) {
  const [editor, setEditor] = useState<Editor>({ still: null, draft: EMPTY_DRAFT });
  const [retaking, setRetaking] = useState(false);
  const [captureFailed, setCaptureFailed] = useState(false);
  const [saved, setSaved] = useState<CameraCalibration | null>(null);
  const [save, setSave] = useState<SaveState>('idle');
  const requested = useRef<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  const live = stream.status === 'live' ? stream.stream : null;
  const { still, draft } = editor;
  const showLive = still === null || retaking;
  const result = useMemo(() => (still ? evaluateDraft(draft, still) : null), [draft, still]);

  // Zapisana kalibracja raz na telefon, także w StrictMode. Błąd nic nie blokuje, punkty zaczynają się wtedy od zera.
  useEffect(() => {
    if (cameraId === null || requested.current === cameraId) {
      return;
    }
    requested.current = cameraId;
    getCameraCalibration(cameraId, token).then(
      (calibration) => {
        if (calibration === null) {
          return;
        }
        setSaved(calibration);
        setEditor((current) =>
          current.still && isEmptyDraft(current.draft) && fits(calibration, current.still)
            ? { ...current, draft: draftFromCalibration(calibration) }
            : current,
        );
      },
      () => undefined,
    );
  }, [cameraId, token]);

  // Adres zdjęcia żyje tak długo jak zdjęcie w stanie: wymiana i odmontowanie go zwalniają.
  useEffect(() => {
    if (!still) {
      return;
    }
    const url = still.url;
    return () => URL.revokeObjectURL(url);
  }, [still]);

  // React ustawia muted jako właściwość, a nie atrybut. Safari na iOS odtwarza sam z siebie tylko wyciszone wideo inline.
  useEffect(() => {
    const element = video.current;
    if (!element || !live || !showLive) {
      return;
    }
    element.srcObject = live;
    element.muted = true;
    element.play().catch(() => undefined);
    return () => {
      element.srcObject = null;
    };
  }, [live, showLive]);

  function capture(): void {
    const element = video.current;
    if (!element) {
      return;
    }
    setCaptureFailed(false);
    captureVideoFrame(element).then(
      (image) => {
        setEditor((current) => {
          if (current.still && current.still.width === image.width && current.still.height === image.height) {
            return { still: image, draft: current.draft };
          }
          return { still: image, draft: fits(saved, image) ? draftFromCalibration(saved) : EMPTY_DRAFT };
        });
        setRetaking(false);
        setSave('idle');
      },
      () => setCaptureFailed(true),
    );
  }

  function changeDraft(next: CalibrationDraft): void {
    setEditor((current) => ({ ...current, draft: next }));
    setSave('idle');
  }

  function saveCalibration(): void {
    if (result?.status !== 'valid' || cameraId === null) {
      return;
    }
    setSave('saving');
    saveCameraCalibration(cameraId, result.calibration, token).then(
      (calibration) => {
        setSaved(calibration);
        setSave((current) => (current === 'saving' ? 'saved' : current));
      },
      () => setSave((current) => (current === 'saving' ? 'error' : current)),
    );
  }

  const dimNotice = screenMayDim && (
    <Notice tone="status" text={pl.cameraWakeLockMissing} icon={<WarningIcon className="shrink-0 text-(--color-accent)" />} />
  );

  // Zdjęcia liczą się w przestrzeni zapisanej kalibracji, więc tryb pracy rusza dopiero po zapisie.
  const collectButton = saved && live && (
    <button type="button" onClick={() => onCollect(saved)} className="sc-btn sc-btn--primary min-h-11 self-start">
      <CameraIcon />
      {pl.photoCollect}
    </button>
  );

  if (showLive) {
    if (!live) {
      return <Notice text={pl.calibrationNeedsCamera} />;
    }
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <div className="relative aspect-video w-full max-w-[min(100%,90dvh)] self-center overflow-hidden rounded-(--radius-card) bg-(--color-bg) shadow-(--shadow-inset-line)">
          <video ref={video} autoPlay muted playsInline aria-label={pl.cameraPreview} className="size-full object-contain" />
        </div>
        <p className={note}>{pl.calibrationFullFrame}</p>
        <button type="button" onClick={capture} className="sc-btn sc-btn--primary min-h-11 self-start">
          <CameraIcon />
          {pl.calibrationCapture}
        </button>
        {captureFailed && <Notice text={pl.calibrationCaptureFailed} />}
        {collectButton}
        {dimNotice}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {still && result && <CalibrationEditor image={still} draft={draft} result={result} onDraftChange={changeDraft} />}
      {result?.status === 'valid' && <CalibrationChecklist angle={result.angle} framePercent={result.framePercent} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={() => setRetaking(true)} className="sc-btn sc-btn--outline min-h-11">
          <CameraIcon />
          {pl.calibrationRetake}
        </button>
        <button
          type="button"
          disabled={result?.status !== 'valid' || cameraId === null || save === 'saving'}
          onClick={saveCalibration}
          className="sc-btn sc-btn--primary min-h-11"
        >
          {pl.calibrationSave}
        </button>
      </div>
      {save === 'saved' && (
        <p role="status" className="flex items-center gap-2 font-display text-xl">
          <CheckIcon className="shrink-0 text-(--color-text-sub)" />
          {pl.calibrationSaved}
        </p>
      )}
      {save === 'error' && <Notice text={pl.calibrationSaveFailed} />}
      {collectButton}
      {dimNotice}
    </div>
  );
}
