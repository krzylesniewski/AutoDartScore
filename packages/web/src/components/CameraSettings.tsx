import type { Camera } from '@autoscore/schema';
import { useCallback, useEffect, useState } from 'react';
import { listCameras, updateCamera } from '../api/client';
import { formatActivity } from '../game/activity-date';
import { useNow } from '../game/use-now';
import { pl } from '../i18n/pl';
import { CameraPhotoStatus } from './CameraPhotoStatus';
import { DisconnectCameraDialog } from './DisconnectCameraDialog';
import { CameraIcon, PhoneIcon, PlusIcon, TargetIcon } from './icons';
import { Notice } from './Notice';
import { PairPhoneDialog, type PairPhoneDialogProps } from './PairPhoneDialog';

export interface CameraSettingsProps {
  page?: PairPhoneDialogProps['page'];
}

type ListState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; cameras: Camera[] };

export function CameraSettings({ page }: CameraSettingsProps) {
  const [list, setList] = useState<ListState>({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const [pairing, setPairing] = useState(false);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [switching, setSwitching] = useState<ReadonlySet<string>>(new Set());
  const [switchFailed, setSwitchFailed] = useState(false);
  const now = new Date(useNow(false));

  // Przy odświeżeniu stara lista zostaje na ekranie, aż przyjdzie nowa.
  useEffect(() => {
    let active = true;
    listCameras().then(
      (cameras) => {
        if (active) {
          setList({ status: 'ready', cameras });
        }
      },
      () => {
        if (active) {
          setList({ status: 'error' });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [reload]);

  const refresh = useCallback(() => setReload((value) => value + 1), []);

  function disconnected(): void {
    setDisconnecting(null);
    refresh();
  }

  // Wiersz zmienia się dopiero po odpowiedzi serwera, więc po błędzie zostaje stara wartość.
  function toggleLiveHits(camera: Camera): void {
    setSwitchFailed(false);
    setSwitching((ids) => new Set(ids).add(camera.id));
    const done = () =>
      setSwitching((ids) => {
        const next = new Set(ids);
        next.delete(camera.id);
        return next;
      });
    updateCamera(camera.id, { liveHits: !camera.liveHits }).then(
      (updated) => {
        done();
        setList((current) =>
          current.status === 'ready'
            ? { status: 'ready', cameras: current.cameras.map((item) => (item.id === updated.id ? updated : item)) }
            : current,
        );
      },
      () => {
        done();
        setSwitchFailed(true);
      },
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <p className="text-[17px] text-(--color-text-muted)">{pl.cameraSettingsHint}</p>
      {list.status === 'loading' && (
        <p role="status" className="text-(--color-text-muted)">
          {pl.loading}
        </p>
      )}
      {list.status === 'error' && <Notice text={pl.cameraListFailed} />}
      {list.status === 'ready' && list.cameras.length === 0 && (
        <p className="rounded-(--radius-card) bg-(--color-surface-softer) px-4 py-3 text-[17px] text-(--color-text-sub) shadow-(--shadow-inset-line)">
          {pl.cameraListEmpty}
        </p>
      )}
      {list.status === 'ready' && list.cameras.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {list.cameras.map((camera) => {
            const name = camera.name ?? pl.cameraFallbackName;
            return (
              <li
                key={camera.id}
                className="flex min-w-0 items-center gap-3 rounded-(--radius-card) bg-(--color-surface-softer) py-2.5 pr-2.5 pl-4 shadow-(--shadow-inset-line)"
              >
                <PhoneIcon className="shrink-0 text-2xl text-(--color-text-sub)" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-display text-xl font-bold">{name}</span>
                  <span className="text-[15px] text-(--color-text-sub)">
                    {pl.cameraPairedAt(formatActivity(camera.pairedAt, now))} · {pl.cameraLastSeen(formatActivity(camera.lastSeenAt, now))}
                  </span>
                  <CameraPhotoStatus cameraId={camera.id} name={name} />
                  <button
                    type="button"
                    aria-pressed={camera.liveHits}
                    aria-label={pl.cameraLiveHitsNamed(name)}
                    disabled={switching.has(camera.id)}
                    onClick={() => toggleLiveHits(camera)}
                    className="sc-btn sc-btn--outline mt-1.5 min-h-11 self-start px-4"
                  >
                    {camera.liveHits ? (
                      <TargetIcon className="shrink-0 text-(--color-status-ok)" />
                    ) : (
                      <CameraIcon className="shrink-0 text-(--color-text-muted)" />
                    )}
                    {pl.cameraLiveHits}
                    <span className="text-(--color-text-sub)">{camera.liveHits ? pl.cameraLiveHitsOn : pl.cameraLiveHitsOff}</span>
                  </button>
                </div>
                <button
                  type="button"
                  aria-label={pl.cameraDisconnectNamed(name)}
                  onClick={() => setDisconnecting(camera.id)}
                  className="sc-btn sc-btn--outline min-h-11 shrink-0 px-4"
                >
                  {pl.cameraDisconnect}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {list.status === 'ready' && list.cameras.length > 0 && <p className="text-[15px] text-(--color-text-sub)">{pl.cameraLiveHitsHint}</p>}
      {switchFailed && <Notice text={pl.cameraLiveHitsFailed} />}
      <button type="button" onClick={() => setPairing(true)} className="sc-btn sc-btn--outline min-h-11 self-start">
        <PlusIcon />
        {pl.cameraAddPhone}
      </button>
      <a href="#/calibration" className="sc-btn sc-btn--outline min-h-11 self-start">
        {pl.calibrationFromFile}
      </a>
      {pairing && <PairPhoneDialog onPaired={refresh} onClose={() => setPairing(false)} {...(page ? { page } : {})} />}
      {disconnecting !== null && (
        <DisconnectCameraDialog cameraId={disconnecting} onDisconnected={disconnected} onCancel={() => setDisconnecting(null)} />
      )}
    </div>
  );
}
