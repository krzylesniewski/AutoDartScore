import type { CameraPairingCode } from '@autoscore/schema';
import { useEffect, useId, useState } from 'react';
import { listCameras, requestPairingCode } from '../api/client';
import { apiErrorText } from '../api/error-text';
import { cameraPairingUrl } from '../camera/camera-link';
import { isLocalAddress } from '../game/share-url';
import { useNow } from '../game/use-now';
import { pl } from '../i18n/pl';
import { Dialog } from './Dialog';
import { CameraIcon, CheckIcon, ClockIcon, WarningIcon } from './icons';
import { Notice } from './Notice';
import { QrCode } from './QrCode';

export const PAIR_POLL_INTERVAL_MS = 2000;
export const CAMERA_WINDOW_NAME = 'autoscore-camera';
const CAMERA_WINDOW_FEATURES = 'popup,width=560,height=900';

export interface PairPhoneDialogProps {
  onPaired(): void;
  onClose(): void;
  // Testy podają adres strony, bo w jsdom hostname to zawsze localhost.
  page?: Pick<Location, 'hostname' | 'origin' | 'pathname' | 'protocol'>;
}

type CodeState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; pairing: CameraPairingCode; before: ReadonlySet<string> };

function countdown(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

const note = 'flex items-start gap-2.5 text-[17px] leading-snug text-(--color-text-sub)';

export function PairPhoneDialog({ onPaired, onClose, page = window.location }: PairPhoneDialogProps) {
  const titleId = useId();
  const textId = useId();
  const local = isLocalAddress(page.hostname);
  const [code, setCode] = useState<CodeState>({ status: 'loading' });
  const [request, setRequest] = useState(0);
  const [paired, setPaired] = useState(false);

  // Kod nie jest odwoływany przy zamknięciu okna. Po prostu wygasa na serwerze.
  // Pod localhost telefon nie otworzy linku, ale kod przydaje się kamerze podłączonej do tego komputera.
  useEffect(() => {
    let active = true;
    Promise.all([listCameras(), requestPairingCode()]).then(
      ([cameras, pairing]) => {
        if (active) {
          setCode({ status: 'ready', pairing, before: new Set(cameras.map((camera) => camera.id)) });
        }
      },
      (error: unknown) => {
        if (active) {
          setCode({ status: 'error', message: apiErrorText(error) });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [request]);

  const ready = code.status === 'ready' ? code : null;
  const now = useNow(ready !== null && !paired);
  const remaining = ready ? Date.parse(ready.pairing.expiresAt) - now : 0;
  const expired = ready !== null && remaining <= 0;
  const polling = ready !== null && !paired && !expired;
  const before = ready ? ready.before : null;

  // Nowy telefon na liście to znak, że kod został użyty. Laptop nie dostaje o tym osobnego zdarzenia.
  useEffect(() => {
    if (!polling || !before) {
      return;
    }
    let active = true;
    let busy = false;
    const id = window.setInterval(() => {
      if (busy) {
        return;
      }
      busy = true;
      listCameras().then(
        (cameras) => {
          busy = false;
          if (active && cameras.some((camera) => !before.has(camera.id))) {
            setPaired(true);
            onPaired();
          }
        },
        () => {
          busy = false;
        },
      );
    }, PAIR_POLL_INTERVAL_MS);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [polling, before, onPaired]);

  // Kamera USB przy laptopie: widok kamery w osobnym oknie, które stoi obok gry. Kod paruje to okno jak telefon.
  // Okno ma stałą nazwę, więc drugie kliknięcie wraca do tego samego okna zamiast otwierać nowe.
  function openThisComputer(pairingCode: string): void {
    window.open(cameraPairingUrl(page, pairingCode), CAMERA_WINDOW_NAME, CAMERA_WINDOW_FEATURES);
  }

  function newCode(): void {
    setCode({ status: 'loading' });
    setRequest((value) => value + 1);
  }

  // Przeglądarka da kamerę tylko po HTTPS albo pod localhost, więc po zwykłym http w sieci przycisku nie ma.
  const thisComputer = local || page.protocol === 'https:';
  const localNote = local && (
    <p className={note}>
      <WarningIcon className="mt-0.5 shrink-0 text-(--color-accent)" />
      {pl.pairLocalAddress}
    </p>
  );

  let content;
  if (code.status === 'loading') {
    content = (
      <p role="status" className="text-(--color-text-muted)">
        {pl.loading}
      </p>
    );
  } else if (code.status === 'error') {
    content = (
      <div className="flex flex-col items-start gap-3">
        <Notice text={code.message} />
        <button type="button" onClick={newCode} className="sc-btn sc-btn--outline min-h-11">
          {pl.cameraRetry}
        </button>
      </div>
    );
  } else if (paired) {
    content = <Notice tone="status" text={pl.pairPhoneDone} icon={<CheckIcon className="shrink-0 text-(--color-status-ok)" />} />;
  } else if (expired) {
    content = (
      <div className="flex flex-col items-start gap-3">
        <Notice tone="status" text={pl.pairCodeExpired} icon={<ClockIcon className="shrink-0 text-(--color-accent)" />} />
        <button type="button" onClick={newCode} className="sc-btn sc-btn--primary min-h-11">
          {pl.pairNewCode}
        </button>
      </div>
    );
  } else {
    const pairingCode = code.pairing.code;
    const validity = (
      <p className="flex items-center gap-2.5 font-display text-xl font-bold text-(--color-text) tabular-nums">
        <ClockIcon className="shrink-0 text-(--color-text-muted)" />
        {pl.pairCodeValid(countdown(remaining))}
      </p>
    );
    content = (
      <div className="flex flex-col gap-5">
        {local ? (
          <div className="flex flex-col gap-3">
            {localNote}
            {validity}
          </div>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <QrCode value={cameraPairingUrl(page, pairingCode)} label={pl.pairPhoneQr} />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              {validity}
              {page.protocol !== 'https:' && (
                <p className={note}>
                  <WarningIcon className="mt-0.5 shrink-0 text-(--color-accent)" />
                  {pl.pairHttpWarning}
                </p>
              )}
            </div>
          </div>
        )}
        {thisComputer && (
          <div className="flex flex-col items-start gap-3 border-t border-(--color-border) pt-4">
            <p className={note}>{pl.pairThisComputerText}</p>
            <button type="button" onClick={() => openThisComputer(pairingCode)} className="sc-btn sc-btn--outline min-h-11">
              <CameraIcon />
              {pl.pairThisComputer}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <Dialog labelledBy={titleId} describedBy={textId} className="gap-5" onClose={onClose}>
      <h2 id={titleId} className="relative font-display text-[32px] leading-none font-black tracking-[0.01em] uppercase sm:text-[40px]">
        {pl.pairPhoneTitle}
      </h2>
      <p id={textId} className="relative text-[17px] leading-snug text-(--color-text-sub)">
        {pl.pairPhoneText}
      </p>
      <div className="relative">{content}</div>
      <button type="button" onClick={onClose} className="sc-btn relative h-15 text-[24px] font-bold">
        {pl.close}
      </button>
    </Dialog>
  );
}
