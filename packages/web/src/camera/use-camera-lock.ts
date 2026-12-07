import { useEffect, useState } from 'react';
import { lockCameraSettings, unlockCameraSettings, type LockableTrack, type LockOutcome } from './camera-lock';

// Czas na ustawienie ostrości i ekspozycji po starcie kamery albo po wejściu w krok, zanim zostaną zablokowane.
export const CAMERA_LOCK_DELAY_MS = 2000;

// Blokuje ostrość, ekspozycję i balans bieli, póki enabled. Wyłączenie albo nowa ścieżka oddaje je automatowi.
// null przed blokadą i po jej zdjęciu.
export function useCameraLock(track: MediaStreamTrack | null, enabled: boolean): LockOutcome | null {
  const [outcome, setOutcome] = useState<{ track: MediaStreamTrack; result: LockOutcome } | null>(null);

  useEffect(() => {
    if (track === null || !enabled) {
      return;
    }
    const lockable = track as unknown as LockableTrack;
    let cancelled = false;
    // Oddajemy automatowi tylko to, co ten efekt zablokował, więc wyjście przed upływem czasu niczego nie rusza.
    let applied = false;
    const timer = setTimeout(() => {
      applied = true;
      void lockCameraSettings(lockable).then((result) => {
        if (!cancelled) {
          setOutcome({ track, result });
        }
      });
    }, CAMERA_LOCK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      setOutcome(null);
      if (applied) {
        void unlockCameraSettings(lockable);
      }
    };
  }, [track, enabled]);

  return outcome !== null && outcome.track === track && enabled ? outcome.result : null;
}
