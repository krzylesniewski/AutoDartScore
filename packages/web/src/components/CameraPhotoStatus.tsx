import type { CameraPhotoSummary } from '@autoscore/schema';
import { useEffect, useState } from 'react';
import { downloadCameraPhotos, getCameraPhotoSummary } from '../api/client';
import { pl } from '../i18n/pl';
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

// Licznik zdjęć jednego telefonu i pobranie oznaczonego zestawu. Błąd licznika nie blokuje pobrania ani odłączenia.
export function CameraPhotoStatus({ cameraId, name }: CameraPhotoStatusProps) {
  const [state, setState] = useState<SummaryState>({ status: 'loading' });
  const [downloading, setDownloading] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);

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
  }, [cameraId]);

  function download(): void {
    setDownloading(true);
    setDownloadFailed(false);
    downloadCameraPhotos(cameraId).then(
      (blob) => {
        saveBlob(blob, `autoscore-photos-${cameraId}.zip`);
        setDownloading(false);
      },
      () => {
        setDownloadFailed(true);
        setDownloading(false);
      },
    );
  }

  const nothingLabelled = state.status === 'loading' || (state.status === 'ready' && state.summary.labelled === 0);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        {state.status === 'ready' && (
          <span className="flex items-center gap-2 text-[15px] text-(--color-text-sub)">
            <CameraIcon className="shrink-0" />
            {pl.cameraPhotoCount(state.summary.photos, state.summary.labelled)}
          </span>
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
      </div>
      {downloadFailed && <Notice text={pl.cameraPhotoDownloadFailed} />}
    </div>
  );
}
