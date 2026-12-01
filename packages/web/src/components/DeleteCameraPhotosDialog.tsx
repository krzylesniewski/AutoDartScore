import type { CameraPhotoExport } from '@autoscore/schema';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { deleteCameraPhotoExport, getCameraPhotoExport } from '../api/client';
import { apiErrorText } from '../api/error-text';
import { formatMegabytes } from '../game/format-stat';
import { pl } from '../i18n/pl';
import { Dialog } from './Dialog';
import { Notice } from './Notice';

export interface DeleteCameraPhotosDialogProps {
  cameraId: string;
  exportId: string;
  onDeleted(): void;
  onCancel(): void;
}

// Potwierdzenie usunięcia zdjęć z jednego pobranego eksportu. Liczby pochodzą z serwera, bo część zdjęć mógł już usunąć limit.
export function DeleteCameraPhotosDialog({ cameraId, exportId, onDeleted, onCancel }: DeleteCameraPhotosDialogProps) {
  const titleId = useId();
  const textId = useId();
  const [record, setRecord] = useState<CameraPhotoExport | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    getCameraPhotoExport(cameraId, exportId).then(
      (loaded) => {
        if (active) {
          setRecord(loaded);
        }
      },
      (caught: unknown) => {
        if (active) {
          setError(apiErrorText(caught));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [cameraId, exportId]);

  function confirm(event: FormEvent): void {
    event.preventDefault();
    if (pending.current) {
      return;
    }
    pending.current = true;
    setSaving(true);
    setError(null);
    deleteCameraPhotoExport(cameraId, exportId).then(onDeleted, (caught: unknown) => {
      pending.current = false;
      setSaving(false);
      setError(apiErrorText(caught));
    });
  }

  const nothingLeft = record !== null && record.photos === 0;
  return (
    <Dialog labelledBy={titleId} describedBy={textId} className="gap-5.5" busy={saving} onClose={onCancel}>
      <h2 id={titleId} className="relative font-display text-[32px] leading-none font-black tracking-[0.01em] uppercase sm:text-[40px]">
        {pl.deleteCameraPhotosTitle}
      </h2>
      <p id={textId} className="relative text-[17px] text-(--color-text-sub)">
        {pl.deleteCameraPhotosText}
      </p>
      {record === null && error === null && <p className="relative text-[17px] text-(--color-text-sub)">{pl.loading}</p>}
      {record !== null && (
        <p className="relative font-display text-xl text-(--color-text)">
          {nothingLeft ? pl.deleteCameraPhotosNothing : pl.deleteCameraPhotosCount(record.photos, formatMegabytes(record.bytes))}
        </p>
      )}
      {error && (
        <div className="relative">
          <Notice text={error} />
        </div>
      )}
      <form onSubmit={confirm} className="relative mt-1.5 grid grid-cols-2 gap-3">
        <button
          type="submit"
          disabled={saving || record === null || nothingLeft}
          className="sc-btn sc-btn--primary h-15 rounded-(--radius-button) text-[26px]"
        >
          {pl.deleteCameraPhotosConfirm}
        </button>
        <button type="button" disabled={saving} onClick={onCancel} className="sc-btn h-15 text-[24px] font-bold">
          {pl.cancel}
        </button>
      </form>
    </Dialog>
  );
}
