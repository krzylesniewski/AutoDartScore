import { useEffect, useState } from 'react';

function wakeLockApi(): WakeLock | null {
  // DOM w TypeScript zakłada, że wakeLock jest zawsze, a starsze Safari go nie mają.
  return (navigator as { wakeLock?: WakeLock }).wakeLock ?? null;
}

// Trzyma ekran włączony, dopóki active jest prawdą. Zwraca true, gdy blokady nie da się założyć i ekran może zgasnąć.
export function useWakeLock(active: boolean): boolean {
  const [supported] = useState(() => wakeLockApi() !== null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const api = wakeLockApi();
    if (!active || !api) {
      return;
    }
    let ended = false;
    let held: WakeLockSentinel | null = null;

    function request(wakeLock: WakeLock): void {
      wakeLock.request('screen').then(
        (sentinel) => {
          if (ended) {
            void sentinel.release().catch(() => undefined);
            return;
          }
          const previous = held;
          held = sentinel;
          void previous?.release().catch(() => undefined);
          setFailed(false);
        },
        () => {
          if (!ended) {
            setFailed(true);
          }
        },
      );
    }

    // Safari zwalnia blokadę, gdy strona znika z ekranu, więc po powrocie trzeba poprosić o nią znowu.
    function onVisibilityChange(): void {
      if (document.visibilityState === 'visible' && api) {
        request(api);
      }
    }

    request(api);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      ended = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void held?.release().catch(() => undefined);
      held = null;
    };
  }, [active]);

  return active && (!supported || failed);
}
