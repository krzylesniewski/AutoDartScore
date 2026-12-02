import type { CameraPhotoSummary } from '@autoscore/schema';
import { useEffect, useState } from 'react';
import { downloadCameraPhotos, getCameraPhotoSummary } from '../api/client';
import { formatMegabytes } from '../game/format-stat';
import { pl } from '../i18n/pl';
import { DeleteCameraPhotosDialog } from './DeleteCameraPhotosDialog';
import { CameraIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

export interface CameraPhotoStatusProps {
  cameraId: string;
  name: string;
}

type SummaryState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; summary: CameraPhotoSummary };

// Jak downloadCalibration: link z adresem bloba, kliknięcie i zwolnienie adresu po powrocie do pętli zdarzeń.
function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// Licznik zdjęć jednego telefonu, pobranie oznaczonego zestawu i usunięcie pobranych zdjęć z serwera. Błąd licznika
// nie blokuje pobrania ani odłączenia. Id eksportu jest tylko w stanie, więc po wyjściu z ekranu przycisk usuwania znika.
export function CameraPhotoStatus({ cameraId, name }: CameraPhotoStatusProps) {
  const [state, setState] = useState<SummaryState>({ status: 'loading' });
  const [reloads, setReloads] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [exportId, setExportId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    getCameraPhotoSummary(cameraId).then(
      (summary) => {
        if (active) {
          setState({ status: 'ready', summary });
        }
      },
      () => {
        if (active) {
          setState({ status: 'error' });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [cameraId, reloads]);

  function download(): void {
    setDownloading(true);
    setDownloadFailed(false);
    downloadCameraPhotos(cameraId).then(
      ({ blob, exportId: downloaded }) => {
        saveBlob(blob, `autoscore-photos-${cameraId}.zip`);
        setExportId(downloaded);
        setDownloading(false);
      },
      () => {
        setDownloadFailed(true);
        setDownloading(false);
      },
    );
  }

  function deleted(): void {
    setDeleting(false);
    setExportId(null);
    setReloads((count) => count + 1);
  }

  const nothingLabelled = state.status === 'loading' || (state.status === 'ready' && state.summary.labelled === 0);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        {state.status === 'ready' && (
          <>
            <span className="flex items-center gap-2 text-[15px] text-(--color-text-sub)">
              <CameraIcon className="shrink-0" />
              {pl.cameraPhotoCount(state.summary.photos, state.summary.labelled)}
            </span>
            <span className="text-[15px] text-(--color-text-sub)">{pl.cameraPhotoSpace(formatMegabytes(state.summary.bytes))}</span>
          </>
        )}
        {state.status === 'error' && (
          <span className="flex items-center gap-2 text-[15px] text-(--color-text-sub)">
            <WarningIcon className="shrink-0 text-(--color-accent)" />
            {pl.cameraPhotoCountFailed}
          </span>
        )}
        <button
          type="button"
          aria-label={pl.cameraPhotoDownloadNamed(name)}
          disabled={nothingLabelled || downloading}
          onClick={download}
          className="sc-btn sc-btn--outline min-h-11 px-4"
        >
          {downloading ? pl.cameraPhotoDownloading : pl.cameraPhotoDownload}
        </button>
        {exportId !== null && (
          <button
            type="button"
            aria-label={pl.cameraPhotoDeleteNamed(name)}
            onClick={() => setDeleting(true)}
            className="sc-btn sc-btn--outline min-h-11 px-4"
          >
            {pl.cameraPhotoDelete}
          </button>
        )}
      </div>
      {downloadFailed && <Notice text={pl.cameraPhotoDownloadFailed} />}
      {deleting && exportId !== null && (
        <DeleteCameraPhotosDialog cameraId={cameraId} exportId={exportId} onDeleted={deleted} onCancel={() => setDeleting(false)} />
      )}
    </div>
  );
}
