import { useEffect, useMemo, useState } from 'react';
import { downloadCalibration, readJpegImage } from '../camera/calibration-file';
import { EMPTY_DRAFT, evaluateDraft, type CalibrationDraft } from '../camera/calibration-steps';
import type { CapturedImage } from '../camera/capture-frame';
import { AppNav } from '../components/AppNav';
import { CalibrationChecklist } from '../components/CalibrationChecklist';
import { CalibrationEditor } from '../components/CalibrationEditor';
import { Notice } from '../components/Notice';
import { pl } from '../i18n/pl';

interface Loaded {
  readonly name: string;
  readonly image: CapturedImage;
}

interface Editor {
  readonly loaded: Loaded | null;
  readonly draft: CalibrationDraft;
}

const note = 'text-[17px] leading-snug text-(--color-text-sub)';

// Oznaczanie zdjęć z telefonu do zestawu testowego. Bez zapytań do API, wynik idzie do pobranego pliku.
export function CalibrationFileScreen() {
  const [editor, setEditor] = useState<Editor>({ loaded: null, draft: EMPTY_DRAFT });
  const [notJpeg, setNotJpeg] = useState(false);
  const { loaded, draft } = editor;
  const result = useMemo(() => (loaded ? evaluateDraft(draft, loaded.image) : null), [draft, loaded]);

  // Adres zdjęcia żyje tak długo jak zdjęcie w stanie: wymiana i odmontowanie go zwalniają.
  useEffect(() => {
    if (!loaded) {
      return;
    }
    const url = loaded.image.url;
    return () => URL.revokeObjectURL(url);
  }, [loaded]);

  function pick(file: File | undefined): void {
    if (!file) {
      return;
    }
    readJpegImage(file).then(
      (image) => {
        setNotJpeg(false);
        // Ten sam rozmiar to zwykle kolejne zdjęcie z tego samego miejsca, więc punkty zostają.
        setEditor((current) => {
          const sameSize = current.loaded?.image.width === image.width && current.loaded.image.height === image.height;
          return { loaded: { name: file.name, image }, draft: sameSize ? current.draft : EMPTY_DRAFT };
        });
      },
      () => setNotJpeg(true),
    );
  }

  return (
    <div className="flex h-full flex-col">
      <AppNav current="settings" />
      <main className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-4 pt-4 pb-6 sm:px-8 lg:px-(--space-page) lg:pt-10 lg:pb-8">
        <div className="flex flex-col gap-1.5">
          <a
            href="#/settings"
            className="flex min-h-11 w-fit items-center font-display text-lg text-(--color-text-muted) underline-offset-4 hover:underline"
          >
            ← {pl.calibrationFileBack}
          </a>
          <h1 className="font-display text-[clamp(40px,10vw,64px)] leading-[0.9] font-black tracking-[0.01em] uppercase">
            {pl.calibrationFileTitle}
          </h1>
        </div>
        <p className={`${note} max-w-3xl`}>{pl.calibrationFileHint}</p>
        <label className="sc-btn sc-btn--outline min-h-11 w-fit cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--color-focus)">
          <input type="file" accept="image/jpeg" className="sr-only" onChange={(event) => pick(event.target.files?.[0])} />
          {pl.calibrationFilePick}
        </label>
        {notJpeg && <Notice text={pl.calibrationFileNotJpeg} />}
        {loaded && result && (
          <div className="flex min-w-0 flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-8">
            <div className="flex min-w-0 flex-col gap-3">
              <p className="font-display text-xl font-bold break-all">
                {loaded.name} · {pl.calibrationFileSize(loaded.image.width, loaded.image.height)}
              </p>
              <p className={note}>{pl.calibrationFileNoExif}</p>
              <CalibrationEditor
                image={loaded.image}
                draft={draft}
                result={result}
                onDraftChange={(next) => setEditor((current) => ({ ...current, draft: next }))}
              />
            </div>
            <div className="flex flex-col gap-4">
              {result.status === 'valid' && (
                <CalibrationChecklist angle={result.angle} framePercent={result.framePercent} precision={result.precision} />
              )}
              <button
                type="button"
                disabled={result.status !== 'valid'}
                onClick={() => {
                  if (result.status === 'valid') {
                    downloadCalibration(result.calibration);
                  }
                }}
                className="sc-btn sc-btn--primary min-h-11"
              >
                {pl.calibrationDownload}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
