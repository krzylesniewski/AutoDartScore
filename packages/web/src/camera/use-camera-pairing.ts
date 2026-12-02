import type { PairCameraResponse } from '@autoscore/schema';
import { useEffect, useState } from 'react';
import { readCameraToken, saveCameraToken } from '../api/camera-session';
import { ApiRequestError, pairCamera } from '../api/client';

export type PairingFailure = 'invalid' | 'too_many' | 'failed';

export type CameraPairingState =
  | { status: 'unpaired' }
  | { status: 'pairing'; code: string }
  | { status: 'failed'; code: string; reason: PairingFailure }
  | { status: 'paired'; token: string };

// Kod jest jednorazowy. StrictMode uruchamia efekt dwa razy, a drugie wysłanie tego samego kodu skończyłoby się 401.
// Oba uruchomienia czekają więc na jedno żądanie. Po odpowiedzi kod znika z mapy, żeby „Spróbuj ponownie” wysłało go jeszcze raz.
const inFlight = new Map<string, Promise<PairCameraResponse>>();

function pairOnce(code: string): Promise<PairCameraResponse> {
  const existing = inFlight.get(code);
  if (existing) {
    return existing;
  }
  const pending = pairCamera({ code });
  inFlight.set(code, pending);
  const forget = () => {
    inFlight.delete(code);
  };
  pending.then(forget, forget);
  return pending;
}

function failureOf(error: unknown): PairingFailure {
  if (error instanceof ApiRequestError) {
    if (error.code === 'invalid_pairing_code') {
      return 'invalid';
    }
    if (error.status === 429) {
      return 'too_many';
    }
  }
  return 'failed';
}

function initialState(code: string | null): CameraPairingState {
  if (code !== null) {
    return { status: 'pairing', code };
  }
  const token = readCameraToken();
  return token === null ? { status: 'unpaired' } : { status: 'paired', token };
}

// Kod z adresu wymienia na token kamery. Nowy kod paruje telefon od nowa także wtedy, gdy ma już token.
export function useCameraPairing(code: string | null): { state: CameraPairingState; retry(): void } {
  const [state, setState] = useState<CameraPairingState>(() => initialState(code));
  const [seenCode, setSeenCode] = useState(code);
  if (code !== null && code !== seenCode) {
    setSeenCode(code);
    setState({ status: 'pairing', code });
  }

  // Zużyty kod znika z adresu, więc odświeżenie strony nie wyśle go jeszcze raz.
  useEffect(() => {
    if (code !== null) {
      window.location.replace('#/camera');
    }
  }, [code]);

  const pendingCode = state.status === 'pairing' ? state.code : null;
  useEffect(() => {
    if (pendingCode === null) {
      return;
    }
    let active = true;
    pairOnce(pendingCode).then(
      ({ token }) => {
        saveCameraToken(token);
        if (active) {
          setState({ status: 'paired', token });
        }
      },
      (error: unknown) => {
        if (active) {
          setState({ status: 'failed', code: pendingCode, reason: failureOf(error) });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [pendingCode]);

  function retry(): void {
    if (state.status === 'failed') {
      setState({ status: 'pairing', code: state.code });
    }
  }

  return { state, retry };
}
