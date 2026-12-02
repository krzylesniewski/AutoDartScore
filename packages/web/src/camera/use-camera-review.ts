import type { Hit, LiveAuthMessage, MatchSnapshot } from '@autoscore/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { liveSocketUrl } from '../api/api-url';
import { API_BASE, ApiRequestError, getMatchAsCamera, verifyThrowAsCamera } from '../api/client';
import { useFirstChoice } from '../api/use-first-choice';
import { MATCH_NOT_FOUND_CLOSE_CODE, RECONNECT_DELAY_MS, UNAUTHORIZED_CLOSE_CODE, parseMessage, type Connection } from '../api/use-match';
import type { ResolvedNotice } from '../game/resolved-notice';
import { pl } from '../i18n/pl';

export type CameraReviewErrorCode = 'throw_already_resolved' | 'verify_failed';

const ERROR_TEXT: Record<CameraReviewErrorCode, string> = {
  throw_already_resolved: pl.throwAlreadyResolved,
  verify_failed: pl.verifyFailed,
};

export interface CameraReviewOptions {
  readonly matchId: string | null;
  readonly token: string;
}

export interface CameraReview {
  readonly state: MatchSnapshot | null;
  readonly connection: Connection;
  readonly busy: boolean;
  readonly error: string | null;
  readonly resolved: ResolvedNotice | null;
  sendVerify(throwId: string, hit: Hit): void;
}

// Stan, błąd i połączenie należą do jednej gry. Po zmianie gry stare wartości są niewidoczne od pierwszego renderu.
interface Scoped<T> {
  readonly matchId: string | null;
  readonly value: T;
}

// Podgląd aktywnej gry na telefonie z tokenem kamery. Token aplikacji nie bierze w tym udziału,
// a 401 i 4401 nie wylogowują laptopa ani nie otwierają ekranu logowania.
export function useCameraReview({ matchId, token }: CameraReviewOptions): CameraReview {
  const [held, setHeld] = useState<Scoped<MatchSnapshot> | null>(null);
  const [connected, setConnected] = useState<Scoped<Connection> | null>(null);
  const [failure, setFailure] = useState<Scoped<CameraReviewErrorCode> | null>(null);
  const [busy, setBusy] = useState(false);
  const stateRef = useRef<Scoped<MatchSnapshot> | null>(null);
  const commands = useRef<Promise<void>>(Promise.resolve());
  const queued = useRef(0);
  const firstChoice = useFirstChoice(matchId);
  const { liveMessage, verifying, verifyFailed, resolvedIn } = firstChoice;

  const currentState = useCallback(
    (id: string): MatchSnapshot | null => (stateRef.current?.matchId === id ? stateRef.current.value : null),
    [],
  );

  // Jak acceptState w useMatch: starszy snapshot nigdy nie nadpisuje nowszego.
  const acceptState = useCallback(
    (id: string, next: MatchSnapshot) => {
      const current = currentState(id);
      if (current && next.eventSeq < current.eventSeq) {
        return;
      }
      stateRef.current = { matchId: id, value: next };
      setHeld(stateRef.current);
    },
    [currentState],
  );

  useEffect(() => {
    if (matchId === null) {
      return;
    }
    const id = matchId;
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    function connect(): void {
      setConnected({ matchId: id, value: 'connecting' });
      const ws = new WebSocket(liveSocketUrl(API_BASE, `/matches/${encodeURIComponent(id)}/live`, location));
      socket = ws;
      ws.addEventListener('open', () => {
        const message: LiveAuthMessage = { type: 'auth', token };
        ws.send(JSON.stringify(message));
        setConnected({ matchId: id, value: 'open' });
      });
      ws.addEventListener('message', (event: MessageEvent) => {
        const message = parseMessage(event.data);
        if (!message) {
          return;
        }
        liveMessage(message, currentState(id));
        if (message.type === 'state_updated') {
          acceptState(id, message.state);
        }
      });
      ws.addEventListener('close', (event: CloseEvent) => {
        if (disposed) {
          return;
        }
        setConnected({ matchId: id, value: 'closed' });
        // Gra się skończyła albo telefon odłączono. Kolejna próba ma sens dopiero dla innej gry.
        if (event.code === UNAUTHORIZED_CLOSE_CODE || event.code === MATCH_NOT_FOUND_CLOSE_CODE) {
          stateRef.current = null;
          setHeld(null);
          return;
        }
        reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
      });
    }

    connect();
    return () => {
      disposed = true;
      clearTimeout(reconnectTimer);
      socket?.close();
      // Powrót do tej samej gry ma zacząć od świeżego stanu z serwera, nie od zapamiętanego.
      stateRef.current = null;
      setHeld(null);
      setFailure(null);
    };
  }, [matchId, token, acceptState, currentState, liveMessage]);

  const sendVerify = useCallback(
    (throwId: string, hit: Hit) => {
      if (matchId === null) {
        return;
      }
      const id = matchId;
      verifying(throwId);
      queued.current += 1;
      setBusy(true);
      commands.current = commands.current
        .then(async () => {
          try {
            const result = await verifyThrowAsCamera(id, throwId, hit, token);
            setFailure(null);
            acceptState(id, result.state);
          } catch (caught) {
            verifyFailed(throwId);
            if (!(caught instanceof ApiRequestError && caught.status === 409 && caught.code === 'throw_not_pending')) {
              setFailure({ matchId: id, value: 'verify_failed' });
              return;
            }
            const fetched = await getMatchAsCamera(id, token).catch(() => null);
            if (fetched) {
              acceptState(id, fetched);
            }
            setFailure(resolvedIn(fetched ?? currentState(id), throwId) ? null : { matchId: id, value: 'throw_already_resolved' });
          }
        })
        .finally(() => {
          queued.current -= 1;
          if (queued.current === 0) {
            setBusy(false);
          }
        });
    },
    [matchId, token, acceptState, currentState, verifying, verifyFailed, resolvedIn],
  );

  const failureCode = failure?.matchId === matchId ? failure.value : null;
  return {
    state: held?.matchId === matchId ? held.value : null,
    connection: matchId === null ? 'closed' : connected?.matchId === matchId ? connected.value : 'connecting',
    busy,
    error: failureCode === null ? null : ERROR_TEXT[failureCode],
    resolved: firstChoice.resolved,
    sendVerify,
  };
}
