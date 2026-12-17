import { AppMark } from '../components/AppMark';
import { CameraWizard } from '../components/CameraWizard';
import { HomeLink } from '../components/HomeLink';
import { ClockIcon } from '../components/icons';
import { Notice } from '../components/Notice';
import { useCameraPairing, type PairingFailure } from '../camera/use-camera-pairing';
import { pl } from '../i18n/pl';

export interface CameraScreenProps {
  code: string | null;
}

const FAILURE_TEXT: Readonly<Record<PairingFailure, string>> = {
  invalid: pl.cameraPairingCodeInvalid,
  too_many: pl.tooManyAttempts,
  failed: pl.cameraPairingFailed,
};

const main = 'flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-8';
const title = 'font-display text-[clamp(36px,10vw,48px)] leading-[0.9] font-black tracking-[0.01em] uppercase';

// Ekran telefonu przy tarczy. Bez nawigacji aplikacji, bo telefon ma tylko token kamery i nie zna hasła aplikacji.
export function CameraScreen({ code }: CameraScreenProps) {
  const { state, retry } = useCameraPairing(code);

  let content;
  if (state.status === 'paired') {
    // Nowe parowanie daje nowy token i zaczyna kreator od początku.
    content = <CameraWizard key={state.token} token={state.token} />;
  } else if (state.status === 'pairing') {
    content = (
      <main className={main}>
        <h1 className={title}>{pl.settingsCamera}</h1>
        <Notice tone="status" text={pl.cameraPairing} icon={<ClockIcon className="shrink-0 text-(--color-text-muted)" />} />
      </main>
    );
  } else if (state.status === 'failed') {
    content = (
      <main className={main}>
        <h1 className={title}>{pl.settingsCamera}</h1>
        <Notice text={FAILURE_TEXT[state.reason]} />
        {state.reason !== 'invalid' && (
          <button type="button" onClick={retry} className="sc-btn sc-btn--outline min-h-11 self-start">
            {pl.cameraRetry}
          </button>
        )}
      </main>
    );
  } else {
    content = (
      <main className={main}>
        <h1 className={title}>{pl.cameraNotPaired}</h1>
        <ol className="flex list-decimal flex-col gap-2 pl-6 text-[17px] leading-snug text-(--color-text-sub)">
          {pl.cameraNotPairedSteps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </main>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <header className="sc-appbar shrink-0 gap-2.5 border-b border-(--color-border) px-4 pt-[env(safe-area-inset-top)] sm:px-8">
        <HomeLink className="flex shrink-0 items-center gap-2.5">
          <AppMark className="size-[26px]" />
          <span className="flex h-12 items-center font-display text-[20px] font-extrabold tracking-[0.08em] whitespace-nowrap uppercase">
            {pl.appName}
          </span>
        </HomeLink>
        <span className="inline-flex min-h-7 items-center rounded-(--radius-pill) bg-(--color-surface-soft) px-3 text-sm whitespace-nowrap text-(--color-text-sub) shadow-(--shadow-inset-line)">
          {pl.settingsCamera}
        </span>
      </header>
      {content}
    </div>
  );
}
