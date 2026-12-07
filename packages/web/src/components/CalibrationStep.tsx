import type { CameraCalibration } from '@autoscore/schema';
import { assessLighting, type Frame } from '@autoscore/vision';
import { useEffect, useMemo, useRef, useState } from 'react';
import { saveCameraCalibration } from '../api/client';
import type { LockOutcome } from '../camera/camera-lock';
import { calibrationShift } from '../camera/calibration-shift';
import { draftFromCalibration, EMPTY_DRAFT, evaluateDraft, isEmptyDraft, type CalibrationDraft } from '../camera/calibration-steps';
import { captureVideoFrame, type CapturedImage } from '../camera/capture-frame';
import { createWorkerDetectorClient } from '../camera/detector-worker';
import { readLightingFrame } from '../camera/lighting-frame';
import { useAutoCalibration } from '../camera/use-auto-calibration';
import type { CameraStreamState } from '../camera/use-camera-stream';
import { pl } from '../i18n/pl';
import { AutoCalibrationView } from './AutoCalibrationView';
import { CalibrationChecklist } from './CalibrationChecklist';
import { CalibrationEditor } from './CalibrationEditor';
import { DartCheck } from './DartCheck';
import { CameraLockNotice } from './CameraLockNotice';
import { CameraIcon, CheckIcon, TargetIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

export interface CalibrationStepProps {
  stream: CameraStreamState;
  cameraId: string | null;
  // Zapisana kalibracja tej kamery, wczytana przez kreator. Zapis w tym kroku podaje nową przez onSaved.
  saved: CameraCalibration | null;
  onSaved: (calibration: CameraCalibration) => void;
  // Stan blokady ostrości, ekspozycji i balansu bieli. null przed blokadą.
  lock?: LockOutcome | null;
  token: string;
  screenMayDim: boolean;
  onCollect: (calibration: CameraCalibration) => void;
}

interface Editor {
  // Ostatnie zdjęcie. Zostaje przy „Nowe zdjęcie”, żeby kolejne o tym samym rozmiarze zachowało punkty.
  readonly still: CapturedImage | null;
  readonly draft: CalibrationDraft;
  // Zmniejszona klatka z chwili zdjęcia do oceny światła. null, gdy nie dało się jej odczytać.
  readonly light: Frame | null;
}

// auto: automat szuka tarczy na podglądzie. manual: zdjęcie i cztery punkty wskazane palcem.
type Mode = 'auto' | 'manual';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const note = 'text-[17px] leading-snug text-(--color-text-sub)';

function fits(calibration: CameraCalibration | null, image: CapturedImage): calibration is CameraCalibration {
  return calibration !== null && calibration.imageWidth === image.width && calibration.imageHeight === image.height;
}

export function CalibrationStep({ stream, cameraId, saved, onSaved, lock = null, token, screenMayDim, onCollect }: CalibrationStepProps) {
  const [mode, setMode] = useState<Mode>('auto');
  const [editor, setEditor] = useState<Editor>({ still: null, draft: EMPTY_DRAFT, light: null });
  const [retaking, setRetaking] = useState(false);
  const [captureFailed, setCaptureFailed] = useState(false);
  const [save, setSave] = useState<SaveState>('idle');
  const [checking, setChecking] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const live = stream.status === 'live' ? stream.stream : null;
  const { still, light } = editor;
  // Zapis może dojść już po zdjęciu, więc pusty szkic zdjęcia tego samego rozmiaru bierze wtedy punkty z zapisu.
  const draft = still && isEmptyDraft(editor.draft) && fits(saved, still) ? draftFromCalibration(saved) : editor.draft;
  const showLive = mode === 'auto' || still === null || retaking;
  const auto = useAutoCalibration({ video, enabled: mode === 'auto' && live !== null });
  const manual = useMemo(() => (still ? evaluateDraft(draft, still) : null), [draft, still]);
  const result = mode === 'auto' ? auto.result : manual;
  const autoCalibration = auto.result?.status === 'valid' ? auto.result.calibration : null;
  // Światło liczone na obszarze tarczy, gdy punkty są poprawne, a wcześniej na całym zdjęciu, jak w automacie.
  const manualLighting = useMemo(
    () => (light === null ? null : assessLighting(light, manual?.status === 'valid' ? manual.calibration : null)),
    [light, manual],
  );
  const shift = mode === 'auto' && autoCalibration !== null && saved !== null ? calibrationShift(autoCalibration, saved) : null;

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
    const light = readLightingFrame(element);
    captureVideoFrame(element).then(
      (image) => {
        setEditor((current) => {
          if (current.still && current.still.width === image.width && current.still.height === image.height) {
            return { still: image, draft: current.draft, light };
          }
          // Punkty automatu mają już obrót, więc szkic zaczyna od obrotu 0.
          if (fits(autoCalibration, image)) {
            return { still: image, draft: draftFromCalibration(autoCalibration), light };
          }
          return { still: image, draft: fits(saved, image) ? draftFromCalibration(saved) : EMPTY_DRAFT, light };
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
    setEditor({ still: null, draft: EMPTY_DRAFT, light: null });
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
        onSaved(calibration);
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

  // Po zapisie w tym kroku porównanie z zapisem niczego nie mówi, bo zapisany jest właśnie bieżący wynik.
  const shiftNotice = shift !== null && save !== 'saved' && (
    <>
      {shift.status === 'same' && (
        <Notice tone="status" text={pl.calibrationUnchanged} icon={<CheckIcon className="shrink-0 text-(--color-text-sub)" />} />
      )}
      {shift.status === 'moved' && <Notice text={pl.calibrationMoved(Math.round(shift.mm))} />}
      {shift.status === 'resolution' && <Notice text={pl.calibrationOtherResolution} />}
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
        {shiftNotice}
        {collectButton}
        {lock && <CameraLockNotice lock={lock} />}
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
        {lock && <CameraLockNotice lock={lock} />}
        {dimNotice}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {still && manual && <CalibrationEditor image={still} draft={draft} result={manual} onDraftChange={changeDraft} />}
      {manual?.status === 'valid' && (
        <CalibrationChecklist
          angle={manual.angle}
          framePercent={manual.framePercent}
          precision={manual.precision}
          lighting={manualLighting}
        />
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
      {lock && <CameraLockNotice lock={lock} />}
      {dimNotice}
    </div>
  );
}
