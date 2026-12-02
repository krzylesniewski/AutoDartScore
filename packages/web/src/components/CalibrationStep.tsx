import type { CameraCalibration } from '@autoscore/schema';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getCameraCalibration, saveCameraCalibration } from '../api/client';
import { draftFromCalibration, EMPTY_DRAFT, evaluateDraft, isEmptyDraft, type CalibrationDraft } from '../camera/calibration-steps';
import { captureVideoFrame, type CapturedImage } from '../camera/capture-frame';
import { createWorkerDetectorClient } from '../camera/detector-worker';
import { useAutoCalibration } from '../camera/use-auto-calibration';
import type { CameraStreamState } from '../camera/use-camera-stream';
import { pl } from '../i18n/pl';
import { AutoCalibrationView } from './AutoCalibrationView';
import { CalibrationChecklist } from './CalibrationChecklist';
import { CalibrationEditor } from './CalibrationEditor';
import { DartCheck } from './DartCheck';
import { CameraIcon, CheckIcon, TargetIcon, WarningIcon } from './icons';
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

// auto: automat szuka tarczy na podglądzie. manual: zdjęcie i cztery punkty wskazane palcem.
type Mode = 'auto' | 'manual';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const note = 'text-[17px] leading-snug text-(--color-text-sub)';

function fits(calibration: CameraCalibration | null, image: CapturedImage): calibration is CameraCalibration {
  return calibration !== null && calibration.imageWidth === image.width && calibration.imageHeight === image.height;
}

export function CalibrationStep({ stream, cameraId, token, screenMayDim, onCollect }: CalibrationStepProps) {
  const [mode, setMode] = useState<Mode>('auto');
  const [editor, setEditor] = useState<Editor>({ still: null, draft: EMPTY_DRAFT });
  const [retaking, setRetaking] = useState(false);
  const [captureFailed, setCaptureFailed] = useState(false);
  const [saved, setSaved] = useState<CameraCalibration | null>(null);
  const [save, setSave] = useState<SaveState>('idle');
  const [checking, setChecking] = useState(false);
  const requested = useRef<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  const live = stream.status === 'live' ? stream.stream : null;
  const { still, draft } = editor;
  const showLive = mode === 'auto' || still === null || retaking;
  const auto = useAutoCalibration({ video, enabled: mode === 'auto' && live !== null });
  const manual = useMemo(() => (still ? evaluateDraft(draft, still) : null), [draft, still]);
  const result = mode === 'auto' ? auto.result : manual;
  const autoCalibration = auto.result?.status === 'valid' ? auto.result.calibration : null;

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
  // Tryb jest w zależnościach, bo podgląd automatu i podgląd do zdjęcia to dwa różne elementy video.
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
  }, [live, showLive, mode]);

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
          // Punkty automatu mają już obrót, więc szkic zaczyna od obrotu 0.
          if (fits(autoCalibration, image)) {
            return { still: image, draft: draftFromCalibration(autoCalibration) };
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

  function rotateAuto(): void {
    auto.rotate();
    setSave('idle');
  }

  function toManual(): void {
    setMode('manual');
    setCaptureFailed(false);
    setSave('idle');
  }

  function toAuto(): void {
    setEditor({ still: null, draft: EMPTY_DRAFT });
    setRetaking(false);
    setCaptureFailed(false);
    setMode('auto');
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

  // Zdjęcia liczą się w przestrzeni zapisanej kalibracji, więc tryb pracy i sprawdzanie lotki ruszają dopiero po zapisie.
  const collectButton = saved && live && (
    <div className="flex flex-wrap gap-3">
      <button type="button" onClick={() => onCollect(saved)} className="sc-btn sc-btn--primary min-h-11">
        <CameraIcon />
        {pl.photoCollect}
      </button>
      <button type="button" onClick={() => setChecking(true)} className="sc-btn sc-btn--outline min-h-11">
        <TargetIcon />
        {pl.dartCheck}
      </button>
    </div>
  );

  if (checking && saved && live) {
    return <DartCheck stream={live} calibration={saved} detector={createWorkerDetectorClient} onClose={() => setChecking(false)} />;
  }

  const saveButton = (
    <button
      type="button"
      disabled={result?.status !== 'valid' || cameraId === null || save === 'saving'}
      onClick={saveCalibration}
      className="sc-btn sc-btn--primary min-h-11"
    >
      {pl.calibrationSave}
    </button>
  );

  const saveStatus = (
    <>
      {save === 'saved' && (
        <p role="status" className="flex items-center gap-2 font-display text-xl">
          <CheckIcon className="shrink-0 text-(--color-text-sub)" />
          {pl.calibrationSaved}
        </p>
      )}
      {save === 'error' && <Notice text={pl.calibrationSaveFailed} />}
    </>
  );

  const autoButton = (
    <button type="button" onClick={toAuto} className="sc-btn sc-btn--outline sc-btn--quiet min-h-11">
      <TargetIcon />
      {pl.calibrationAuto}
    </button>
  );

  if (showLive && !live) {
    return <Notice text={pl.calibrationNeedsCamera} />;
  }

  if (mode === 'auto') {
    const canRotate = result?.status === 'valid' || (result?.status === 'invalid' && result.reason === 'outside');
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <AutoCalibrationView videoRef={video} auto={auto} />
        <div className="grid gap-3 sm:grid-cols-3">
          <button type="button" disabled={!canRotate} onClick={rotateAuto} className="sc-btn sc-btn--outline min-h-11">
            {pl.calibrationRotate}
          </button>
          {saveButton}
          <button type="button" onClick={toManual} className="sc-btn sc-btn--outline sc-btn--quiet min-h-11">
            {pl.calibrationManual}
          </button>
        </div>
        {saveStatus}
        {collectButton}
        {dimNotice}
      </div>
    );
  }

  if (showLive) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <div className="relative aspect-video w-full max-w-[min(100%,90dvh)] self-center overflow-hidden rounded-(--radius-card) bg-(--color-bg) shadow-(--shadow-inset-line)">
          <video ref={video} autoPlay muted playsInline aria-label={pl.cameraPreview} className="size-full object-contain" />
        </div>
        <p className={note}>{pl.calibrationFullFrame}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={capture} className="sc-btn sc-btn--primary min-h-11">
            <CameraIcon />
            {pl.calibrationCapture}
          </button>
          {autoButton}
        </div>
        {captureFailed && <Notice text={pl.calibrationCaptureFailed} />}
        {collectButton}
        {dimNotice}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {still && manual && <CalibrationEditor image={still} draft={draft} result={manual} onDraftChange={changeDraft} />}
      {manual?.status === 'valid' && (
        <CalibrationChecklist angle={manual.angle} framePercent={manual.framePercent} precision={manual.precision} />
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <button type="button" onClick={() => setRetaking(true)} className="sc-btn sc-btn--outline min-h-11">
          <CameraIcon />
          {pl.calibrationRetake}
        </button>
        {saveButton}
        {autoButton}
      </div>
      {saveStatus}
      {collectButton}
      {dimNotice}
    </div>
  );
}
