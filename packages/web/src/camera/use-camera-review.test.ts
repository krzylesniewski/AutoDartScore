import type { LiveMessage, MatchSnapshot, ReviewedThrow, ThrowReview } from '@autoscore/schema';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_STORAGE_KEY, UNAUTHORIZED_EVENT } from '../api/session';
import { MATCH_NOT_FOUND_CLOSE_CODE, RECONNECT_DELAY_MS, UNAUTHORIZED_CLOSE_CODE } from '../api/use-match';
import { RESOLVED_NOTICE_MS } from '../game/resolved-notice';
import { reviewedThrow, snapshot } from '../test/snapshots';
import { useCameraReview, type CameraReview } from './use-camera-review';

const MATCH_ID = 'm_42';
const CAMERA_TOKEN = 'cam.telefon';
const APP_TOKEN = 'v2.aplikacja';
const MATCH_URL = `/api/matches/${MATCH_ID}`;
const VERIFY_URL = `/api/matches/${MATCH_ID}/throws/t_1/verify`;

class FakeWebSocket extends EventTarget {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  closed = false;
  sent: string[] = [];

  constructor(url: string) {
    super();
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  serverOpen(): void {
    act(() => {
      this.dispatchEvent(new Event('open'));
    });
  }

  serverSend(message: LiveMessage): void {
    act(() => {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
    });
  }

  serverClose(code: number): void {
    act(() => {
      this.dispatchEvent(new CloseEvent('close', { code }));
    });
  }
}

interface Call {
  readonly url: string;
  readonly body: unknown;
  readonly authorization: string | null;
}

let calls: Call[];
let respond: (call: Call) => Promise<Response>;
let loggedOut: number;
const countLogout = () => {
  loggedOut += 1;
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const call = {
    url,
    body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    authorization: new Headers(init.headers).get('authorization'),
  };
  calls.push(call);
  return respond(call);
}

const flaggedBySystem: ThrowReview = { reason: 'low_confidence', flaggedBy: 'system', candidates: [], resolved: null };
const pendingThrow = reviewedThrow('t_1', { source: 'camera-1', status: 'pending', scoring: 'waiting', review: flaggedBySystem });
const awaiting = snapshot({ id: MATCH_ID, eventSeq: 5, lastTurnThrows: [reviewedThrow('t_0'), pendingThrow], awaitingReview: true });
const picked = { segment: 12, multiplier: 1 } as const;
const verifiedThrow: ReviewedThrow = reviewedThrow('t_1', {
  source: 'camera-1',
  value: picked,
  review: { ...flaggedBySystem, resolved: { ...picked, by: 'player', at: '2026-10-15T18:31:00.000Z' } },
});
const verifiedState = snapshot({ id: MATCH_ID, eventSeq: 6, lastTurnThrows: [reviewedThrow('t_0'), verifiedThrow] });
const notice = { throwId: 't_1', dartNumber: 2, label: '12' };

function conflict(): Promise<Response> {
  return Promise.resolve(json(409, { error: 'throw_not_pending', message: 'any server text' }));
}

function verifiedOk(): Promise<Response> {
  return Promise.resolve(json(200, { throw: verifiedThrow, events: [], state: verifiedState }));
}

function socket(): FakeWebSocket {
  const last = FakeWebSocket.instances.at(-1);
  if (!last) {
    throw new Error('no socket');
  }
  return last;
}

function deliver(state: MatchSnapshot, ws: FakeWebSocket = socket()): void {
  ws.serverSend({ type: 'state_updated', matchId: state.id, eventSeq: state.eventSeq, state });
}

function verifiedElsewhere(): void {
  socket().serverSend({ type: 'throw_verified', matchId: MATCH_ID, eventSeq: 6, throw: verifiedThrow });
  deliver(verifiedState);
}

function render(matchId: string | null = MATCH_ID) {
  return renderHook((props: { matchId: string | null }) => useCameraReview({ matchId: props.matchId, token: CAMERA_TOKEN }), {
    initialProps: { matchId },
  });
}

function connected(): { readonly current: CameraReview } {
  const { result } = render();
  socket().serverOpen();
  deliver(awaiting);
  return result;
}

async function settled(result: { readonly current: CameraReview }): Promise<void> {
  await waitFor(() => expect(result.current.busy).toBe(false));
}

beforeEach(() => {
  FakeWebSocket.instances = [];
  calls = [];
  respond = verifiedOk;
  loggedOut = 0;
  localStorage.setItem(TOKEN_STORAGE_KEY, APP_TOKEN);
  window.addEventListener(UNAUTHORIZED_EVENT, countLogout);
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('fetch', vi.fn(fakeFetch));
});

afterEach(() => {
  window.removeEventListener(UNAUTHORIZED_EVENT, countLogout);
  localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useCameraReview socket', () => {
  it('opens no socket without a match', () => {
    const { result } = render(null);
    expect(FakeWebSocket.instances).toEqual([]);
    expect(result.current.state).toBeNull();
    expect(result.current.connection).toBe('closed');
  });

  it('subscribes to the match and sends the camera token, never the app token', () => {
    const { result } = render();
    expect(socket().url).toBe(`ws://${location.host}/api/matches/${MATCH_ID}/live`);
    socket().serverOpen();
    expect(socket().sent).toEqual([JSON.stringify({ type: 'auth', token: CAMERA_TOKEN })]);
    expect(socket().sent.join()).not.toContain(APP_TOKEN);
    expect(result.current.connection).toBe('open');
    deliver(awaiting);
    expect(result.current.state).toEqual(awaiting);
  });

  it('ignores a state with an older eventSeq', () => {
    const result = connected();
    deliver(verifiedState);
    deliver(awaiting);
    expect(result.current.state).toEqual(verifiedState);
  });

  it('switches the socket and clears the state on a match change', () => {
    const { result, rerender } = render();
    const first = socket();
    first.serverOpen();
    deliver(awaiting, first);
    rerender({ matchId: 'm_43' });
    expect(first.closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(socket().url).toBe(`ws://${location.host}/api/matches/m_43/live`);
    expect(result.current.state).toBeNull();
    rerender({ matchId: null });
    expect(socket().closed).toBe(true);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('reconnects after a normal close', () => {
    vi.useFakeTimers();
    const result = connected();
    socket().serverClose(1006);
    expect(result.current.connection).toBe('closed');
    expect(result.current.state).toEqual(awaiting);
    act(() => {
      vi.advanceTimersByTime(RECONNECT_DELAY_MS);
    });
    expect(FakeWebSocket.instances).toHaveLength(2);
    expect(loggedOut).toBe(0);
  });

  it.each([UNAUTHORIZED_CLOSE_CODE, MATCH_NOT_FOUND_CLOSE_CODE])('clears the state and stays closed after %i without a logout', (code) => {
    vi.useFakeTimers();
    const result = connected();
    socket().serverClose(code);
    expect(result.current.state).toBeNull();
    act(() => {
      vi.advanceTimersByTime(RECONNECT_DELAY_MS * 5);
    });
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(loggedOut).toBe(0);
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(APP_TOKEN);
  });
});

describe('useCameraReview verify', () => {
  it('posts the verify with the camera token and accepts the reply state', async () => {
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    expect(result.current.busy).toBe(true);
    await settled(result);
    expect(calls).toEqual([{ url: VERIFY_URL, body: picked, authorization: `Bearer ${CAMERA_TOKEN}` }]);
    expect(result.current.state).toEqual(verifiedState);
    expect(result.current.error).toBeNull();
  });

  it('sends verifies one after another', async () => {
    let reply: (response: Response) => void = () => undefined;
    respond = () => new Promise((resolve) => (reply = resolve));
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', picked);
      result.current.sendVerify('t_1', picked);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => {
      reply(json(200, { throw: verifiedThrow, events: [], state: verifiedState }));
    });
    await waitFor(() => expect(calls).toHaveLength(2));
    act(() => {
      reply(json(200, { throw: verifiedThrow, events: [], state: verifiedState }));
    });
    await settled(result);
  });

  it.each([
    [403, 'camera_forbidden'],
    [500, 'internal_error'],
  ])('reads %i as a failed verify', async (status, error) => {
    respond = () => Promise.resolve(json(status, { error, message: 'any server text' }));
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    await settled(result);
    expect(result.current.error).toBe('Nie udało się zapisać weryfikacji rzutki');
    expect(loggedOut).toBe(0);
  });

  it('fetches the match with the camera token after 409 and shows what was picked', async () => {
    respond = (call) => (call.url === MATCH_URL ? Promise.resolve(json(200, verifiedState)) : conflict());
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', { segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(calls.map((call) => [call.url, call.authorization])).toEqual([
      [VERIFY_URL, `Bearer ${CAMERA_TOKEN}`],
      [MATCH_URL, `Bearer ${CAMERA_TOKEN}`],
    ]);
    expect(result.current.state).toEqual(verifiedState);
    expect(result.current.resolved).toEqual(notice);
    expect(result.current.error).toBeNull();
  });

  it('keeps throw_already_resolved when the fetched state has no such dart', async () => {
    const undone = snapshot({ id: MATCH_ID, eventSeq: 7, lastTurnThrows: [reviewedThrow('t_0')] });
    respond = (call) => (call.url === MATCH_URL ? Promise.resolve(json(200, undone)) : conflict());
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', { segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(result.current.state).toEqual(undone);
    expect(result.current.resolved).toBeNull();
    expect(result.current.error).toBe('Ta rzutka jest już rozstrzygnięta albo cofnięta');
  });

  it('looks the dart up in the held state when the fetch fails', async () => {
    respond = (call) => (call.url === MATCH_URL ? Promise.resolve(json(500, { error: 'internal_error', message: 'x' })) : conflict());
    const { result } = render();
    socket().serverOpen();
    deliver(verifiedState);
    act(() => {
      result.current.sendVerify('t_1', { segment: 5, multiplier: 1 });
    });
    await settled(result);
    expect(result.current.resolved).toEqual(notice);
    expect(result.current.error).toBeNull();
  });
});

describe('useCameraReview first choice', () => {
  it('shows a throw_verified sent by another device', () => {
    const result = connected();
    act(() => {
      verifiedElsewhere();
    });
    expect(result.current.resolved).toEqual(notice);
  });

  it('shows nothing for its own verify when the 200 comes first', async () => {
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    await settled(result);
    act(() => {
      verifiedElsewhere();
    });
    expect(result.current.resolved).toBeNull();
  });

  it('shows nothing for its own verify when throw_verified comes first', async () => {
    let reply: (response: Response) => void = () => undefined;
    respond = () => new Promise((resolve) => (reply = resolve));
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    await waitFor(() => expect(calls).toHaveLength(1));
    act(() => {
      verifiedElsewhere();
    });
    act(() => {
      reply(json(200, { throw: verifiedThrow, events: [], state: verifiedState }));
    });
    await settled(result);
    expect(result.current.resolved).toBeNull();
  });

  it('shows a dart re-flagged after its own verify and then verified elsewhere', async () => {
    const result = connected();
    act(() => {
      result.current.sendVerify('t_1', picked);
    });
    await settled(result);
    act(() => {
      socket().serverSend({ type: 'throw_flagged', matchId: MATCH_ID, eventSeq: 7, throw: pendingThrow });
      deliver({ ...awaiting, eventSeq: 7 });
      socket().serverSend({ type: 'throw_verified', matchId: MATCH_ID, eventSeq: 8, throw: verifiedThrow });
    });
    expect(result.current.resolved).toEqual(notice);
  });

  it('clears the notice after RESOLVED_NOTICE_MS and on a match change', () => {
    vi.useFakeTimers();
    const { result, rerender } = render();
    socket().serverOpen();
    deliver(awaiting);
    act(() => {
      verifiedElsewhere();
    });
    act(() => {
      vi.advanceTimersByTime(RESOLVED_NOTICE_MS);
    });
    expect(result.current.resolved).toBeNull();
    act(() => {
      verifiedElsewhere();
    });
    expect(result.current.resolved).toEqual(notice);
    rerender({ matchId: 'm_43' });
    expect(result.current.resolved).toBeNull();
  });
});
