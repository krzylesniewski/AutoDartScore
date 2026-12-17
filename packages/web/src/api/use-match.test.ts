import { HitEvent, RestMissRequest, type LiveMessage, type MatchSnapshot, type ThrowReview } from '@autoscore/schema';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reviewedThrow, snapshot } from '../test/snapshots';
import { RESOLVED_NOTICE_MS } from '../game/resolved-notice';
import { REQUEST_TIMEOUT_MS } from './client';
import { useMatch, type UseMatch } from './use-match';

const MATCH_ID = 'm_42';
const THROWS_URL = `/api/matches/${MATCH_ID}/throws`;
const UNDO_URL = `/api/matches/${MATCH_ID}/undo`;
const REST_MISS_URL = `/api/matches/${MATCH_ID}/rest-miss`;
const FLAG_URL = `/api/matches/${MATCH_ID}/throws/t_1/flag`;
const VERIFY_URL = `/api/matches/${MATCH_ID}/throws/t_1/verify`;
const SNIPER_DART_URL = `/api/matches/${MATCH_ID}/sniper/darts`;
const SNIPER_SKIP_URL = `/api/matches/${MATCH_ID}/sniper/skip`;
const SNIPER_ORDER_URL = `/api/matches/${MATCH_ID}/sniper/order`;
const FINISHER_ATTEMPT_URL = `/api/matches/${MATCH_ID}/finisher/attempts`;
const FINISHER_SKIP_URL = `/api/matches/${MATCH_ID}/finisher/skip`;
const FINISHER_ORDER_URL = `/api/matches/${MATCH_ID}/finisher/order`;
const D20_TARGET = { segment: 20, multiplier: 2 } as const;
const BULL_TARGET = { segment: 25, multiplier: 2 } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const T20 = { segment: 20, multiplier: 3 } as const;

// Wzorowana na atrapie z GameScreen.test.tsx. Hook potrzebuje z socketu tylko stanu meczu.
class FakeWebSocket extends EventTarget {
  static instances: FakeWebSocket[] = [];
  readonly url: string;

  constructor(url: string) {
    super();
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close(): void {}

  send(): void {}

  serverSend(message: LiveMessage): void {
    act(() => {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    });
  }
}

interface Call {
  readonly url: string;
  readonly body: unknown;
}

let calls: Call[];
let respond: (call: Call) => Promise<Response>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const initial = snapshot({ id: MATCH_ID, eventSeq: 4 });

function throwResult(call: Call, state: MatchSnapshot = initial) {
  const hit = HitEvent.parse(call.body);
  return { throw: { ...hit, id: `t_${hit.sequence}`, receivedAt: hit.detectedAt }, events: [], state };
}

function created(call: Call): Promise<Response> {
  return Promise.resolve(json(201, throwResult(call)));
}

function serverError(): Promise<Response> {
  return Promise.resolve(json(500, { error: 'internal_error', message: 'Internal error' }));
}

function stale(state: MatchSnapshot): Promise<Response> {
  return Promise.resolve(json(409, { error: 'stale_state', message: 'Match state changed', state }));
}

function networkError(): Promise<Response> {
  return Promise.reject(new TypeError('Failed to fetch'));
}

// Jak prawdziwy fetch: przerwany sygnał odrzuca żądanie powodem przerwania.
function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const call = { url, body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined };
  calls.push(call);
  const signal = init.signal;
  if (!signal) {
    return respond(call);
  }
  if (signal.aborted) {
    return Promise.reject(signal.reason as Error);
  }
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
  });
  return Promise.race([respond(call), aborted]);
}

function throwCalls(): HitEvent[] {
  return calls.filter((call) => call.url === THROWS_URL).map((call) => HitEvent.parse(call.body));
}

function render() {
  return renderHook(() => useMatch(MATCH_ID));
}

async function settled(result: { readonly current: UseMatch }): Promise<void> {
  await waitFor(() => expect(result.current.busy).toBe(false));
}

function deliver(state: MatchSnapshot): void {
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) {
    throw new Error('no socket');
  }
  ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: state.eventSeq, state });
}

beforeEach(() => {
  FakeWebSocket.instances = [];
  calls = [];
  respond = created;
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useMatch command queue', () => {
  it('drops the taps queued behind a throw that fails with HTTP 500', async () => {
    respond = (call) => (calls.length === 1 ? serverError() : created(call));
    const { result } = render();
    act(() => {
      result.current.sendHit(T20);
      result.current.sendHit(T20);
      result.current.sendHit(T20);
    });
    await settled(result);
    expect(throwCalls()).toHaveLength(1);
    expect(result.current.errorCode).toBe('throw_failed');
    expect(result.current.error).toBe('Nie udało się wysłać rzutki');
    expect(result.current.busy).toBe(false);
  });

  it('retries a throw once after a network error and then drops the queued taps', async () => {
    respond = networkError;
    const { result } = render();
    act(() => {
      result.current.sendHit({ segment: 20, multiplier: 1 });
      result.current.sendHit({ segment: 5, multiplier: 1 });
      result.current.sendHit({ segment: 1, multiplier: 1 });
    });
    await settled(result);
    const sent = throwCalls();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.eventId).toBe(sent[0]?.eventId);
    expect(sent.map((hit) => hit.segment)).toEqual([20, 20]);
    expect(result.current.errorCode).toBe('throw_failed');
    expect(result.current.busy).toBe(false);
  });

  it('sends a tap made after the failure and clears the error on success', async () => {
    respond = networkError;
    const { result } = render();
    act(() => {
      result.current.sendHit({ segment: 20, multiplier: 1 });
      result.current.sendHit({ segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(result.current.error).toBe('Nie udało się wysłać rzutki');

    respond = created;
    act(() => {
      result.current.sendHit({ segment: 19, multiplier: 1 });
    });
    await settled(result);
    expect(throwCalls().map((hit) => hit.segment)).toEqual([20, 20, 19]);
    expect(result.current.errorCode).toBeNull();
    expect(result.current.error).toBeNull();
  });
});

describe('useMatch throw retry', () => {
  it('resends the same event after a network error', async () => {
    respond = (call) => (calls.length === 1 ? networkError() : created(call));
    const { result } = render();
    act(() => {
      result.current.sendHit(T20);
    });
    await settled(result);
    const sent = throwCalls();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(result.current.errorCode).toBeNull();
  });

  it.each([
    [409, { error: 'match_finished', message: 'Match is finished' }],
    [500, { error: 'internal_error', message: 'Internal error' }],
  ])('does not retry a throw after HTTP %i', async (status, body) => {
    respond = () => Promise.resolve(json(status, body));
    const { result } = render();
    act(() => {
      result.current.sendHit(T20);
    });
    await settled(result);
    expect(throwCalls()).toHaveLength(1);
    expect(result.current.error).toBe('Nie udało się wysłać rzutki');
  });

  it('fails the throw after both attempts time out', async () => {
    const controllers: AbortController[] = [];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    respond = () => new Promise<Response>(() => {});
    const { result } = render();
    act(() => {
      result.current.sendHit(T20);
      result.current.sendHit(T20);
    });
    await waitFor(() => expect(controllers).toHaveLength(1));
    controllers[0]?.abort(new DOMException('timeout', 'TimeoutError'));
    await waitFor(() => expect(controllers).toHaveLength(2));
    expect(result.current.busy).toBe(true);
    controllers[1]?.abort(new DOMException('timeout', 'TimeoutError'));
    await settled(result);
    const sent = throwCalls();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.eventId).toBe(sent[0]?.eventId);
    expect(result.current.errorCode).toBe('throw_failed');
    expect(result.current.busy).toBe(false);
    expect(timeout).toHaveBeenCalledWith(REQUEST_TIMEOUT_MS);
  });
});

describe('useMatch Reszta Miss', () => {
  const restMissed = snapshot({ id: MATCH_ID, eventSeq: 7, currentPlayerId: 'p2' });

  function restMissOk(state: MatchSnapshot = restMissed): Promise<Response> {
    return Promise.resolve(json(200, { throws: [], events: [], state }));
  }

  function restMissBodies(): unknown[] {
    return calls.filter((call) => call.url === REST_MISS_URL).map((call) => call.body);
  }

  it('sends one rest-miss command with a uuid eventId and the current eventSeq', async () => {
    respond = () => restMissOk();
    const { result } = render();
    deliver({ ...initial, currentDarts: [T20] });
    act(() => {
      result.current.sendRestMiss();
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([REST_MISS_URL]);
    expect(RestMissRequest.parse(calls[0]?.body)).toEqual(calls[0]?.body);
    expect(calls[0]?.body).toEqual({ eventId: expect.stringMatching(UUID) as unknown, expectedSeq: 4 });
    expect(throwCalls()).toEqual([]);
    expect(result.current.state).toEqual(restMissed);
    expect(result.current.errorCode).toBeNull();
  });

  it('sends the eventSeq from the reply to a hit queued ahead of it', async () => {
    const afterHit = { ...initial, eventSeq: 5, currentDarts: [T20] };
    respond = (call) => (call.url === THROWS_URL ? Promise.resolve(json(201, throwResult(call, afterHit))) : restMissOk());
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendHit(T20);
      result.current.sendRestMiss();
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([THROWS_URL, REST_MISS_URL]);
    expect(restMissBodies()).toEqual([{ eventId: expect.stringMatching(UUID) as unknown, expectedSeq: 5 }]);
  });

  it('fails on HTTP 500 without a partial turn and drops a queued undo', async () => {
    respond = (call) =>
      call.url === UNDO_URL ? Promise.resolve(json(200, { undoneThrowId: 't1', state: { ...initial, eventSeq: 5 } })) : serverError();
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendRestMiss();
      result.current.sendUndo();
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([REST_MISS_URL]);
    expect(result.current.errorCode).toBe('throw_failed');
    expect(result.current.state).toEqual(initial);
  });

  it('resends the identical command once after a network error', async () => {
    respond = () => (calls.length === 1 ? networkError() : restMissOk());
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendRestMiss();
    });
    await settled(result);
    const sent = restMissBodies();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(result.current.errorCode).toBeNull();
    expect(result.current.state).toEqual(restMissed);
  });

  it('fails after two network errors', async () => {
    respond = networkError;
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendRestMiss();
    });
    await settled(result);
    const sent = restMissBodies();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(result.current.errorCode).toBe('throw_failed');
    expect(result.current.state).toEqual(initial);
  });

  it('accepts the state from a stale_state reply without an error and keeps a hit queued behind it', async () => {
    const newer = snapshot({ id: MATCH_ID, eventSeq: 9, currentPlayerId: 'p2' });
    respond = (call) => (call.url === REST_MISS_URL ? stale(newer) : created(call));
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendRestMiss();
      result.current.sendHit(T20);
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([REST_MISS_URL, THROWS_URL]);
    expect(result.current.errorCode).toBeNull();
    expect(result.current.state?.eventSeq).toBe(9);
  });

  it('sends nothing when the hit queued ahead of it closed the turn', async () => {
    const twoDarts = { ...initial, currentPlayerId: 'p1', currentDarts: [T20, T20] };
    const nextThrower = { ...initial, eventSeq: 5, currentPlayerId: 'p2', currentDarts: [] };
    respond = (call) => (call.url === THROWS_URL ? Promise.resolve(json(201, throwResult(call, nextThrower))) : restMissOk());
    const { result } = render();
    deliver(twoDarts);
    act(() => {
      result.current.sendHit(T20);
      result.current.sendRestMiss();
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([THROWS_URL]);
    expect(result.current.state).toEqual(nextThrower);
  });
});

describe('useMatch expectedSeq', () => {
  it('sends the same expectedSeq with two queued undos and accepts the stale reply silently', async () => {
    const afterUndo = { ...initial, eventSeq: 5 };
    respond = () => (calls.length === 1 ? Promise.resolve(json(200, { undoneThrowId: 't1', state: afterUndo })) : stale(afterUndo));
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendUndo();
      result.current.sendUndo();
    });
    await settled(result);
    expect(calls).toEqual([
      { url: UNDO_URL, body: { expectedSeq: 4 } },
      { url: UNDO_URL, body: { expectedSeq: 4 } },
    ]);
    expect(result.current.errorCode).toBeNull();
    expect(result.current.state?.eventSeq).toBe(5);
  });

  it.each([
    ['undo', UNDO_URL, (match: UseMatch) => match.sendUndo(), { expectedSeq: 4 }],
    [
      'checkout attempt',
      `/api/matches/${MATCH_ID}/checkout-attempts`,
      (match: UseMatch) => match.sendCheckoutAttempt(true),
      { success: true, expectedSeq: 4 },
    ],
    [
      'checkout triple miss',
      `/api/matches/${MATCH_ID}/checkout-attempts`,
      (match: UseMatch) => match.sendCheckoutAttempt(false, true),
      { success: false, tripleMiss: true, expectedSeq: 4 },
    ],
    ['checkout skip', `/api/matches/${MATCH_ID}/checkout-skips`, (match: UseMatch) => match.sendCheckoutSkip(), { expectedSeq: 4 }],
    ['Snajper hit', SNIPER_DART_URL, (match: UseMatch) => match.sendSniperDart(true), { hit: true, expectedSeq: 4 }],
    ['Snajper miss', SNIPER_DART_URL, (match: UseMatch) => match.sendSniperDart(false), { hit: false, expectedSeq: 4 }],
    [
      'Snajper triple miss',
      SNIPER_DART_URL,
      (match: UseMatch) => match.sendSniperDart(false, true),
      { hit: false, tripleMiss: true, expectedSeq: 4 },
    ],
    ['Snajper skip', SNIPER_SKIP_URL, (match: UseMatch) => match.sendSniperSkip(), { expectedSeq: 4 }],
    [
      'Snajper player order',
      SNIPER_ORDER_URL,
      (match: UseMatch) => match.sendSniperOrder({ playerIds: ['p2', 'p1'] }),
      { playerIds: ['p2', 'p1'], expectedSeq: 4 },
    ],
    [
      'Snajper field order',
      SNIPER_ORDER_URL,
      (match: UseMatch) => match.sendSniperOrder({ targets: [BULL_TARGET, D20_TARGET] }),
      { targets: [BULL_TARGET, D20_TARGET], expectedSeq: 4 },
    ],
    ['Finisher success', FINISHER_ATTEMPT_URL, (match: UseMatch) => match.sendFinisherAttempt(true), { success: true, expectedSeq: 4 }],
    [
      'Finisher failed attempt',
      FINISHER_ATTEMPT_URL,
      (match: UseMatch) => match.sendFinisherAttempt(false),
      { success: false, expectedSeq: 4 },
    ],
    ['Finisher skip', FINISHER_SKIP_URL, (match: UseMatch) => match.sendFinisherSkip(), { expectedSeq: 4 }],
    [
      'Finisher player order',
      FINISHER_ORDER_URL,
      (match: UseMatch) => match.sendFinisherOrder({ playerIds: ['p2', 'p1'] }),
      { playerIds: ['p2', 'p1'], expectedSeq: 4 },
    ],
    [
      'Finisher checkout order',
      FINISHER_ORDER_URL,
      (match: UseMatch) => match.sendFinisherOrder({ targets: [40, 121] }),
      { targets: [40, 121], expectedSeq: 4 },
    ],
  ] as const)('accepts a stale_state reply to %s with one request and no error', async (_name, url, send, body) => {
    const newer = snapshot({ id: MATCH_ID, eventSeq: 9, currentPlayerId: 'p2' });
    respond = () => stale(newer);
    const { result } = render();
    deliver(initial);
    act(() => {
      send(result.current);
    });
    await settled(result);
    expect(calls).toEqual([{ url, body }]);
    expect(result.current.errorCode).toBeNull();
    expect(result.current.state).toEqual(newer);
  });

  describe.each([
    [
      'abandon',
      `/api/matches/${MATCH_ID}/abandon`,
      (match: UseMatch) => match.sendAbandon('p1', null),
      { playerId: 'p1' },
      'Nie udało się porzucić meczu',
    ],
    ['resume', `/api/matches/${MATCH_ID}/resume`, (match: UseMatch) => match.sendResume(), {}, 'Nie udało się wznowić meczu'],
    ['end practice', `/api/matches/${MATCH_ID}/end`, (match: UseMatch) => match.sendEndPractice(), {}, 'Nie udało się zakończyć treningu'],
  ] as const)('%s after stale_state', (_name, url, send, body, failure) => {
    const newer = snapshot({ id: MATCH_ID, eventSeq: 9 });
    const newest = snapshot({ id: MATCH_ID, eventSeq: 11 });
    const done = snapshot({ id: MATCH_ID, eventSeq: 10 });

    async function run(second: () => Promise<Response>): Promise<{ readonly current: UseMatch }> {
      respond = () => (calls.length === 1 ? stale(newer) : second());
      const { result } = render();
      deliver(initial);
      act(() => {
        send(result.current);
      });
      await settled(result);
      expect(calls).toEqual([
        { url, body: { ...body, expectedSeq: 4 } },
        { url, body: { ...body, expectedSeq: 9 } },
      ]);
      return result;
    }

    it('is sent once more with the eventSeq of the reply state', async () => {
      const result = await run(() => Promise.resolve(json(200, done)));
      expect(result.current.errorCode).toBeNull();
      expect(result.current.state).toEqual(done);
    });

    it('shows the existing text when the second attempt fails', async () => {
      const result = await run(serverError);
      expect(result.current.error).toBe(failure);
      expect(result.current.state).toEqual(newer);
    });

    it('shows the existing text and the newest state when the second attempt is stale too', async () => {
      const result = await run(() => stale(newest));
      expect(result.current.error).toBe(failure);
      expect(result.current.state).toEqual(newest);
    });
  });
});

describe('useMatch Snajper commands', () => {
  it.each([
    ['dart', SNIPER_DART_URL, (match: UseMatch) => match.sendSniperDart(false)],
    ['skip', SNIPER_SKIP_URL, (match: UseMatch) => match.sendSniperSkip()],
    ['player order', SNIPER_ORDER_URL, (match: UseMatch) => match.sendSniperOrder({ playerIds: ['p2', 'p1'] })],
    ['field order', SNIPER_ORDER_URL, (match: UseMatch) => match.sendSniperOrder({ targets: [BULL_TARGET, D20_TARGET] })],
  ] as const)('accepts the state returned for a %s', async (_name, url, send) => {
    const next = snapshot({ id: MATCH_ID, eventSeq: 5, currentPlayerId: 'p2' });
    respond = () => Promise.resolve(json(201, next));
    const { result } = render();
    deliver(initial);
    act(() => {
      send(result.current);
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([url]);
    expect(result.current.errorCode).toBeNull();
    expect(result.current.state).toEqual(next);
  });

  it.each([
    ['dart', (match: UseMatch) => match.sendSniperDart(true), 'sniper_dart_failed', 'Nie udało się zapisać rzutki'],
    ['skip', (match: UseMatch) => match.sendSniperSkip(), 'sniper_skip_failed', 'Nie udało się pominąć pola'],
    [
      'reorder',
      (match: UseMatch) => match.sendSniperOrder({ playerIds: ['p2', 'p1'] }),
      'sniper_order_failed',
      'Nie udało się zmienić kolejności',
    ],
  ] as const)('shows the error text when a %s fails', async (_name, send, code, text) => {
    respond = serverError;
    const { result } = render();
    deliver(initial);
    act(() => {
      send(result.current);
    });
    await settled(result);
    expect(calls).toHaveLength(1);
    expect(result.current.errorCode).toBe(code);
    expect(result.current.error).toBe(text);
    expect(result.current.state).toEqual(initial);
  });
});

describe('useMatch Finisher commands', () => {
  it.each([
    ['attempt', FINISHER_ATTEMPT_URL, (match: UseMatch) => match.sendFinisherAttempt(false)],
    ['skip', FINISHER_SKIP_URL, (match: UseMatch) => match.sendFinisherSkip()],
    ['checkout order', FINISHER_ORDER_URL, (match: UseMatch) => match.sendFinisherOrder({ targets: [40, 121] })],
  ] as const)('accepts the state returned for the %s', async (_name, url, send) => {
    const next = snapshot({ id: MATCH_ID, eventSeq: 5, currentPlayerId: 'p2' });
    respond = () => Promise.resolve(json(201, next));
    const { result } = render();
    deliver(initial);
    act(() => {
      send(result.current);
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([url]);
    expect(result.current.errorCode).toBeNull();
    expect(result.current.state).toEqual(next);
  });

  it.each([
    ['attempt', (match: UseMatch) => match.sendFinisherAttempt(true), 'finisher_attempt_failed', 'Nie udało się zapisać podejścia'],
    ['skip', (match: UseMatch) => match.sendFinisherSkip(), 'finisher_skip_failed', 'Nie udało się pominąć zakończenia'],
    [
      'reorder',
      (match: UseMatch) => match.sendFinisherOrder({ playerIds: ['p2', 'p1'] }),
      'finisher_order_failed',
      'Nie udało się zmienić kolejności',
    ],
  ] as const)('shows the error text when the %s fails', async (_name, send, code, text) => {
    respond = serverError;
    const { result } = render();
    deliver(initial);
    act(() => {
      send(result.current);
    });
    await settled(result);
    expect(calls).toHaveLength(1);
    expect(result.current.errorCode).toBe(code);
    expect(result.current.error).toBe(text);
    expect(result.current.state).toEqual(initial);
  });
});

describe('useMatch other commands', () => {
  it.each([
    ['match_locked', 'any server text'],
    ['nothing_to_undo', 'Match has no throw to undo'],
  ] as const)('reads 409 %s on undo as an error code', async (code, message) => {
    respond = () => Promise.resolve(json(409, { error: code, message }));
    const { result } = render();
    act(() => {
      result.current.sendUndo();
    });
    await settled(result);
    expect(result.current.errorCode).toBe(code);
  });

  it('keeps a hit queued behind a failed undo', async () => {
    respond = (call) => (call.url === UNDO_URL ? serverError() : created(call));
    const { result } = render();
    act(() => {
      result.current.sendUndo();
      result.current.sendHit(T20);
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([UNDO_URL, THROWS_URL]);
    expect(result.current.error).toBeNull();
  });
});

describe('useMatch review', () => {
  const pendingThrow = reviewedThrow('t_1', {
    status: 'pending',
    scoring: 'waiting',
    review: { reason: 'manual', flaggedBy: 'player', candidates: [], resolved: null },
  });
  const awaiting = snapshot({ id: MATCH_ID, eventSeq: 5, lastTurnThrows: [pendingThrow], awaitingReview: true });
  const resolved = snapshot({ id: MATCH_ID, eventSeq: 6, lastTurnThrows: [reviewedThrow('t_1')] });

  function reviewOk(state: MatchSnapshot, entry = pendingThrow): Promise<Response> {
    return Promise.resolve(json(200, { throw: entry, events: [], state }));
  }

  function conflict(error: string): Promise<Response> {
    return Promise.resolve(json(409, { error, message: 'any server text' }));
  }

  it('posts a flag and accepts the state from the reply', async () => {
    respond = () => reviewOk(awaiting);
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendFlag('t_1');
    });
    await settled(result);
    expect(calls).toEqual([{ url: FLAG_URL, body: undefined }]);
    expect(result.current.state).toEqual(awaiting);
    expect(result.current.errorCode).toBeNull();
  });

  it('posts a verify with the chosen field and accepts the state from the reply', async () => {
    respond = () => reviewOk(resolved, reviewedThrow('t_1'));
    const { result } = render();
    deliver(awaiting);
    act(() => {
      result.current.sendVerify('t_1', { segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(calls).toEqual([{ url: VERIFY_URL, body: { segment: 5, multiplier: 1 } }]);
    expect(result.current.state).toEqual(resolved);
    expect(result.current.errorCode).toBeNull();
  });

  it('clears an earlier error after a successful verify', async () => {
    respond = (call) => (call.url === THROWS_URL ? serverError() : reviewOk(resolved));
    const { result } = render();
    act(() => {
      result.current.sendHit(T20);
    });
    await settled(result);
    expect(result.current.errorCode).toBe('throw_failed');
    act(() => {
      result.current.sendVerify('t_1', T20);
    });
    await settled(result);
    expect(result.current.error).toBeNull();
  });

  it('reads 409 throw_not_pending on verify as an already resolved dart', async () => {
    respond = () => conflict('throw_not_pending');
    const { result } = render();
    act(() => {
      result.current.sendVerify('t_1', T20);
    });
    await settled(result);
    expect(result.current.errorCode).toBe('throw_already_resolved');
    expect(result.current.error).toBe('Ta rzutka jest już rozstrzygnięta albo cofnięta');
  });

  it.each(['sendVerify', 'sendFlag'] as const)('reads 409 match_locked on %s as the locked match', async (method) => {
    respond = () => conflict('match_locked');
    const { result } = render();
    act(() => {
      if (method === 'sendVerify') {
        result.current.sendVerify('t_1', T20);
      } else {
        result.current.sendFlag('t_1');
      }
    });
    await settled(result);
    expect(result.current.errorCode).toBe('match_locked');
  });

  it.each([
    ['throw_already_pending', 'flag_failed'],
    ['throw_not_flaggable', 'flag_failed'],
  ] as const)('reads 409 %s on flag as a failed flag', async (code, expected) => {
    respond = () => conflict(code);
    const { result } = render();
    act(() => {
      result.current.sendFlag('t_1');
    });
    await settled(result);
    expect(result.current.errorCode).toBe(expected);
    expect(result.current.error).toBe('Nie udało się oznaczyć rzutki do weryfikacji');
  });

  it('reads any other verify error as a failed verify', async () => {
    respond = serverError;
    const { result } = render();
    act(() => {
      result.current.sendVerify('t_1', T20);
    });
    await settled(result);
    expect(result.current.errorCode).toBe('verify_failed');
    expect(result.current.error).toBe('Nie udało się zapisać weryfikacji rzutki');
  });

  it('reads 409 turn_pending on a dart as a turn awaiting review and drops the taps queued behind it', async () => {
    respond = () => conflict('turn_pending');
    const { result } = render();
    act(() => {
      result.current.sendHit(T20);
      result.current.sendHit(T20);
    });
    await settled(result);
    expect(throwCalls()).toHaveLength(1);
    expect(result.current.errorCode).toBe('turn_awaiting_review');
    expect(result.current.error).toBe('Tura czeka na weryfikację rzutki');
    expect(result.current.error).not.toBe('Nie udało się wysłać rzutki');
  });

  it('reads 409 turn_pending on Reszta Miss as a turn awaiting review', async () => {
    respond = () => conflict('turn_pending');
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendRestMiss();
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([REST_MISS_URL]);
    expect(result.current.errorCode).toBe('turn_awaiting_review');
  });

  it('sends no Reszta Miss while a dart waits for review', async () => {
    const { result } = render();
    deliver(awaiting);
    act(() => {
      result.current.sendRestMiss();
    });
    await flushQueue();
    expect(calls).toEqual([]);
  });

  it('sends no Reszta Miss when a dart queued ahead of it became pending', async () => {
    respond = (call) => Promise.resolve(json(201, throwResult(call, awaiting)));
    const { result } = render();
    deliver(initial);
    act(() => {
      result.current.sendHit(T20);
      result.current.sendRestMiss();
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([THROWS_URL]);
  });

  it('clears the achievements when the player flags a dart, but not for a camera flag', () => {
    const { result } = render();
    deliver(initial);
    const ws = FakeWebSocket.instances.at(-1);
    ws?.serverSend({ type: 'achievement', matchId: MATCH_ID, eventSeq: 5, playerId: 'p1', kind: 'first_100', value: 100, previous: null });
    expect(result.current.achievements).toHaveLength(1);
    const cameraThrow = reviewedThrow('t_2', {
      status: 'pending',
      scoring: 'waiting',
      source: 'camera-1',
      confidence: 0.4,
      review: { reason: 'low_confidence', flaggedBy: 'system', candidates: [], resolved: null },
    });
    ws?.serverSend({ type: 'throw_flagged', matchId: MATCH_ID, eventSeq: 6, throw: cameraThrow });
    expect(result.current.achievements).toHaveLength(1);
    ws?.serverSend({ type: 'throw_flagged', matchId: MATCH_ID, eventSeq: 7, throw: pendingThrow });
    expect(result.current.achievements).toHaveLength(0);
  });
});

async function flushQueue(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

describe('useMatch first choice', () => {
  const MATCH_URL = `/api/matches/${MATCH_ID}`;
  const flaggedBySystem: ThrowReview = { reason: 'low_confidence', flaggedBy: 'system', candidates: [], resolved: null };
  const pendingThrow = reviewedThrow('t_1', { source: 'camera-1', status: 'pending', scoring: 'waiting', review: flaggedBySystem });
  const awaiting = snapshot({ id: MATCH_ID, eventSeq: 5, lastTurnThrows: [reviewedThrow('t_0'), pendingThrow], awaitingReview: true });
  const picked = { segment: 12, multiplier: 1 } as const;
  const verifiedThrow = reviewedThrow('t_1', {
    source: 'camera-1',
    value: picked,
    review: { ...flaggedBySystem, resolved: { ...picked, by: 'player', at: '2026-10-15T18:31:00.000Z' } },
  });
  const verifiedState = snapshot({ id: MATCH_ID, eventSeq: 6, lastTurnThrows: [reviewedThrow('t_0'), verifiedThrow] });
  const notice = { throwId: 't_1', dartNumber: 2, label: '12' };

  function conflict(): Promise<Response> {
    return Promise.resolve(json(409, { error: 'throw_not_pending', message: 'any server text' }));
  }

  function verifiedElsewhere(): void {
    FakeWebSocket.instances.at(-1)?.serverSend({ type: 'throw_verified', matchId: MATCH_ID, eventSeq: 6, throw: verifiedThrow });
    deliver(verifiedState);
  }

  it('fetches the match after 409 and shows what was picked when the dart is resolved', async () => {
    respond = (call) => (call.url === MATCH_URL ? Promise.resolve(json(200, verifiedState)) : conflict());
    const { result } = render();
    deliver(awaiting);
    act(() => {
      result.current.sendVerify('t_1', { segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([VERIFY_URL, MATCH_URL]);
    expect(result.current.state).toEqual(verifiedState);
    expect(result.current.resolved).toEqual(notice);
    expect(result.current.error).toBeNull();
    expect(result.current.errorCode).toBeNull();
  });

  it('keeps throw_already_resolved when the fetched state has no such dart', async () => {
    const undone = snapshot({ id: MATCH_ID, eventSeq: 7, lastTurnThrows: [reviewedThrow('t_0')] });
    respond = (call) => (call.url === MATCH_URL ? Promise.resolve(json(200, undone)) : conflict());
    const { result } = render();
    deliver(awaiting);
    act(() => {
      result.current.sendVerify('t_1', { segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(result.current.state).toEqual(undone);
    expect(result.current.resolved).toBeNull();
    expect(result.current.errorCode).toBe('throw_already_resolved');
  });

  it('looks the dart up in the held state when the fetch fails', async () => {
    respond = (call) => (call.url === MATCH_URL ? serverError() : conflict());
    const { result } = render();
    // Stan po wyborze na innym urządzeniu doszedł już socketem, a odpowiedź 409 przyszła po nim.
    deliver(verifiedState);
    act(() => {
      result.current.sendVerify('t_1', { segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(calls.map((call) => call.url)).toEqual([VERIFY_URL, MATCH_URL]);
    expect(result.current.resolved).toEqual(notice);
    expect(result.current.errorCode).toBeNull();
  });

  it('shows a throw_verified sent by another device with the dart number from the state before it', () => {
    const { result } = render();
    deliver(awaiting);
    act(() => {
      verifiedElsewhere();
    });
    expect(result.current.state).toEqual(verifiedState);
    expect(result.current.resolved).toEqual(notice);
  });

  it('shows nothing for its own verify when the 200 comes before throw_verified', async () => {
    respond = () => Promise.resolve(json(200, { throw: verifiedThrow, events: [], state: verifiedState }));
    const { result } = render();
    deliver(awaiting);
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    await settled(result);
    act(() => {
      verifiedElsewhere();
    });
    expect(result.current.resolved).toBeNull();
  });

  it('shows nothing for its own verify when throw_verified comes before the 200', async () => {
    let reply: (response: Response) => void = () => undefined;
    respond = () => new Promise((resolve) => (reply = resolve));
    const { result } = render();
    deliver(awaiting);
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => {
      verifiedElsewhere();
    });
    expect(result.current.resolved).toBeNull();
    act(() => {
      reply(json(200, { throw: verifiedThrow, events: [], state: verifiedState }));
    });
    await settled(result);
    expect(result.current.resolved).toBeNull();
  });

  it('shows a dart re-flagged after its own verify and then verified elsewhere', async () => {
    respond = () => Promise.resolve(json(200, { throw: verifiedThrow, events: [], state: verifiedState }));
    const { result } = render();
    deliver(awaiting);
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    await settled(result);
    const reflagged = snapshot({ id: MATCH_ID, eventSeq: 7, lastTurnThrows: [reviewedThrow('t_0'), pendingThrow], awaitingReview: true });
    act(() => {
      FakeWebSocket.instances.at(-1)?.serverSend({ type: 'throw_flagged', matchId: MATCH_ID, eventSeq: 7, throw: pendingThrow });
      deliver(reflagged);
      FakeWebSocket.instances.at(-1)?.serverSend({ type: 'throw_verified', matchId: MATCH_ID, eventSeq: 8, throw: verifiedThrow });
    });
    expect(result.current.resolved).toEqual(notice);
  });

  it('clears the notice after RESOLVED_NOTICE_MS', () => {
    vi.useFakeTimers();
    try {
      const { result } = render();
      deliver(awaiting);
      act(() => {
        verifiedElsewhere();
      });
      expect(result.current.resolved).toEqual(notice);
      act(() => {
        vi.advanceTimersByTime(RESOLVED_NOTICE_MS - 1);
      });
      expect(result.current.resolved).toEqual(notice);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current.resolved).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
