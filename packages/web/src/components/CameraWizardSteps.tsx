import type { CameraCalibration } from '@autoscore/schema';
import { useState, type ReactNode } from 'react';
import { useCameraStream } from '../camera/use-camera-stream';
import { useWakeLock } from '../camera/use-wake-lock';
import { pl } from '../i18n/pl';
import { CalibrationStep } from './CalibrationStep';
import { CameraPreview } from './CameraPreview';
import { CameraSetupDrawing } from './CameraSetupDrawing';
import { CameraWorkMode } from './CameraWorkMode';

export interface CameraWizardStepsProps {
  token: string;
  cameraId: string | null;
  linkNotice: ReactNode;
}

export const CAMERA_MAIN = 'flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-4 pt-4 pb-6 sm:px-8';

const STEPS = [pl.cameraStepSetup, pl.cameraStepFrame, pl.cameraStepCalibration] as const;

// Strumień działa w krokach „Kadr” i „Kalibracja”, więc kalibracja widzi tę samą ścieżkę z tym samym przybliżeniem.
// Zatrzymuje go powrót do pierwszego kroku, a odmontowanie i pagehide zatrzymuje hook.
export function CameraWizardSteps({ token, cameraId, linkNotice }: CameraWizardStepsProps) {
  const [step, setStep] = useState(0);
  const [collecting, setCollecting] = useState<CameraCalibration | null>(null);
  const { state, cameras, start, stop, choose } = useCameraStream();
  const screenMayDim = useWakeLock(state.status === 'live');

  // Tryb pracy zastępuje kroki, ale zostaje w tym komponencie, żeby mieć ten sam strumień i tę samą blokadę wygaszania.
  if (collecting !== null && cameraId !== null) {
    return (
      <main className={CAMERA_MAIN}>
        {linkNotice}
        <CameraWorkMode
          stream={state.status === 'live' ? state.stream : null}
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
    if (step === 1) {
      stop();
    }
    setStep(step - 1);
  }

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
            <CameraSetupDrawing />
            <p className="text-[17px] leading-snug text-(--color-text-sub)">{pl.setupText}</p>
          </div>
        )}
        {step === 1 && <CameraPreview stream={{ state, start, cameras, choose }} screenMayDim={screenMayDim} />}
        {step === 2 && (
          <CalibrationStep stream={state} cameraId={cameraId} token={token} screenMayDim={screenMayDim} onCollect={setCollecting} />
        )}
      </main>
      <footer className="sticky bottom-0 grid shrink-0 grid-cols-2 gap-3 border-t border-(--color-border) bg-(--color-bg) px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-8">
        <button type="button" disabled={step === 0} onClick={back} className="sc-btn sc-btn--outline min-h-11">
          {pl.cameraBack}
        </button>
        <button type="button" disabled={step === last} onClick={() => setStep(step + 1)} className="sc-btn sc-btn--primary min-h-11">
          {pl.cameraNext}
        </button>
      </footer>
    </>
  );
}
