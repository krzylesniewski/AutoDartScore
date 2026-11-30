import { useEffect, useState } from 'react';
import { clearCameraToken, readCameraToken } from '../api/camera-session';
import { ApiRequestError, getOwnCamera } from '../api/client';

export type CameraLinkStatus = 'checking' | 'connected' | 'offline' | 'disconnected';

export const CAMERA_CHECK_INTERVAL_MS = 60_000;

// Każde zapytanie z tokenem kamery odświeża na serwerze ostatni kontakt, który laptop pokazuje na liście telefonów.
export function useCameraLink(token: string): CameraLinkStatus {
  const [status, setStatus] = useState<CameraLinkStatus>('checking');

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
        () => {
          if (active) {
            setStatus('connected');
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

  return status;
}
