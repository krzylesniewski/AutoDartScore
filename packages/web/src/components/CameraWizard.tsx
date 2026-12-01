import type { ReactNode } from 'react';
import { useCameraLink, type CameraLinkStatus } from '../camera/use-camera-link';
import { pl } from '../i18n/pl';
import { CAMERA_MAIN, CameraWizardSteps } from './CameraWizardSteps';
import { CheckIcon, ClockIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

const LINK: Readonly<Record<Exclude<CameraLinkStatus, 'disconnected'>, { text: string; icon: ReactNode }>> = {
  checking: { text: pl.cameraLinkChecking, icon: <ClockIcon className="shrink-0 text-(--color-text-muted)" /> },
  connected: { text: pl.cameraLinkOk, icon: <CheckIcon className="shrink-0 text-(--color-status-ok)" /> },
  offline: { text: pl.cameraLinkOffline, icon: <WarningIcon className="shrink-0 text-(--color-accent)" /> },
};

// Kreator telefonu-kamery. Brak sieci nie blokuje kroków, bo ustawienie telefonu i kadru nie potrzebuje serwera.
// Po odłączeniu kroki znikają, a z nimi strumień kamery i blokada wygaszania.
export function CameraWizard({ token }: { token: string }) {
  const { status, cameraId } = useCameraLink(token);

  if (status === 'disconnected') {
    return (
      <main className={CAMERA_MAIN}>
        <Notice text={pl.cameraDisconnected} />
      </main>
    );
  }

  return (
    <CameraWizardSteps
      token={token}
      cameraId={cameraId}
      linkNotice={<Notice tone="status" text={LINK[status].text} icon={LINK[status].icon} />}
    />
  );
}
