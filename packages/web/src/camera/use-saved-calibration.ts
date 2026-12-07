import type { CameraCalibration } from '@autoscore/schema';
import { useEffect, useRef, useState } from 'react';
import { getCameraCalibration } from '../api/client';

export interface SavedCalibration {
  saved: CameraCalibration | null;
  setSaved(calibration: CameraCalibration): void;
}

// Zapisana kalibracja tej kamery: raz przy wejściu do kreatora i znowu przy każdym wejściu w kalibrację (inCalibration),
// bo zapis mógł przyjść z innego urządzenia, np. z kalibracji z pliku na laptopie. Jedno pytanie na wejście także w StrictMode.
// Błąd nic nie blokuje, kreator działa wtedy jak bez zapisu.
export function useSavedCalibration(cameraId: string | null, token: string, inCalibration: boolean): SavedCalibration {
  const [saved, setSaved] = useState<CameraCalibration | null>(null);
  const requested = useRef<string | null>(null);

  useEffect(() => {
    const key = `${cameraId}:${inCalibration}`;
    if (cameraId === null || requested.current === key) {
      return;
    }
    requested.current = key;
    getCameraCalibration(cameraId, token).then(
      (calibration) => {
        if (calibration !== null) {
          setSaved(calibration);
        }
      },
      () => undefined,
    );
  }, [cameraId, token, inCalibration]);

  return { saved, setSaved };
}
