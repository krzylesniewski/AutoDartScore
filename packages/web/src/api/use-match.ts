import { LiveMessage } from '@autoscore/schema';
import type {
  Achievement,
  FinisherTarget,
  Hit,
  HitEvent,
  LiveAuthMessage,
  MatchSnapshot,
  RestMissRequest,
  ReviewResult,
  SniperTarget,
} from '@autoscore/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { pl } from '../i18n/pl';
import { liveSocketUrl } from './api-url';
import {
  API_BASE,
  ApiRequestError,
  StaleStateRequestError,
  abandonMatch,
  endPractice,
  flagThrow,
  getMatch,
  postCheckoutAttempt,
  postCheckoutSkip,
  postFinisherAttempt,
  postFinisherOrder,
  postFinisherSkip,
  postRestMiss,
  postSniperDart,
  postSniperOrder,
  postSniperSkip,
  postThrow,
  resumeMatch,
  undo,
  verifyThrow,
} from './client';
import type { ResolvedNotice } from '../game/resolved-notice';
import { newEventId } from './event-id';
import { handleUnauthorized, readToken } from './session';
import { useFirstChoice } from './use-first-choice';

export const MATCH_NOT_FOUND_CLOSE_CODE = 4404;
export const UNAUTHORIZED_CLOSE_CODE = 4401;
export const RECONNECT_DELAY_MS = 1000;
export const BANNER_DURATION_MS = 2500;
export const ACHIEVEMENT_DURATION_MS = 5000;
export const KEYPAD_SOURCE = 'keypad';

export type Connection = 'connecting' | 'open' | 'closed';

export type MatchErrorCode =
  | 'throw_failed'
  | 'nothing_to_undo'
  | 'match_locked'
  | 'undo_failed'
  | 'abandon_failed'
  | 'resume_failed'
  | 'end_practice_failed'
  | 'checkout_attempt_failed'
  | 'checkout_skip_failed'
  | 'sniper_dart_failed'
  | 'sniper_skip_failed'
  | 'sniper_order_failed'
  | 'finisher_attempt_failed'
  | 'finisher_skip_failed'
  | 'finisher_order_failed'
  | 'flag_failed'
  | 'verify_failed'
  | 'throw_already_resolved'
  | 'turn_awaiting_review';

const ERROR_TEXT: Record<MatchErrorCode, string> = {
  throw_failed: pl.throwFailed,
  nothing_to_undo: pl.nothingToUndo,
  match_locked: pl.matchLocked,
  undo_failed: pl.undoFailed,
  abandon_failed: pl.abandonFailed,
  resume_failed: pl.resumeFailed,
  end_practice_failed: pl.endPracticeFailed,
  checkout_attempt_failed: pl.checkoutAttemptFailed,
  checkout_skip_failed: pl.checkoutSkipFailed,
  sniper_dart_failed: pl.sniperDartFailed,
  sniper_skip_failed: pl.sniperSkipFailed,
  sniper_order_failed: pl.sniperOrderFailed,
  finisher_attempt_failed: pl.finisherAttemptFailed,
  finisher_skip_failed: pl.finisherSkipFailed,
  finisher_order_failed: pl.sniperOrderFailed,
  flag_failed: pl.flagFailed,
  verify_failed: pl.verifyFailed,
  throw_already_resolved: pl.throwAlreadyResolved,
  turn_awaiting_review: pl.turnAwaitingReview,
};

// Zawsze cała nowa lista graczy albo pól.
export type SniperOrder = { readonly playerIds: readonly string[] } | { readonly targets: readonly SniperTarget[] };

// Zawsze cała nowa lista graczy albo zakończeń.
export type FinisherOrder = { readonly playerIds: readonly string[] } | { readonly targets: readonly FinisherTarget[] };

export interface LastTurn {
  readonly playerId: string;
  readonly darts: readonly Hit[];
  readonly total: number | null;
  readonly bust: boolean;
  readonly eventSeq: number;
}

export interface Banner {
  readonly kind: 'bust' | 'win';
  readonly playerName: string;
  readonly place: number | null;
}

export interface AchievementNotice {
  readonly achievement: Achievement;
  readonly playerName: string;
}

export interface UseMatch {
  readonly state: MatchSnapshot | null;
  readonly lastTurn: LastTurn | null;
  readonly banner: Banner | null;
  readonly achievements: readonly AchievementNotice[];
  readonly error: string | null;
  readonly errorCode: MatchErrorCode | null;
  readonly busy: boolean;
  readonly connection: Connection;
  readonly notFound: boolean;
  // Rzutka rozstrzygnięta na innym urządzeniu. Znika po RESOLVED_NOTICE_MS.
  readonly resolved: ResolvedNotice | null;
  sendHit(hit: Hit): void;
  sendRestMiss(): void;
  sendUndo(): void;
  sendAbandon(playerId: string, reason: string | null): void;
  sendResume(): void;
  sendEndPractice(): void;
  sendCheckoutAttempt(success: boolean, tripleMiss?: boolean): void;
  sendCheckoutSkip(): void;
  sendSniperDart(hit: boolean, tripleMiss?: boolean): void;
  sendSniperSkip(): void;
  sendSniperOrder(order: SniperOrder): void;
  sendFinisherAttempt(success: boolean): void;
  sendFinisherSkip(): void;
  sendFinisherOrder(order: FinisherOrder): void;
  sendFlag(throwId: string): void;
  sendVerify(throwId: string, hit: Hit): void;
}

function liveUrl(matchId: string): string {
  return liveSocketUrl(API_BASE, `/matches/${encodeURIComponent(matchId)}/live`, location);
}

export function parseMessage(data: unknown): LiveMessage | null {
  if (typeof data !== 'string') {
    return null;
  }
  try {
    const parsed = LiveMessage.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function conflictCode(caught: unknown): string | null {
  return caught instanceof ApiRequestError && caught.status === 409 ? caught.code : null;
}

function keypadHit(matchId: string, sequence: number, hit: Hit): HitEvent {
  return {
    eventId: newEventId(),
    matchId,
    source: KEYPAD_SOURCE,
    sequence,
    segment: hit.segment,
    multiplier: hit.multiplier,
    confidence: 1,
    detectedAt: new Date().toISOString(),
  };
}

// Serwer rozpoznaje powtórzony eventId rzutki i Reszty Miss i nie zapisuje ich drugi raz, więc ponowienie jest bezpieczne, nawet gdy pierwsza próba doszła.
// Odpowiedź HTTP to decyzja serwera, więc ponawiamy tylko błąd sieci, przekroczenie czasu albo nieczytelną odpowiedź.
// Cofnij i inne komendy nie mają eventId, dlatego ponawiamy tylko rzutki i Resztę Miss.
async function withNetworkRetry<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (caught) {
    if (caught instanceof ApiRequestError) {
      throw caught;
    }
    return send();
  }
}

export function useMatch(matchId: string, onLiveMessage?: (message: LiveMessage) => void): UseMatch {
  const [state, setState] = useState<MatchSnapshot | null>(null);
  const [lastTurn, setLastTurn] = useState<LastTurn | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [achievements, setAchievements] = useState<readonly AchievementNotice[]>([]);
  const [errorCode, setErrorCode] = useState<MatchErrorCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [notFound, setNotFound] = useState(false);

  const stateRef = useRef<MatchSnapshot | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const achievementTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const achievementSeq = useRef<number | null>(null);
  const commands = useRef<Promise<void>>(Promise.resolve());
  const queued = useRef(0);
  const epoch = useRef(0);
  const sequence = useRef(0);
  const liveListener = useRef(onLiveMessage);
  const firstChoice = useFirstChoice(matchId);
  const { liveMessage, verifying, verifyFailed, resolvedIn } = firstChoice;

  // Callback w refie, żeby nowa funkcja z renderu nie otwierała socketu od nowa.
  useEffect(() => {
    liveListener.current = onLiveMessage;
  }, [onLiveMessage]);

  // Jedyna droga zmiany stanu. Wiadomości z WebSocketa i odpowiedzi POST mogą przyjść w dowolnej kolejności,
  // więc starszy snapshot nigdy nie nadpisuje nowszego.
  const acceptState = useCallback((next: MatchSnapshot) => {
    const current = stateRef.current;
    if (current && next.eventSeq < current.eventSeq) {
      return;
    }
    stateRef.current = next;
    setState(next);
  }, []);

  const showBanner = useCallback((next: Banner) => {
    clearTimeout(bannerTimer.current);
    setBanner(next);
    bannerTimer.current = setTimeout(() => setBanner(null), BANNER_DURATION_MS);
  }, []);

  // Osiągnięcia jednej rzutki mają wspólny eventSeq i pokazują się razem. Osiągnięcie z kolejnej rzutki zastępuje grupę.
  // Działa niezależnie od announcera, więc komunikat widać także przy wyłączonym głosie i efektach.
  const showAchievement = useCallback((next: AchievementNotice) => {
    const sameGroup = achievementSeq.current === next.achievement.eventSeq;
    achievementSeq.current = next.achievement.eventSeq;
    setAchievements((current) => (sameGroup ? [...current, next] : [next]));
    clearTimeout(achievementTimer.current);
    achievementTimer.current = setTimeout(() => {
      achievementSeq.current = null;
      setAchievements([]);
    }, ACHIEVEMENT_DURATION_MS);
  }, []);

  const clearAchievements = useCallback(() => {
    clearTimeout(achievementTimer.current);
    achievementSeq.current = null;
    setAchievements([]);
  }, []);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    function playerName(playerId: string): string {
      return stateRef.current?.players.find((player) => player.id === playerId)?.name ?? '';
    }

    function handle(message: LiveMessage): void {
      liveMessage(message, stateRef.current);
      switch (message.type) {
        case 'state_updated':
          acceptState(message.state);
          break;
        case 'turn_completed':
          setLastTurn({ playerId: message.playerId, darts: message.darts, total: message.total, bust: false, eventSeq: message.eventSeq });
          break;
        case 'bust':
          setLastTurn({ playerId: message.playerId, darts: message.darts, total: null, bust: true, eventSeq: message.eventSeq });
          showBanner({ kind: 'bust', playerName: playerName(message.playerId), place: null });
          break;
        case 'leg_won':
          showBanner({ kind: 'win', playerName: playerName(message.playerId), place: null });
          break;
        case 'player_finished':
          showBanner({ kind: 'win', playerName: playerName(message.playerId), place: message.place });
          break;
        case 'achievement':
          showAchievement({ achievement: message, playerName: playerName(message.playerId) });
          break;
        case 'throw_undone':
          clearAchievements();
          break;
        // Oznaczona przez gracza rzutka przestaje się liczyć, więc jej osiągnięcia są już nieaktualne.
        case 'throw_flagged':
          if (message.throw.review?.flaggedBy === 'player') {
            clearAchievements();
          }
          break;
        default:
          break;
      }
    }

    function connect(): void {
      setConnection('connecting');
      const ws = new WebSocket(liveUrl(matchId));
      const token = readToken();
      socket = ws;
      // Przeglądarka rzuca wyjątek przy send() przed open.
      ws.addEventListener('open', () => {
        if (token !== null) {
          const message: LiveAuthMessage = { type: 'auth', token };
          ws.send(JSON.stringify(message));
        }
        setConnection('open');
      });
      ws.addEventListener('message', (event: MessageEvent) => {
        const message = parseMessage(event.data);
        if (message) {
          handle(message);
          liveListener.current?.(message);
        }
      });
      ws.addEventListener('close', (event: CloseEvent) => {
        if (disposed) {
          return;
        }
        setConnection('closed');
        if (event.code === MATCH_NOT_FOUND_CLOSE_CODE) {
          setNotFound(true);
          return;
        }
        if (event.code === UNAUTHORIZED_CLOSE_CODE) {
          handleUnauthorized(token);
          return;
        }
        reconnectTimer = setTimeout(connect, RECONNECT_DELAY_MS);
      });
    }

    connect();
    return () => {
      disposed = true;
      clearTimeout(reconnectTimer);
      clearTimeout(bannerTimer.current);
      clearTimeout(achievementTimer.current);
      socket?.close();
    };
  }, [matchId, acceptState, showBanner, showAchievement, clearAchievements, liveMessage]);

  // Komendy idą po kolei, więc szybkie stuknięcia docierają w kolejności stuknięć.
  // Nieudana rzutka podnosi epokę i odrzuca wszystko, co czekało za nią. Inaczej gracz zostałby z krótszą turą,
  // a sukces następnej komendy zgasiłby błąd. Komendy dodane po błędzie mają nową epokę i idą normalnie.
  const enqueue = useCallback((command: () => Promise<void>) => {
    const queuedEpoch = epoch.current;
    queued.current += 1;
    setBusy(true);
    const guarded = (): Promise<void> => (epoch.current === queuedEpoch ? command() : Promise.resolve());
    commands.current = commands.current.then(guarded).finally(() => {
      queued.current -= 1;
      if (queued.current === 0) {
        setBusy(false);
      }
    });
  }, []);

  // Serwer odrzuca rzutkę kodem 409 turn_pending, gdy tura ma już 3 rzutki, a część czeka na weryfikację.
  const failThrow = useCallback((caught: unknown) => {
    epoch.current += 1;
    setErrorCode(conflictCode(caught) === 'turn_pending' ? 'turn_awaiting_review' : 'throw_failed');
  }, []);

  const sendHit = useCallback(
    (hit: Hit) => {
      const event = keypadHit(matchId, sequence.current++, hit);
      enqueue(async () => {
        try {
          const result = await withNetworkRetry(() => postThrow(matchId, event));
          setErrorCode(null);
          acceptState(result.state);
        } catch (caught) {
          failThrow(caught);
        }
      });
    },
    [matchId, enqueue, acceptState, failThrow],
  );

  // Serwer niczego nie zapisał, a ekran pokazuje już jego bieżący stan, więc wcześniejszy błąd przestaje pasować.
  const acceptStale = useCallback(
    (caught: unknown): boolean => {
      if (!(caught instanceof StaleStateRequestError)) {
        return false;
      }
      setErrorCode(null);
      acceptState(caught.state);
      return true;
    },
    [acceptState],
  );

  // Stan z chwili kliknięcia. Gdy wcześniejsze stuknięcie albo Cofnij z kolejki zamknęło lub zmieniło turę, nic nie idzie.
  // expectedSeq pochodzi ze stanu w chwili wysłania, bo klawiatura nie czeka na odpowiedź i rzutka stuknięta tuż przed Resztą Miss zmienia eventSeq.
  const sendRestMiss = useCallback(() => {
    const clicked = stateRef.current;
    if (!clicked || clicked.awaitingReview) {
      return;
    }
    const playerId = clicked.currentPlayerId;
    const dartsAtClick = clicked.currentDarts.length;
    const eventId = newEventId();
    enqueue(async () => {
      const start = stateRef.current;
      if (
        !start ||
        start.finished ||
        start.awaitingReview ||
        start.status !== 'in_progress' ||
        start.currentPlayerId !== playerId ||
        start.currentDarts.length < dartsAtClick
      ) {
        return;
      }
      const body: RestMissRequest = { eventId, expectedSeq: start.eventSeq };
      try {
        const result = await withNetworkRetry(() => postRestMiss(matchId, body));
        setErrorCode(null);
        acceptState(result.state);
      } catch (caught) {
        // Bez podnoszenia epoki, bo stuknięcia z kolejki przyszły po tej komendzie i ich odrzucenie bez błędu zgubiłoby wpis.
        if (acceptStale(caught)) {
          return;
        }
        failThrow(caught);
      }
    });
  }, [matchId, enqueue, acceptState, acceptStale, failThrow]);

  // Cofnij i przyciski checkoutu są zablokowane, gdy komenda czeka na odpowiedź, więc eventSeq z chwili kliknięcia jest aktualny.
  // Dwa kliknięcia ustawione w kolejce przed odpowiedzią niosą ten sam eventSeq i drugie dostaje stale_state.
  const sendUndo = useCallback(() => {
    const expectedSeq = stateRef.current?.eventSeq;
    enqueue(async () => {
      try {
        const result = await undo(matchId, expectedSeq);
        setErrorCode(null);
        acceptState(result.state);
      } catch (caught) {
        if (acceptStale(caught)) {
          return;
        }
        const code = caught instanceof ApiRequestError && caught.status === 409 ? caught.code : null;
        setErrorCode(code === 'nothing_to_undo' || code === 'match_locked' ? code : 'undo_failed');
      }
    });
  }, [matchId, enqueue, acceptState, acceptStale]);

  // Gracz potwierdził komendę w oknie, więc po stale_state idzie ona jeszcze raz z eventSeq z odpowiedzi. Najwyżej dwa żądania.
  const sendConfirmed = useCallback(
    (send: (expectedSeq: number | undefined) => Promise<MatchSnapshot>, failure: MatchErrorCode) => {
      const expectedSeq = stateRef.current?.eventSeq;
      enqueue(async () => {
        try {
          let next: MatchSnapshot;
          try {
            next = await send(expectedSeq);
          } catch (caught) {
            if (!(caught instanceof StaleStateRequestError)) {
              throw caught;
            }
            acceptState(caught.state);
            next = await send(caught.state.eventSeq);
          }
          setErrorCode(null);
          acceptState(next);
        } catch (caught) {
          if (caught instanceof StaleStateRequestError) {
            acceptState(caught.state);
          }
          setErrorCode(failure);
        }
      });
    },
    [enqueue, acceptState],
  );

  const sendAbandon = useCallback(
    (playerId: string, reason: string | null) => {
      sendConfirmed((expectedSeq) => abandonMatch(matchId, playerId, reason, expectedSeq), 'abandon_failed');
    },
    [matchId, sendConfirmed],
  );

  const sendResume = useCallback(() => {
    sendConfirmed((expectedSeq) => resumeMatch(matchId, expectedSeq), 'resume_failed');
  }, [matchId, sendConfirmed]);

  const sendEndPractice = useCallback(() => {
    sendConfirmed((expectedSeq) => endPractice(matchId, expectedSeq), 'end_practice_failed');
  }, [matchId, sendConfirmed]);

  const sendCheckoutAttempt = useCallback(
    (success: boolean, tripleMiss = false) => {
      const expectedSeq = stateRef.current?.eventSeq;
      enqueue(async () => {
        try {
          const state = await postCheckoutAttempt(matchId, success, tripleMiss, expectedSeq);
          setErrorCode(null);
          acceptState(state);
        } catch (caught) {
          if (acceptStale(caught)) {
            return;
          }
          setErrorCode('checkout_attempt_failed');
        }
      });
    },
    [matchId, enqueue, acceptState, acceptStale],
  );

  const sendCheckoutSkip = useCallback(() => {
    const expectedSeq = stateRef.current?.eventSeq;
    enqueue(async () => {
      try {
        const state = await postCheckoutSkip(matchId, expectedSeq);
        setErrorCode(null);
        acceptState(state);
      } catch (caught) {
        if (acceptStale(caught)) {
          return;
        }
        setErrorCode('checkout_skip_failed');
      }
    });
  }, [matchId, enqueue, acceptState, acceptStale]);

  // Po stale_state pole albo rzucający mogli się zmienić, więc rzutki ani pominięcia nie ponawiamy.
  const sendSniperDart = useCallback(
    (hit: boolean, tripleMiss = false) => {
      const expectedSeq = stateRef.current?.eventSeq;
      enqueue(async () => {
        try {
          const state = await postSniperDart(matchId, hit, tripleMiss, expectedSeq);
          setErrorCode(null);
          acceptState(state);
        } catch (caught) {
          if (acceptStale(caught)) {
            return;
          }
          setErrorCode('sniper_dart_failed');
        }
      });
    },
    [matchId, enqueue, acceptState, acceptStale],
  );

  const sendSniperSkip = useCallback(() => {
    const expectedSeq = stateRef.current?.eventSeq;
    enqueue(async () => {
      try {
        const state = await postSniperSkip(matchId, expectedSeq);
        setErrorCode(null);
        acceptState(state);
      } catch (caught) {
        if (acceptStale(caught)) {
          return;
        }
        setErrorCode('sniper_skip_failed');
      }
    });
  }, [matchId, enqueue, acceptState, acceptStale]);

  // Ekran pokazuje nową kolejność dopiero ze stanu serwera. Po stale_state ktoś inny mógł już ją zmienić, więc nie ponawiamy.
  const sendSniperOrder = useCallback(
    (order: SniperOrder) => {
      const expectedSeq = stateRef.current?.eventSeq;
      enqueue(async () => {
        try {
          const state = await postSniperOrder(matchId, order, expectedSeq);
          setErrorCode(null);
          acceptState(state);
        } catch (caught) {
          if (acceptStale(caught)) {
            return;
          }
          setErrorCode('sniper_order_failed');
        }
      });
    },
    [matchId, enqueue, acceptState, acceptStale],
  );

  // Jak w Snajperze: po stale_state zakończenie, rzucający albo kolejność mogły się zmienić, więc komendy nie ponawiamy.
  const sendFinisher = useCallback(
    (send: (expectedSeq: number | undefined) => Promise<MatchSnapshot>, failure: MatchErrorCode) => {
      const expectedSeq = stateRef.current?.eventSeq;
      enqueue(async () => {
        try {
          const state = await send(expectedSeq);
          setErrorCode(null);
          acceptState(state);
        } catch (caught) {
          if (acceptStale(caught)) {
            return;
          }
          setErrorCode(failure);
        }
      });
    },
    [enqueue, acceptState, acceptStale],
  );

  const sendFinisherAttempt = useCallback(
    (success: boolean) => {
      sendFinisher((expectedSeq) => postFinisherAttempt(matchId, success, expectedSeq), 'finisher_attempt_failed');
    },
    [matchId, sendFinisher],
  );

  const sendFinisherSkip = useCallback(() => {
    sendFinisher((expectedSeq) => postFinisherSkip(matchId, expectedSeq), 'finisher_skip_failed');
  }, [matchId, sendFinisher]);

  const sendFinisherOrder = useCallback(
    (order: FinisherOrder) => {
      sendFinisher((expectedSeq) => postFinisherOrder(matchId, order, expectedSeq), 'finisher_order_failed');
    },
    [matchId, sendFinisher],
  );

  const sendReview = useCallback(
    (send: () => Promise<ReviewResult>, failure: MatchErrorCode, known: Readonly<Partial<Record<string, MatchErrorCode>>>) => {
      enqueue(async () => {
        try {
          const result = await send();
          setErrorCode(null);
          acceptState(result.state);
        } catch (caught) {
          const code = conflictCode(caught);
          setErrorCode((code === null ? undefined : known[code]) ?? failure);
        }
      });
    },
    [enqueue, acceptState],
  );

  const sendFlag = useCallback(
    (throwId: string) => {
      sendReview(() => flagThrow(matchId, throwId), 'flag_failed', { match_locked: 'match_locked' });
    },
    [matchId, sendReview],
  );

  // throw_not_pending: rzutkę rozstrzygnięto albo cofnięto w międzyczasie, na przykład na innym ekranie.
  // Świeży stan mówi, który to przypadek. Gdy pobranie się nie uda, sprawdzamy stan, który już jest.
  const sendVerify = useCallback(
    (throwId: string, hit: Hit) => {
      verifying(throwId);
      enqueue(async () => {
        try {
          const result = await verifyThrow(matchId, throwId, hit);
          setErrorCode(null);
          acceptState(result.state);
        } catch (caught) {
          verifyFailed(throwId);
          const code = conflictCode(caught);
          if (code !== 'throw_not_pending') {
            setErrorCode(code === 'match_locked' ? 'match_locked' : 'verify_failed');
            return;
          }
          const fetched = await getMatch(matchId).catch(() => null);
          if (fetched) {
            acceptState(fetched);
          }
          setErrorCode(resolvedIn(fetched ?? stateRef.current, throwId) ? null : 'throw_already_resolved');
        }
      });
    },
    [matchId, enqueue, acceptState, verifying, verifyFailed, resolvedIn],
  );

  return {
    state,
    lastTurn,
    banner,
    achievements,
    error: errorCode === null ? null : ERROR_TEXT[errorCode],
    errorCode,
    busy,
    connection,
    notFound,
    resolved: firstChoice.resolved,
    sendHit,
    sendRestMiss,
    sendUndo,
    sendAbandon,
    sendResume,
    sendEndPractice,
    sendCheckoutAttempt,
    sendCheckoutSkip,
    sendSniperDart,
    sendSniperSkip,
    sendSniperOrder,
    sendFinisherAttempt,
    sendFinisherSkip,
    sendFinisherOrder,
    sendFlag,
    sendVerify,
  };
}
