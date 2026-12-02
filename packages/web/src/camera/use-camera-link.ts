import { useEffect, useState } from 'react';
import { clearCameraToken, readCameraToken } from '../api/camera-session';
import { ApiRequestError, getOwnCamera } from '../api/client';

export type CameraLinkStatus = 'checking' | 'connected' | 'offline' | 'disconnected';

export const CAMERA_CHECK_INTERVAL_MS = 60_000;

export interface CameraLink {
  status: CameraLinkStatus;
  // Z ostatniej udanej odpowiedzi /cameras/me. Zostaje po późniejszym błędzie sieci.
  cameraId: string | null;
}

// Każde zapytanie z tokenem kamery odświeża na serwerze ostatni kontakt, który laptop pokazuje na liście telefonów.
export function useCameraLink(token: string): CameraLink {
  const [status, setStatus] = useState<CameraLinkStatus>('checking');
  const [cameraId, setCameraId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let interval = 0;

    function onVisibilityChange(): void {
      if (document.visibilityState === 'visible') {
        check();
      }
    }

    function stopChecking(): void {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }

    function check(): void {
      getOwnCamera(token).then(
        (camera) => {
          if (active) {
            setStatus('connected');
            setCameraId(camera.id);
          }
        },
        (error: unknown) => {
          if (!active) {
            return;
          }
          // Błąd sieci nie odbiera tokenu: telefon dalej działa i łączy się przy następnym sprawdzeniu.
          if (error instanceof ApiRequestError && error.status === 401) {
            // Inny zapisany token to nowsze parowanie, którego ta odpowiedź nie dotyczy.
            if (readCameraToken() === token) {
              clearCameraToken();
            }
            stopChecking();
            setStatus('disconnected');
            return;
          }
          setStatus('offline');
        },
      );
    }

    check();
    interval = window.setInterval(check, CAMERA_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      active = false;
      stopChecking();
    };
  }, [token]);

  return { status, cameraId };
}
