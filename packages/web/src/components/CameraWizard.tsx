import { useState, type ReactNode } from 'react';
import { useCameraLink, type CameraLinkStatus } from '../camera/use-camera-link';
import { pl } from '../i18n/pl';
import { CameraPreview } from './CameraPreview';
import { CameraSetupDrawing } from './CameraSetupDrawing';
import { CheckIcon, ClockIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

const STEPS = [pl.cameraStepSetup, pl.cameraStepFrame] as const;

const LINK: Readonly<Record<Exclude<CameraLinkStatus, 'disconnected'>, { text: string; icon: ReactNode }>> = {
  checking: { text: pl.cameraLinkChecking, icon: <ClockIcon className="shrink-0 text-(--color-text-muted)" /> },
  connected: { text: pl.cameraLinkOk, icon: <CheckIcon className="shrink-0 text-(--color-status-ok)" /> },
  offline: { text: pl.cameraLinkOffline, icon: <WarningIcon className="shrink-0 text-(--color-accent)" /> },
};

const cameraMain = 'flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-4 pt-4 pb-6 sm:px-8';

// Kreator telefonu-kamery. Brak sieci nie blokuje kroków, bo ustawienie telefonu i kadru nie potrzebuje serwera.
export function CameraWizard({ token }: { token: string }) {
  const link = useCameraLink(token);
  const [step, setStep] = useState(0);

  if (link === 'disconnected') {
    return (
      <main className={cameraMain}>
        <Notice text={pl.cameraDisconnected} />
      </main>
    );
  }

  const last = STEPS.length - 1;
  return (
    <>
      <main className={cameraMain}>
        <Notice tone="status" text={LINK[link].text} icon={LINK[link].icon} />
        <ol aria-label={pl.cameraSteps} className="grid grid-cols-2 gap-2">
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
        {step === 0 ? (
          <div className="flex flex-col gap-4">
            <CameraSetupDrawing />
            <p className="text-[17px] leading-snug text-(--color-text-sub)">{pl.setupText}</p>
          </div>
        ) : (
          <CameraPreview />
        )}
      </main>
      <footer className="sticky bottom-0 grid shrink-0 grid-cols-2 gap-3 border-t border-(--color-border) bg-(--color-bg) px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-8">
        <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)} className="sc-btn sc-btn--outline min-h-11">
          {pl.cameraBack}
        </button>
        <button type="button" disabled={step === last} onClick={() => setStep(step + 1)} className="sc-btn sc-btn--primary min-h-11">
          {pl.cameraNext}
        </button>
      </footer>
    </>
  );
}
