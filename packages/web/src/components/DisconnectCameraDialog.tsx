import { useId, useRef, useState, type FormEvent } from 'react';
import { ApiRequestError, disconnectCamera } from '../api/client';
import { apiErrorText } from '../api/error-text';
import { pl } from '../i18n/pl';
import { Dialog } from './Dialog';
import { Notice } from './Notice';

export interface DisconnectCameraDialogProps {
  cameraId: string;
  onDisconnected(): void;
  onCancel(): void;
}

export function DisconnectCameraDialog({ cameraId, onDisconnected, onCancel }: DisconnectCameraDialogProps) {
  const titleId = useId();
  const textId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);

  function confirm(event: FormEvent): void {
    event.preventDefault();
    if (pending.current) {
      return;
    }
    pending.current = true;
    setSaving(true);
    setError(null);
    disconnectCamera(cameraId).then(onDisconnected, (caught: unknown) => {
      pending.current = false;
      // 404 znaczy, że telefon odłączono już gdzie indziej. Wystarczy odświeżyć listę.
      if (caught instanceof ApiRequestError && caught.status === 404) {
        onDisconnected();
        return;
      }
      setSaving(false);
      setError(apiErrorText(caught));
    });
  }

  return (
    <Dialog labelledBy={titleId} describedBy={textId} className="gap-5.5" busy={saving} onClose={onCancel}>
      <h2 id={titleId} className="relative font-display text-[32px] leading-none font-black tracking-[0.01em] uppercase sm:text-[40px]">
        {pl.disconnectCameraTitle}
      </h2>
      <p id={textId} className="relative text-[17px] text-(--color-text-sub)">
        {pl.disconnectCameraText}
      </p>
      {error && (
        <div className="relative">
          <Notice text={error} />
        </div>
      )}
      <form onSubmit={confirm} className="relative mt-1.5 grid grid-cols-2 gap-3">
        <button type="submit" disabled={saving} className="sc-btn sc-btn--primary h-15 rounded-(--radius-button) text-[26px]">
          {pl.cameraDisconnect}
        </button>
        <button type="button" disabled={saving} onClick={onCancel} className="sc-btn h-15 text-[24px] font-bold">
          {pl.cancel}
        </button>
      </form>
    </Dialog>
  );
}
