import type { CameraCalibration } from '@autoscore/schema';
import { useState, type ReactNode } from 'react';
import { useCameraLock } from '../camera/use-camera-lock';
import { useCameraStream } from '../camera/use-camera-stream';
import { useCameraZoom } from '../camera/use-camera-zoom';
import { useSavedCalibration } from '../camera/use-saved-calibration';
import { useWakeLock } from '../camera/use-wake-lock';
import { pl } from '../i18n/pl';
import { CalibrationStep } from './CalibrationStep';
import { CameraPreview } from './CameraPreview';
import { CameraSetupDrawing } from './CameraSetupDrawing';
import { CameraWorkMode } from './CameraWorkMode';
import { CameraIcon } from './icons';

export interface CameraWizardStepsProps {
  token: string;
  cameraId: string | null;
  linkNotice: ReactNode;
}

export const CAMERA_MAIN = 'flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-4 pt-4 pb-6 sm:px-8';

const STEPS = [pl.cameraStepSetup, pl.cameraStepFrame, pl.cameraStepCalibration] as const;
const FRAME_STEP = 1;
const CALIBRATION_STEP = 2;

// Strumień działa w krokach „Kadr” i „Kalibracja”, więc kalibracja widzi tę samą ścieżkę z tym samym przybliżeniem.
// Zatrzymuje go powrót do pierwszego kroku, a odmontowanie i pagehide zatrzymuje hook.
export function CameraWizardSteps({ token, cameraId, linkNotice }: CameraWizardStepsProps) {
  const [step, setStep] = useState(0);
  const [collecting, setCollecting] = useState<CameraCalibration | null>(null);
  const { state, cameras, start, stop, choose } = useCameraStream();
  const live = state.status === 'live' ? state.stream : null;
  const screenMayDim = useWakeLock(live !== null);
  const zoom = useCameraZoom(live);
  const { saved, setSaved } = useSavedCalibration(cameraId, token, step === CALIBRATION_STEP);
  // Po zapisanej kalibracji ostrość, ekspozycja i balans bieli stoją w miejscu, także w trybie pracy.
  // W kroku „Kadr” wracają do automatu, bo tam kamerę się ustawia.
  const lock = useCameraLock(
    live?.getVideoTracks()[0] ?? null,
    live !== null && saved !== null && (step === CALIBRATION_STEP || collecting !== null),
  );

  // Tryb pracy zastępuje kroki, ale zostaje w tym komponencie, żeby mieć ten sam strumień i tę samą blokadę wygaszania.
  if (collecting !== null && cameraId !== null) {
    return (
      <main className={CAMERA_MAIN}>
        {linkNotice}
        <CameraWorkMode
          stream={live}
          cameraId={cameraId}
          token={token}
          calibration={collecting}
          screenMayDim={screenMayDim}
          onBack={() => setCollecting(null)}
        />
      </main>
    );
  }

  function back(): void {
    // Z kalibracji po szybkim starcie powrót prowadzi do kadru, a z kadru do pierwszego kroku, który zatrzymuje kamerę.
    const previous = step - 1;
    if (previous === 0) {
      stop();
    }
    setStep(previous);
  }

  // Kliknięcie to gest użytkownika, którego iOS wymaga do startu kamery, więc kamera rusza tutaj, a nie w kroku kalibracji.
  function quickStart(): void {
    start();
    setStep(CALIBRATION_STEP);
  }

  const preview = <CameraPreview stream={{ state, start, cameras, choose }} zoom={zoom} screenMayDim={screenMayDim} />;

  const last = STEPS.length - 1;
  return (
    <>
      <main className={CAMERA_MAIN}>
        {linkNotice}
        <ol aria-label={pl.cameraSteps} className="grid grid-cols-3 gap-2">
          {STEPS.map((name, index) => (
            <li
              key={name}
              aria-current={index === step ? 'step' : undefined}
              className={`flex min-w-0 flex-col gap-1.5 text-[15px] ${index === step ? 'font-bold text-(--color-text)' : 'text-(--color-text-muted)'}`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 rounded-(--radius-pill) ${index <= step ? 'bg-(--color-accent)' : 'bg-(--color-progress-track)'}`}
              />
              <span className="truncate">
                {index + 1}. {name}
              </span>
            </li>
          ))}
        </ol>
        <div className="flex flex-col gap-1.5">
          <p className="font-display text-(length:--text-label) font-bold tracking-[0.18em] text-(--color-text-muted) uppercase">
            {pl.cameraStepOf(step + 1, STEPS.length)}
          </p>
          <h1 className="font-display text-[clamp(36px,10vw,48px)] leading-[0.9] font-black tracking-[0.01em] uppercase">{STEPS[step]}</h1>
        </div>
        {step === 0 && (
          <div className="flex flex-col gap-4">
            {saved !== null && (
              <section
                aria-label={pl.quickStart}
                className="flex flex-col items-start gap-3 rounded-(--radius-card) bg-(--color-surface-softer) px-5 py-4 shadow-(--shadow-inset-line)"
              >
                <p className="text-[17px] leading-snug text-(--color-text-sub)">{pl.quickStartText}</p>
                <button type="button" onClick={quickStart} className="sc-btn sc-btn--primary min-h-11">
                  <CameraIcon />
                  {pl.quickStart}
                </button>
              </section>
            )}
            <CameraSetupDrawing />
            <p className="text-[17px] leading-snug text-(--color-text-sub)">{pl.setupText}</p>
          </div>
        )}
        {step === FRAME_STEP && preview}
        {/* Bez działającej kamery kalibracja pokazuje start i błędy kamery z kroku „Kadr”, np. po szybkim starcie. */}
        {step === CALIBRATION_STEP &&
          (state.status === 'live' ? (
            <CalibrationStep
              stream={state}
              cameraId={cameraId}
              saved={saved}
              onSaved={setSaved}
              lock={lock}
              token={token}
              screenMayDim={screenMayDim}
              onCollect={setCollecting}
            />
          ) : (
            preview
          ))}
      </main>
      <footer className="sticky bottom-0 grid shrink-0 grid-cols-2 gap-3 border-t border-(--color-border) bg-(--color-bg) px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-8">
        <button type="button" disabled={step === 0} onClick={back} className="sc-btn sc-btn--outline min-h-11">
          {pl.cameraBack}
        </button>
        {/* Kalibracja potrzebuje obrazu, więc z kadru dalej dopiero przy działającej kamerze. */}
        <button
          type="button"
          disabled={step === last || (step === FRAME_STEP && live === null)}
          onClick={() => setStep(step + 1)}
          className="sc-btn sc-btn--primary min-h-11"
        >
          {pl.cameraNext}
        </button>
      </footer>
    </>
  );
}
