import { HitEvent, type LiveMessage, type MatchSnapshot, type ReviewedThrow } from '@autoscore/schema';
import { LiveAuthMessage } from '@autoscore/schema';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  casual,
  checkoutHistory,
  checkoutPractice,
  checkoutSession,
  legTurn,
  player,
  reviewedThrow,
  snapshot,
  finisherPractice,
  finisherSession,
  sniperPractice,
  sniperSession,
  matchLeg,
  matchLegs,
  summary,
  summaryPlayer,
} from '../test/snapshots';
import { ACHIEVEMENT_DURATION_MS } from '../api/use-match';
import { GameScreen } from './GameScreen';

const MATCH_ID = 'm_42';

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

// jsdom nie implementuje play(), pause() ani load(), więc każdy test dostaje atrapę Audio.
class FakeAudio {
  static created: string[] = [];
  static played: string[] = [];
  static loaded: string[] = [];
  static playResult: () => Promise<void> = () => Promise.resolve();
  static instances: FakeAudio[] = [];
  readonly src: string;
  currentTime = 0;
  preload = '';
  private readonly listeners: { type: string; listener: () => void }[] = [];

  constructor(src: string) {
    this.src = src;
    FakeAudio.created.push(src);
    FakeAudio.instances.push(this);
  }

  // Koniec nagrania nie przychodzi sam, więc test wywołuje go, żeby speaker zagrał następną część.
  static end(src: string): void {
    for (const audio of FakeAudio.instances.filter((instance) => instance.src === src)) {
      for (const { type, listener } of audio.listeners) {
        if (type === 'ended') {
          listener();
        }
      }
    }
  }

  play(): Promise<void> {
    FakeAudio.played.push(this.src);
    return FakeAudio.playResult();
  }

  pause(): void {}

  load(): void {
    FakeAudio.loaded.push(this.src);
  }

  addEventListener(type: string, listener: () => void): void {
    this.listeners.push({ type, listener });
  }
}

interface Call {
  readonly url: string;
  readonly body: unknown;
}

let calls: Call[];
let respond: (call: Call) => Promise<Response>;
// GET .../summary idzie osobno, żeby asercje na calls dotyczyły tylko komend.
let summaryCalls: string[];
let respondSummary: (url: string) => Promise<Response>;
// GET .../legs też osobno: podsumowanie meczu 1v1 pobiera historię legów.
let legsCalls: string[];
// GET /players/:id/frequent-hits też osobno, z tego samego powodu.
let frequentCalls: string[];
let respondFrequent: (playerId: string) => Promise<Response>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const initial = snapshot({
  id: MATCH_ID,
  eventSeq: 4,
  currentPlayerId: 'p2',
  players: [player('p1', 'Anna', { remaining: 501, legsWon: 0 }), player('p2', 'Bartek', { remaining: 437, legsWon: 0 })],
});

function throwResult(call: Call, state: MatchSnapshot) {
  const hit = HitEvent.parse(call.body);
  return { throw: { ...hit, id: `t_${hit.sequence}`, receivedAt: hit.detectedAt }, events: [], state };
}

function socket(): FakeWebSocket {
  const last = FakeWebSocket.instances.at(-1);
  if (!last) {
    throw new Error('no socket');
  }
  return last;
}

function connect(state: MatchSnapshot = initial): FakeWebSocket {
  render(<GameScreen matchId={MATCH_ID} />);
  const ws = socket();
  ws.serverOpen();
  ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: state.eventSeq, state });
  return ws;
}

function openedFromHistory(): void {
  sessionStorage.setItem('autoscore.matchReturn', '#/history');
}

function linkTargets(name: string): (string | null)[] {
  return screen.getAllByRole('link', { name }).map((link) => link.getAttribute('href'));
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function tap(name: string): void {
  fireEvent.click(screen.getByRole('button', { name }));
}

beforeEach(() => {
  FakeWebSocket.instances = [];
  calls = [];
  summaryCalls = [];
  legsCalls = [];
  frequentCalls = [];
  respond = (call) => Promise.resolve(json(201, throwResult(call, initial)));
  respondSummary = () => Promise.resolve(json(200, summary({ matchId: MATCH_ID, eventSeq: initial.eventSeq })));
  respondFrequent = (playerId) => Promise.resolve(json(200, { playerId, hits: [] }));
  FakeAudio.created = [];
  FakeAudio.played = [];
  FakeAudio.loaded = [];
  FakeAudio.instances = [];
  FakeAudio.playResult = () => Promise.resolve();
  vi.stubGlobal('WebSocket', FakeWebSocket);
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url.endsWith('/summary')) {
        summaryCalls.push(url);
        return respondSummary(url);
      }
      if (url.endsWith('/legs')) {
        legsCalls.push(url);
        return json(200, matchLegs([matchLeg()], { matchId: MATCH_ID, eventSeq: initial.eventSeq }));
      }
      const frequent = /\/players\/([^/]+)\/frequent-hits$/.exec(url);
      if (frequent) {
        const playerId = decodeURIComponent(frequent[1] ?? '');
        frequentCalls.push(playerId);
        return respondFrequent(playerId);
      }
      const call = { url, body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined };
      calls.push(call);
      return respond(call);
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe('GameScreen', () => {
  it('opens the live socket through the proxy', () => {
    render(<GameScreen matchId={MATCH_ID} />);
    expect(socket().url).toBe(`ws://${location.host}/api/matches/${MATCH_ID}/live`);
  });

  it('renders names and each remaining score once from the first state_updated', () => {
    connect({ ...initial, currentDarts: [{ segment: 20, multiplier: 3 }] });
    const scoreboard = within(screen.getByRole('region', { name: 'Wyniki' }));
    expect(scoreboard.getByText('Anna')).toBeTruthy();
    expect(scoreboard.getByText('Bartek')).toBeTruthy();
    expect(scoreboard.getAllByText('501')).toHaveLength(1);
    expect(screen.getAllByText('437')).toHaveLength(1);
  });

  it('posts a keypad tap as a HitEvent', async () => {
    connect();
    tap('T');
    tap('20');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const [call] = calls;
    expect(call?.url).toBe(`/api/matches/${MATCH_ID}/throws`);
    const parsed = HitEvent.safeParse(call?.body);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({ matchId: MATCH_ID, source: 'keypad', segment: 20, multiplier: 3, confidence: 1 });
  });

  it('sends two quick taps one after another in tap order', async () => {
    const pending: (() => void)[] = [];
    respond = (call) => new Promise((resolve) => pending.push(() => resolve(json(201, throwResult(call, initial)))));
    connect();
    tap('20');
    tap('5');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(true);
    pending.shift()?.();
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    pending.shift()?.();

    const hits = calls.map((call) => HitEvent.parse(call.body));
    expect(hits.map((hit) => hit.segment)).toEqual([20, 5]);
    expect(hits.map((hit) => hit.sequence)).toEqual([0, 1]);
    expect(hits[0]?.eventId).not.toBe(hits[1]?.eventId);
    await vi.waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(false));
  });

  it('posts Cofnij to the undo endpoint', async () => {
    respond = () => Promise.resolve(json(200, { undoneThrowId: 't1', state: { ...initial, eventSeq: 5 } }));
    connect();
    tap('Cofnij');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 4 } });
  });

  it('shows Nie ma czego cofnąć on 409 nothing_to_undo', async () => {
    respond = () => Promise.resolve(json(409, { error: 'nothing_to_undo', message: 'Match has no throw to undo' }));
    connect();
    tap('Cofnij');
    expect(await screen.findByText('Nie ma czego cofnąć')).toBeTruthy();
  });

  it('shows a failed throw', async () => {
    respond = () => Promise.resolve(json(409, { error: 'match_finished', message: 'Match is finished' }));
    connect();
    tap('Miss');
    expect(await screen.findByText('Nie udało się wysłać rzutki')).toBeTruthy();
  });

  it('drops the taps queued behind a failed throw and keeps the error', async () => {
    const pending: (() => void)[] = [];
    respond = (call) =>
      calls.length === 1
        ? new Promise((resolve) => pending.push(() => resolve(json(500, { error: 'internal_error', message: 'Internal error' }))))
        : Promise.resolve(json(201, throwResult(call, initial)));
    connect();
    tap('20');
    tap('5');
    tap('1');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(true);
    act(() => {
      pending.shift()?.();
    });
    await vi.waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(false));
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`/api/matches/${MATCH_ID}/throws`);
    expect(screen.getByText('Nie udało się wysłać rzutki')).toBeTruthy();
  });

  it('shows a bust banner for 2500 ms', () => {
    vi.useFakeTimers();
    const ws = connect();
    const darts = [{ segment: 20, multiplier: 3 }] as const;
    ws.serverSend({
      type: 'bust',
      matchId: MATCH_ID,
      eventSeq: 5,
      playerId: 'p2',
      legIndex: 0,
      turnIndex: 3,
      darts: [...darts],
      remaining: 40,
    });
    const status = screen.getByRole('status');
    expect(within(status).getByText('Bust')).toBeTruthy();
    expect(within(status).getByText('Bartek')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(2499);
    });
    expect(within(status).queryByText('Bust')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(within(status).queryByText('Bust')).toBeNull();
  });

  it('ignores a state_updated with a lower eventSeq', () => {
    const ws = connect();
    const older = {
      ...initial,
      eventSeq: 3,
      players: [player('p1', 'Anna', { remaining: 333, legsWon: 0 }), player('p2', 'Bartek', { remaining: 437, legsWon: 0 })],
    };
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: 3, state: older });
    expect(screen.queryByText('333')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Wyniki' })).getByText('501')).toBeTruthy();
  });

  it('shows Nie znaleziono gry on close code 4404 and stops', () => {
    vi.useFakeTimers();
    render(<GameScreen matchId={MATCH_ID} />);
    socket().serverClose(4404);
    expect(screen.getByText('Nie znaleziono gry')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Nowa gra' }).getAttribute('href')).toBe('#/');
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('reconnects after a dropped connection', () => {
    vi.useFakeTimers();
    const ws = connect();
    ws.serverClose(1006);
    expect(screen.getByText('Brak połączenia z serwerem. Łączę ponownie…')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '20' }).disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('announces the lost connection as an alert', () => {
    vi.useFakeTimers();
    const ws = connect();
    ws.serverClose(1006);
    expect(screen.getByRole('alert').textContent).toBe('Brak połączenia z serwerem. Łączę ponownie…');
  });

  it('pins the connection notice and the keypad in one bottom dock', () => {
    vi.useFakeTimers();
    const ws = connect();
    ws.serverClose(1006);
    const dock = screen.getByRole('region', { name: 'Klawiatura rzutek' }).parentElement;
    expect(dock?.contains(screen.getByText('Brak połączenia z serwerem. Łączę ponownie…'))).toBe(true);
  });

  it('shows the bust banner outside the dock', () => {
    vi.useFakeTimers();
    const ws = connect();
    ws.serverSend({
      type: 'bust',
      matchId: MATCH_ID,
      eventSeq: 5,
      playerId: 'p2',
      legIndex: 0,
      turnIndex: 3,
      darts: [{ segment: 20, multiplier: 3 }],
      remaining: 40,
    });
    const status = screen.getByRole('status');
    const dock = screen.getByRole('region', { name: 'Klawiatura rzutek' }).parentElement;
    expect(within(status).getByText('Bust')).toBeTruthy();
    expect(dock?.contains(status)).toBe(false);
  });

  it('closes the socket on unmount and never reconnects', () => {
    vi.useFakeTimers();
    const { unmount } = render(<GameScreen matchId={MATCH_ID} />);
    const ws = socket();
    unmount();
    expect(ws.closed).toBe(true);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it('shows the last turn dimmed after it closes', () => {
    const ws = connect();
    const darts = [
      { segment: 20, multiplier: 3 },
      { segment: 20, multiplier: 3 },
      { segment: 20, multiplier: 3 },
    ] as const;
    ws.serverSend({
      type: 'turn_completed',
      matchId: MATCH_ID,
      eventSeq: 7,
      playerId: 'p2',
      legIndex: 0,
      turnIndex: 1,
      darts: [...darts],
      total: 180,
      remaining: 257,
    });
    ws.serverSend({
      type: 'state_updated',
      matchId: MATCH_ID,
      eventSeq: 7,
      state: {
        ...initial,
        eventSeq: 7,
        currentPlayerId: 'p1',
        players: [player('p1', 'Anna', { remaining: 501, legsWon: 0 }), player('p2', 'Bartek', { remaining: 257, legsWon: 0 })],
      },
    });
    expect(screen.getAllByText('T20')).toHaveLength(3);
    expect(screen.getByText('180')).toBeTruthy();
  });

  it('shows the result once the match is over', () => {
    connect({
      ...initial,
      finished: true,
      status: 'finished',
      currentPlayerId: null,
      winnerId: 'p2',
      players: [player('p1', 'Anna', { remaining: 501, legsWon: 1 }), player('p2', 'Bartek', { remaining: 0, legsWon: 2 })],
    });
    expect(screen.getByText('Mecz zakończony')).toBeTruthy();
    expect(screen.getByText('Bartek wygrywa')).toBeTruthy();
    expect(screen.getByText('2 : 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '20' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Porzuć mecz' })).toBeNull();
    expect(screen.getByText('Mecz zakończony')).toBeTruthy();
  });

  it('brings the game screen back after Cofnij on the match end view', async () => {
    respond = () => Promise.resolve(json(200, { undoneThrowId: 't9', state: { ...initial, eventSeq: 5 } }));
    connect({
      ...initial,
      finished: true,
      status: 'finished',
      currentPlayerId: null,
      winnerId: 'p2',
      players: [player('p1', 'Anna', { remaining: 501, legsWon: 1 }), player('p2', 'Bartek', { remaining: 0, legsWon: 2 })],
    });
    tap('Cofnij');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 4 } });
    expect(legsCalls).toEqual([`/api/matches/${MATCH_ID}/legs`]);
    expect(await screen.findByRole('region', { name: 'Klawiatura rzutek' })).toBeTruthy();
    expect(screen.queryByText('Mecz zakończony')).toBeNull();
  });

  const finishedCasualGame = casual(['Anna', 'Bartek', 'Celina'], {
    id: MATCH_ID,
    eventSeq: 4,
    finished: true,
    currentPlayerId: null,
    placements: [
      { playerId: 'p2', place: 1 },
      { playerId: 'p1', place: 2 },
      { playerId: 'p3', place: 3 },
    ],
  });

  it('shows the casual end view without Rewanż in a finished casual game', () => {
    connect(finishedCasualGame);
    expect(screen.getByRole('heading', { name: 'Zabawa zakończona · ranking miejsc' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect(screen.queryByText('Koniec meczu')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rewanż' })).toBeNull();
  });

  it('brings the game screen back after Cofnij on the casual end view', async () => {
    respond = () =>
      Promise.resolve(
        json(200, {
          undoneThrowId: 't4',
          state: { ...finishedCasualGame, eventSeq: 5, finished: false, status: 'in_progress', currentPlayerId: 'p3', placements: [] },
        }),
      );
    connect(finishedCasualGame);
    tap('Cofnij');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 4 } });
    expect(legsCalls).toEqual([]);
    expect(await screen.findByRole('region', { name: 'Klawiatura rzutek' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Zabawa zakończona · ranking miejsc' })).toBeNull();
  });

  const finishedSolo = snapshot({
    id: MATCH_ID,
    type: 'practice',
    practiceMode: 'solo_501',
    legsToWin: null,
    eventSeq: 4,
    finished: true,
    currentPlayerId: null,
    winnerId: 'p1',
    players: [player('p1', 'Anna', { remaining: 0 })],
  });

  it('keeps the summary panel without Rewanż in a finished Solo 501', () => {
    connect(finishedSolo);
    expect(screen.getByText('Koniec meczu')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rewanż' })).toBeNull();
  });

  const finishedMatch: MatchSnapshot = { ...initial, finished: true, status: 'finished', currentPlayerId: null, winnerId: 'p2' };

  it.each([
    ['1v1', finishedMatch],
    ['casual game', finishedCasualGame],
    ['Solo 501', finishedSolo],
  ])('links Zamknij of a finished %s to the history it was opened from', (_name, state) => {
    openedFromHistory();
    connect(state);
    expect(linkTargets('Zamknij')).toEqual(['#/history']);
  });

  it('links Zapisz i wyjdź of a finished 1v1 to the history it was opened from', () => {
    openedFromHistory();
    connect(finishedMatch);
    expect(linkTargets('Zapisz i wyjdź')).toEqual(['#/history']);
    expect(linkTargets('Nowy mecz')).toEqual(['#/']);
  });

  it('links Zamknij and Zapisz i wyjdź of a finished 1v1 to the start screen without a remembered screen', () => {
    connect(finishedMatch);
    expect(linkTargets('Zamknij')).toEqual(['#/']);
    expect(linkTargets('Zapisz i wyjdź')).toEqual(['#/']);
  });
});

describe('keyboard shortcuts and checkout entry', () => {
  // Bartkowi zostaje 40, więc podpowiedź to D20.
  const onForty: MatchSnapshot = {
    ...initial,
    players: [player('p1', 'Anna', { remaining: 501, legsWon: 0 }), player('p2', 'Bartek', { remaining: 40, legsWon: 0 })],
  };

  function posted() {
    return calls.map((call) => {
      const { segment, multiplier } = HitEvent.parse(call.body);
      return { url: call.url, segment, multiplier };
    });
  }

  it('posts the first route dart on Enter', async () => {
    connect(onForty);
    fireEvent.keyDown(window, { key: 'Enter' });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 20, multiplier: 2 }]);
    expect(HitEvent.parse(calls[0]?.body)).toMatchObject({ matchId: MATCH_ID, source: 'keypad', confidence: 1 });
  });

  it('hides the checkout card and ignores Enter when hints are turned off in settings', async () => {
    localStorage.setItem('autoscore.checkoutHints', 'off');
    try {
      connect(onForty);
      expect(screen.queryByRole('button', { name: /Zamknięcie/ })).toBeNull();
      fireEvent.keyDown(window, { key: 'Enter' });
      await flush();
      expect(calls).toHaveLength(0);
      fireEvent.keyDown(window, { key: ' ' });
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 0, multiplier: 0 }]);
    } finally {
      localStorage.removeItem('autoscore.checkoutHints');
    }
  });

  it('posts the first route dart on a click on the checkout panel', async () => {
    connect(onForty);
    fireEvent.click(screen.getByRole('button', { name: /Zamknięcie/ }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 20, multiplier: 2 }]);
  });

  it('posts no second stale dart while the first is in flight', async () => {
    const pending: (() => void)[] = [];
    respond = (call) => new Promise((resolve) => pending.push(() => resolve(json(201, throwResult(call, onForty)))));
    connect(onForty);
    fireEvent.click(screen.getByRole('button', { name: /Zamknięcie/ }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: /Zamknięcie/ }));
    fireEvent.keyDown(window, { key: 'Enter' });
    pending.shift()?.();
    await flush();
    await flush();
    expect(calls).toHaveLength(1);
  });

  it('posts Backspace to the undo endpoint', async () => {
    respond = () => Promise.resolve(json(200, { undoneThrowId: 't1', state: { ...initial, eventSeq: 5 } }));
    connect();
    fireEvent.keyDown(window, { key: 'Backspace' });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 4 } });
  });

  it('posts a Space as a Miss', async () => {
    connect();
    fireEvent.keyDown(window, { key: ' ' });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 0, multiplier: 0 }]);
  });

  it('posts nothing for keys typed in the abandon dialog', async () => {
    connect({ ...onForty, legIndex: 1 });
    tap('Porzuć mecz');
    const reason = within(screen.getByRole('dialog')).getByRole('textbox', { name: 'Powód (opcjonalnie)' });
    reason.focus();
    fireEvent.change(reason, { target: { value: 'koniec prądu' } });
    for (const key of [' ', 'b', '3', 'Enter', 'Backspace']) {
      fireEvent.keyDown(reason, { key });
    }
    fireEvent.keyDown(window, { key: ' ' });
    await flush();
    expect(calls).toEqual([]);
  });

  describe.each(['Głos', 'Menu gry', 'Tury'])('with focus on %s', (name) => {
    it('leaves Space to the control', async () => {
      connect(onForty);
      const control = screen.getByRole('button', { name });
      control.focus();
      expect(fireEvent.keyDown(control, { key: ' ' })).toBe(true);
      expect(fireEvent.keyUp(control, { key: ' ' })).toBe(true);
      await flush();
      expect(calls).toEqual([]);
    });

    it('leaves Enter to the control', async () => {
      connect(onForty);
      const control = screen.getByRole('button', { name });
      control.focus();
      expect(fireEvent.keyDown(control, { key: 'Enter' })).toBe(true);
      await flush();
      expect(calls).toEqual([]);
    });
  });

  it('posts a Miss for Space on the focused key 20', async () => {
    connect(onForty);
    const key = screen.getByRole('button', { name: '20' });
    key.focus();
    expect(fireEvent.keyDown(key, { key: ' ' })).toBe(false);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 0, multiplier: 0 }]);
  });

  it('posts the route dart for Enter on the focused key 20', async () => {
    connect(onForty);
    const key = screen.getByRole('button', { name: '20' });
    key.focus();
    expect(fireEvent.keyDown(key, { key: 'Enter' })).toBe(false);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 20, multiplier: 2 }]);
  });

  it('posts a Miss for Space on the body', async () => {
    connect(onForty);
    expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 0, multiplier: 0 }]);
  });

  it('posts the route dart for Enter on the body', async () => {
    connect(onForty);
    expect(fireEvent.keyDown(document.body, { key: 'Enter' })).toBe(false);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 20, multiplier: 2 }]);
  });

  it('posts T20 for T, 2 and 0 with focus on the voice toggle', async () => {
    connect(onForty);
    const toggle = screen.getByRole('button', { name: 'Głos' });
    toggle.focus();
    for (const key of ['T', '2', '0']) {
      fireEvent.keyDown(toggle, { key });
    }
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(posted()).toEqual([{ url: `/api/matches/${MATCH_ID}/throws`, segment: 20, multiplier: 3 }]);
  });
});

describe('Reszta Miss', () => {
  const restMissUrl = `/api/matches/${MATCH_ID}/rest-miss`;

  // Liczbę brakujących rzutek wylicza serwer, więc klient wysyła jedną komendę niezależnie od stanu tury.
  it.each([0, 1, 2])('posts one rest-miss command with %i darts thrown', async (thrown) => {
    const start: MatchSnapshot = {
      ...initial,
      currentDarts: Array.from({ length: thrown }, () => ({ segment: 20, multiplier: 1 }) as const),
    };
    respond = () =>
      Promise.resolve(json(200, { throws: [], events: [], state: { ...start, eventSeq: 5, currentDarts: [], currentPlayerId: 'p1' } }));
    connect(start);
    tap('Reszta Miss');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await flush();
    expect(calls).toEqual([{ url: restMissUrl, body: { eventId: expect.any(String) as unknown, expectedSeq: 4 } }]);
  });

  it('shows a failed throw after 409 match_finished', async () => {
    respond = () => Promise.resolve(json(409, { error: 'match_finished', message: 'Match is finished' }));
    connect();
    tap('Reszta Miss');
    expect(await screen.findByText('Nie udało się wysłać rzutki')).toBeTruthy();
    await flush();
    expect(calls.map((call) => call.url)).toEqual([restMissUrl]);
  });

  it('is disabled and posts nothing while the connection is not open', async () => {
    const ws = connect();
    ws.serverClose(1006);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Reszta Miss' });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    await flush();
    expect(calls).toHaveLength(0);
  });
});

describe('abandon and resume', () => {
  // Porzucić można dopiero po ukończonym legu.
  const secondLeg: MatchSnapshot = { ...initial, legIndex: 1 };
  const abandonedState: MatchSnapshot = {
    ...secondLeg,
    eventSeq: 5,
    status: 'abandoned',
    abandonment: { playerId: 'p2', reason: null, at: '2026-10-15T19:00:00.000Z' },
  };

  function dialog(): HTMLElement {
    return screen.getByRole('dialog', { name: 'Porzucić mecz?' });
  }

  it('offers Porzuć mecz from the start of the game', () => {
    connect();
    expect(screen.getByRole('button', { name: 'Porzuć mecz' })).toBeTruthy();
  });

  it('opens the dialog with the current player preselected and posts the abandon', async () => {
    respond = () => Promise.resolve(json(200, abandonedState));
    connect(secondLeg);
    tap('Porzuć mecz');
    expect(within(dialog()).getByText('Gra zostanie zapisana jako porzucona. Wznowisz ją z ekranu startowego.')).toBeTruthy();
    expect(within(dialog()).getByRole<HTMLInputElement>('radio', { name: 'Bartek' }).checked).toBe(true);
    expect(within(dialog()).getByRole<HTMLInputElement>('radio', { name: 'Anna' }).checked).toBe(false);

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Porzuć mecz' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/abandon`, body: { playerId: 'p2', expectedSeq: 4 } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Mecz porzucony. Tylko do odczytu.')).toBeTruthy();
  });

  it('sends the chosen player and a typed reason', async () => {
    respond = () => Promise.resolve(json(200, abandonedState));
    connect(secondLeg);
    tap('Porzuć mecz');
    fireEvent.click(within(dialog()).getByRole('radio', { name: 'Anna' }));
    fireEvent.change(within(dialog()).getByRole('textbox', { name: 'Powód (opcjonalnie)' }), { target: { value: ' koniec prądu ' } });
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Porzuć mecz' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ playerId: 'p1', reason: 'koniec prądu', expectedSeq: 4 });
  });

  it('returns the focus to the menu toggle after the dialog opened from the menu closes', () => {
    connect(secondLeg);
    tap('Menu gry');
    tap('Porzuć mecz');
    expect(document.activeElement).toBe(dialog());
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menu gry' }));
  });

  it('closes on Anuluj and on Escape without a request', () => {
    connect(secondLeg);
    tap('Porzuć mecz');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    tap('Porzuć mecz');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('shows an abandoned game read-only and resumes it', async () => {
    respond = () => Promise.resolve(json(200, { ...abandonedState, eventSeq: 6, status: 'in_progress', abandonment: null }));
    connect(abandonedState);
    expect(screen.getByText('Porzucony')).toBeTruthy();
    expect(screen.getByText('Mecz porzucony. Tylko do odczytu.')).toBeTruthy();
    // Link w nagłówku i link obok komunikatu.
    expect(screen.getByRole('link', { name: 'Strona główna' }).getAttribute('href')).toBe('#/');
    expect(screen.getByRole('link', { name: 'Ekran startowy' }).getAttribute('href')).toBe('#/');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '20' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Miss' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Porzuć mecz' })).toBeNull();

    tap('Wznów mecz');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/resume`, body: { expectedSeq: 5 } });
    await vi.waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: '20' }).disabled).toBe(false));
    expect(screen.queryByText('Mecz porzucony. Tylko do odczytu.')).toBeNull();
  });

  it('keeps the abandoned game notice on the start screen when opened from the history', () => {
    openedFromHistory();
    connect(abandonedState);
    expect(linkTargets('Strona główna')).toEqual(['#/']);
    expect(linkTargets('Ekran startowy')).toEqual(['#/']);
    expect(screen.queryByRole('link', { name: 'Zamknij' })).toBeNull();
  });

  it('shows a failed resume', async () => {
    respond = () => Promise.resolve(json(409, { error: 'match_not_abandoned', message: 'Match is not abandoned' }));
    connect(abandonedState);
    tap('Wznów mecz');
    expect(await screen.findByText('Nie udało się wznowić meczu')).toBeTruthy();
  });

  it('shows the summary table of a finished match', async () => {
    const finished = {
      ...initial,
      finished: true,
      status: 'finished' as const,
      currentPlayerId: null,
      winnerId: 'p1',
      players: [player('p1', 'Anna', { remaining: 0, legsWon: 1 }), player('p2', 'Bartek', { remaining: 301, legsWon: 0 })],
    };
    respondSummary = () =>
      Promise.resolve(
        json(
          200,
          summary({
            matchId: MATCH_ID,
            finished: true,
            eventSeq: finished.eventSeq,
            players: [
              summaryPlayer('p1', { dartsThrown: 6, average: 150.5, legsWon: 1 }),
              summaryPlayer('p2', { dartsThrown: 3, average: 0 }),
            ],
            legs: [{ legIndex: 0, winnerId: 'p1', checkout: 121, dartsThrown: 6, averages: [], durationMs: 252_000 }],
          }),
        ),
      );
    connect(finished);
    const table = await screen.findByRole('table', { name: 'Podsumowanie meczu' });
    expect(within(table).getByText('150,50')).toBeTruthy();
    expect(screen.getByText('Leg 1')).toBeTruthy();
    expect(screen.getByText('Anna · 6 rzutek · zamknięcie 121')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(false);
  });

  it('shows the live stats panel under the scoreboard in a 1v1 match', async () => {
    respondSummary = () =>
      Promise.resolve(
        json(
          200,
          summary({
            matchId: MATCH_ID,
            eventSeq: initial.eventSeq,
            players: [summaryPlayer('p1'), summaryPlayer('p2', { dartsThrown: 3, average: 64 })],
          }),
        ),
      );
    connect();
    const panel = screen.getByRole('table', { name: 'Statystyki meczu' });
    expect(screen.getByRole('region', { name: 'Wyniki' }).compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await within(panel).findByText('64,00')).toBeTruthy();
    expect(summaryCalls).toEqual([`/api/matches/${MATCH_ID}/summary`]);
  });

  it('has no stats panel and fetches no summary in a casual game in progress', () => {
    connect(casual(['Anna', 'Bartek', 'Celina'], { id: MATCH_ID, eventSeq: 4, currentPlayerId: 'p1' }));
    expect(within(screen.getByRole('region', { name: 'Wyniki' })).getByText('Celina')).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Statystyki meczu' })).toBeNull();
    expect(summaryCalls).toEqual([]);
  });

  it('keeps the newest summary when an older response arrives later', async () => {
    const pending: ((eventSeq: number, average: number) => void)[] = [];
    respondSummary = () =>
      new Promise((resolve) => {
        pending.push((eventSeq, average) =>
          resolve(
            json(
              200,
              summary({ matchId: MATCH_ID, eventSeq, players: [summaryPlayer('p1', { dartsThrown: 3, average }), summaryPlayer('p2')] }),
            ),
          ),
        );
      });
    const ws = connect();
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: 5, state: { ...initial, eventSeq: 5 } });
    await vi.waitFor(() => expect(summaryCalls).toHaveLength(2));

    const [older, newer] = pending;
    const panel = screen.getByRole('table', { name: 'Statystyki meczu' });
    newer?.(5, 99);
    expect(await within(panel).findByText('99,00')).toBeTruthy();
    older?.(4, 11);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(within(panel).getByText('99,00')).toBeTruthy();
    expect(within(panel).queryByText('11,00')).toBeNull();
  });
});

describe('dart waiting for review', () => {
  const T20 = { segment: 20, multiplier: 3 } as const;
  const S5 = { segment: 5, multiplier: 1 } as const;
  const verifyUrl = `/api/matches/${MATCH_ID}/throws/t_2/verify`;
  const counted = reviewedThrow('t_1', { value: T20 });
  const uncertain = reviewedThrow('t_2', {
    sequence: 1,
    source: 'camera-1',
    confidence: 0.4,
    value: S5,
    status: 'pending',
    scoring: 'waiting',
    review: {
      reason: 'near_wire',
      flaggedBy: 'system',
      candidates: [
        { segment: 5, multiplier: 1, probability: 0.48 },
        { segment: 20, multiplier: 1, probability: 0.31 },
        { segment: 1, multiplier: 1, probability: 0.12 },
      ],
      resolved: null,
    },
  });
  const beforeCamera: MatchSnapshot = { ...initial, eventSeq: 5, currentDarts: [T20], lastTurnThrows: [counted] };
  const awaiting: MatchSnapshot = { ...beforeCamera, eventSeq: 6, lastTurnThrows: [counted, uncertain], awaitingReview: true };
  const resolved: MatchSnapshot = {
    ...beforeCamera,
    eventSeq: 7,
    currentDarts: [T20, S5],
    lastTurnThrows: [counted, { ...uncertain, status: 'confirmed', scoring: 'counted' }],
  };

  function reviewReply(state: MatchSnapshot, entry: ReviewedThrow = uncertain): Promise<Response> {
    return Promise.resolve(json(200, { throw: entry, events: [], state }));
  }

  function connectAwaiting(state: MatchSnapshot = awaiting): FakeWebSocket {
    const ws = connect(beforeCamera);
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: state.eventSeq, state });
    return ws;
  }

  function uncertainWindow(): HTMLElement {
    return screen.getByRole('dialog', { name: 'Lotka 2' });
  }

  function pendingSlot(): HTMLElement {
    return within(screen.getByLabelText('Rzutka 2')).getByRole('button', { name: /do potwierdzenia/ });
  }

  beforeEach(() => {
    respond = () => reviewReply(resolved);
  });

  it('opens the window by itself for a pending dart in state_updated', () => {
    connectAwaiting();
    expect(within(uncertainWindow()).getByText('Kamera widzi 5, ale nie jest pewna. Wybierz właściwe pole.')).toBeTruthy();
    expect(within(uncertainWindow()).getAllByRole('button', { name: /%/ })).toHaveLength(3);
  });

  it('posts verify with the segment and multiplier of a clicked candidate', async () => {
    connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: /^2031%/ }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: verifyUrl, body: { segment: 20, multiplier: 1 } });
    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(screen.queryByText('Tura czeka')).toBeNull());
  });

  it('posts a miss for Pudło lub odbita', async () => {
    connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Pudło lub odbita' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: verifyUrl, body: { segment: 0, multiplier: 0 } });
  });

  it('corrects the dart with the next keypad tap after Inne pole', async () => {
    connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Wpisz na klawiaturze właściwe pole lotki 2.')).toBeTruthy();
    tap('T');
    tap('19');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: verifyUrl, body: { segment: 19, multiplier: 3 } });
    expect(calls.some((call) => call.url.endsWith('/throws'))).toBe(false);
    expect(screen.queryByText('Wpisz na klawiaturze właściwe pole lotki 2.')).toBeNull();
  });

  it('leaves correction mode on Anuluj without a request', async () => {
    connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByText('Wpisz na klawiaturze właściwe pole lotki 2.')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    await flush();
    expect(calls).toEqual([]);
  });

  it('reopens the window from the pending slot after Zamknij', () => {
    connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Zamknij' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(pendingSlot());
    expect(uncertainWindow()).toBeTruthy();
  });

  it('keeps the window closed after Zamknij when an unrelated state arrives', () => {
    const ws = connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Zamknij' }));
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: 7, state: { ...awaiting, eventSeq: 7 } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the window when a newer state no longer has the pending dart', () => {
    const ws = connectAwaiting();
    expect(uncertainWindow()).toBeTruthy();
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: resolved.eventSeq, state: resolved });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Tura czeka')).toBeNull();
  });

  it('shows the already resolved text on 409 throw_not_pending', async () => {
    respond = () => Promise.resolve(json(409, { error: 'throw_not_pending', message: 'Throw does not wait for a review' }));
    connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Pudło lub odbita' }));
    expect(await screen.findByText('Ta rzutka jest już rozstrzygnięta albo cofnięta')).toBeTruthy();
  });

  it('closes the window and shows what another device picked on throw_verified', () => {
    const ws = connectAwaiting();
    expect(uncertainWindow()).toBeTruthy();
    const picked = { segment: 1, multiplier: 1 } as const;
    const verified: ReviewedThrow = {
      ...uncertain,
      value: picked,
      status: 'confirmed',
      scoring: 'counted',
      review: {
        reason: 'near_wire',
        flaggedBy: 'system',
        candidates: uncertain.review?.candidates ?? [],
        resolved: { ...picked, by: 'player', at: '2026-10-15T18:31:00.000Z' },
      },
    };
    ws.serverSend({ type: 'throw_verified', matchId: MATCH_ID, eventSeq: 7, throw: verified });
    ws.serverSend({
      type: 'state_updated',
      matchId: MATCH_ID,
      eventSeq: 7,
      state: { ...resolved, currentDarts: [T20, picked], lastTurnThrows: [counted, verified] },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    const notice = screen.getByText('Lotka 2: wybrano 1 na innym urządzeniu.');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.querySelector('svg')).toBeTruthy();
  });

  it('offers Do weryfikacji only with a flaggable dart', () => {
    connect();
    expect(screen.queryByRole('button', { name: 'Do weryfikacji' })).toBeNull();
  });

  it('flags the picked dart from the menu and opens its window once it is pending', async () => {
    const flagged: ReviewedThrow = {
      ...counted,
      status: 'pending',
      scoring: 'waiting',
      review: { reason: 'manual', flaggedBy: 'player', candidates: [], resolved: null },
    };
    const flaggedState: MatchSnapshot = { ...beforeCamera, eventSeq: 6, currentDarts: [], lastTurnThrows: [flagged], awaitingReview: true };
    respond = () => reviewReply(flaggedState, flagged);
    connect(beforeCamera);
    tap('Do weryfikacji');
    const flagDialog = screen.getByRole('dialog', { name: 'Którą lotkę oznaczyć do weryfikacji?' });
    fireEvent.click(within(flagDialog).getByRole('button', { name: 'Lotka 1: T20' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/throws/t_1/flag`, body: undefined });
    const opened = await screen.findByRole('dialog', { name: 'Lotka 1' });
    expect(within(opened).getByText('Wpisano T20. Wybierz właściwe pole.')).toBeTruthy();
    expect(within(opened).getByRole('button', { name: 'Potwierdź T20' })).toBeTruthy();
  });

  it('disables the keypad when the turn as read is over, but keeps Cofnij', () => {
    const third = reviewedThrow('t_3', { sequence: 2, scoring: 'waiting' });
    connectAwaiting({ ...awaiting, lastTurnThrows: [counted, uncertain, third] });
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Zamknij' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '20' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Reszta Miss' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(false);
    expect(screen.getByText('Najpierw rozstrzygnij lotkę do potwierdzenia.')).toBeTruthy();
  });

  it('enables the keypad for the correction in a closed turn', async () => {
    const third = reviewedThrow('t_3', { sequence: 2, scoring: 'waiting' });
    connectAwaiting({ ...awaiting, lastTurnThrows: [counted, uncertain, third] });
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    expect(screen.queryByText('Najpierw rozstrzygnij lotkę do potwierdzenia.')).toBeNull();
    tap('20');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: verifyUrl, body: { segment: 20, multiplier: 1 } });
  });

  it('sends no Reszta Miss while a dart waits', async () => {
    connectAwaiting();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Zamknij' }));
    tap('Reszta Miss');
    await flush();
    expect(calls).toEqual([]);
  });
});

describe('end practice', () => {
  const freeRun = snapshot({
    id: MATCH_ID,
    type: 'practice',
    practiceMode: 'free_run',
    startingScore: null,
    legsToWin: null,
    countsToStats: false,
    eventSeq: 2,
    currentPlayerId: 'p1',
    currentDarts: [
      { segment: 20, multiplier: 3 },
      { segment: 5, multiplier: 1 },
    ],
    players: [player('p1', 'Anna', { remaining: null, dartsThrownInLeg: 2 })],
    freeRun: { dartsThrown: 2, totalPoints: 65, average: 97.5 },
  });
  const endedState: MatchSnapshot = { ...freeRun, eventSeq: 3, status: 'ended', endedAt: '2026-10-15T19:00:00.000Z' };

  function dialog(): HTMLElement {
    return screen.getByRole('dialog', { name: 'Zakończyć trening?' });
  }

  it('hides Zakończ trening before the first dart', () => {
    connect({
      ...freeRun,
      eventSeq: 0,
      currentDarts: [],
      players: [player('p1', 'Anna', { remaining: null })],
      freeRun: { dartsThrown: 0, totalPoints: 0, average: 0 },
    });
    expect(screen.queryByRole('button', { name: 'Zakończ trening' })).toBeNull();
  });

  it('confirms, posts the end and shows the session read-only', async () => {
    respond = () => Promise.resolve(json(200, endedState));
    connect(freeRun);
    tap('Zakończ trening');
    expect(
      within(dialog()).getByText('Trening zostanie zapisany jako zakończony i zniknie z listy gier do dokończenia. Nie da się go wznowić.'),
    ).toBeTruthy();

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Zakończ trening' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/end`, body: { expectedSeq: 2 } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Trening zakończony. Tylko do odczytu.')).toBeTruthy();
    expect(screen.getByText('Zakończony')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Strona główna' }).getAttribute('href')).toBe('#/');
    expect(screen.getByRole('link', { name: 'Ekran startowy' }).getAttribute('href')).toBe('#/');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '20' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Miss' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Zakończ trening' })).toBeNull();
    expect(screen.getByText('Anna')).toBeTruthy();
  });

  it('closes on Anuluj and on Escape without a request', () => {
    connect(freeRun);
    tap('Zakończ trening');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    tap('Zakończ trening');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('links Zamknij of an ended Free run to the history it was opened from', () => {
    openedFromHistory();
    connect(endedState);
    expect(linkTargets('Zamknij')).toEqual(['#/history']);
    // Na stronę główną prowadzi tylko logo w nagłówku.
    expect(linkTargets('Strona główna')).toEqual(['#/']);
    expect(screen.queryByRole('link', { name: 'Ekran startowy' })).toBeNull();
  });

  it('closes the dialog when another device ends the session', () => {
    const ws = connect(freeRun);
    tap('Zakończ trening');
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: endedState.eventSeq, state: endedState });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('shows a failed end', async () => {
    respond = () => Promise.resolve(json(409, { error: 'nothing_to_end', message: 'Match has no throw yet' }));
    connect(freeRun);
    tap('Zakończ trening');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Zakończ trening' }));
    expect(await screen.findByText('Nie udało się zakończyć treningu')).toBeTruthy();
  });
});

describe('checkout practice', () => {
  const fresh = checkoutPractice(checkoutSession([], { target: 100, range: '51-100' }), { id: MATCH_ID, eventSeq: 1 });
  const tried = checkoutPractice(checkoutSession(checkoutHistory([true]), { target: 64, range: '51-100' }), { id: MATCH_ID, eventSeq: 2 });
  const endedState: MatchSnapshot = { ...tried, eventSeq: 3, status: 'ended', endedAt: '2026-10-15T19:00:00.000Z' };

  beforeEach(() => {
    respond = (call) =>
      Promise.resolve(call.url.endsWith('/undo') ? json(200, { undoneThrowId: null, state: { ...fresh, eventSeq: 3 } }) : json(201, tried));
  });

  function attemptBodies(): unknown[] {
    return calls.filter((call) => call.url === `/api/matches/${MATCH_ID}/checkout-attempts`).map((call) => call.body);
  }

  it('shows the target and the route without the keypad or the turn panel', async () => {
    connect(fresh);
    const card = screen.getByRole('region', { name: 'Końcówka' });
    expect(within(card).getByText('100')).toBeTruthy();
    expect(within(card).getByText('T20')).toBeTruthy();
    expect(within(card).getByText('D20')).toBeTruthy();
    expect(within(card).getByText('0 z 0 · —')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Klawiatura rzutek' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Miss' })).toBeNull();
    expect(screen.queryByText('w tej turze')).toBeNull();
    expect(screen.queryByText('Anna rzuca')).toBeNull();
    await flush();
    expect(frequentCalls).toEqual([]);
  });

  it('posts a success and a failure and shows the next target', async () => {
    connect(fresh);
    tap('Udało się');
    await vi.waitFor(() => expect(attemptBodies()).toEqual([{ success: true, expectedSeq: 1 }]));
    expect(await screen.findByText('1 z 1 · 100%')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Końcówka' })).getByText('64')).toBeTruthy();
    tap('Nie udało się');
    await vi.waitFor(() =>
      expect(attemptBodies()).toEqual([
        { success: true, expectedSeq: 1 },
        { success: false, expectedSeq: 2 },
      ]),
    );
  });

  describe('Potrójne pudło', () => {
    const missed = checkoutPractice(checkoutSession(checkoutHistory([false]), { target: 100, range: '51-100' }), {
      id: MATCH_ID,
      eventSeq: 2,
    });

    function occurrences(text: string): number {
      return (document.body.textContent ?? '').split(text).length - 1;
    }

    it.each([
      ['a click', () => tap('Potrójne pudło')],
      ['T', () => fireEvent.keyDown(window, { key: 'T' })],
      ['t', () => fireEvent.keyDown(window, { key: 't' })],
    ])('posts a triple miss for %s and lists it as Nie udało się', async (_name, press) => {
      respond = () => Promise.resolve(json(201, missed));
      connect(fresh);
      press();
      await vi.waitFor(() => expect(attemptBodies()).toEqual([{ success: false, tripleMiss: true, expectedSeq: 1 }]));
      expect(await screen.findByText('0 z 1 · 0%')).toBeTruthy();
      const recent = screen.getByRole('region', { name: 'Ostatnie próby' });
      expect(within(recent).getByText('Nie udało się')).toBeTruthy();
      expect(within(recent).queryByText(/Potrójne pudło/)).toBeNull();
      expect(occurrences('Potrójne pudło')).toBe(1);
      expect(screen.getByRole('button', { name: 'Potrójne pudło' })).toBeTruthy();
    });

    it('sends nothing while a command is in flight', async () => {
      const pending: (() => void)[] = [];
      respond = () => new Promise((resolve) => pending.push(() => resolve(json(201, missed))));
      connect(fresh);
      tap('Potrójne pudło');
      tap('Potrójne pudło');
      fireEvent.keyDown(window, { key: 'T' });
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      pending.shift()?.();
      await flush();
      await flush();
      expect(attemptBodies()).toEqual([{ success: false, tripleMiss: true, expectedSeq: 1 }]);
    });
  });

  it('sends one request for a double click', async () => {
    const pending: (() => void)[] = [];
    respond = () => new Promise((resolve) => pending.push(() => resolve(json(201, tried))));
    connect(fresh);
    tap('Udało się');
    tap('Udało się');
    fireEvent.keyDown(window, { key: 'Enter' });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    pending.shift()?.();
    await flush();
    await flush();
    expect(attemptBodies()).toEqual([{ success: true, expectedSeq: 1 }]);
  });

  it('undoes one attempt for a double click on Cofnij', async () => {
    const pending: (() => void)[] = [];
    respond = () =>
      new Promise((resolve) => pending.push(() => resolve(json(200, { undoneThrowId: null, state: { ...fresh, eventSeq: 3 } }))));
    connect(tried);
    tap('Cofnij');
    tap('Cofnij');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    pending.shift()?.();
    await flush();
    await flush();
    expect(calls).toEqual([{ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 2 } }]);
  });

  it('disables Cofnij before the first attempt', () => {
    connect(fresh);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Udało się' }).disabled).toBe(false);
  });

  it('records Enter and 1 as a success and 0 as a failure', async () => {
    connect(fresh);
    fireEvent.keyDown(window, { key: 'Enter' });
    await vi.waitFor(() => expect(attemptBodies()).toHaveLength(1));
    await flush();
    fireEvent.keyDown(window, { key: '1' });
    await vi.waitFor(() => expect(attemptBodies()).toHaveLength(2));
    await flush();
    fireEvent.keyDown(window, { key: '0' });
    await vi.waitFor(() => expect(attemptBodies()).toHaveLength(3));
    expect(attemptBodies()).toEqual([
      { success: true, expectedSeq: 1 },
      { success: true, expectedSeq: 2 },
      { success: false, expectedSeq: 2 },
    ]);
  });

  it.each(['Głos', 'Menu gry'])('leaves Enter to the focused %s', async (name) => {
    connect(fresh);
    const control = screen.getByRole('button', { name });
    control.focus();
    expect(fireEvent.keyDown(control, { key: 'Enter' })).toBe(true);
    await flush();
    expect(attemptBodies()).toEqual([]);
  });

  it('records a success for Enter on the focused Nie udało się', async () => {
    connect(fresh);
    const failure = screen.getByRole('button', { name: 'Nie udało się' });
    failure.focus();
    expect(fireEvent.keyDown(failure, { key: 'Enter' })).toBe(false);
    await vi.waitFor(() => expect(attemptBodies()).toEqual([{ success: true, expectedSeq: 1 }]));
  });

  it('records a success for 1 with focus on the voice toggle', async () => {
    connect(fresh);
    const toggle = screen.getByRole('button', { name: 'Głos' });
    toggle.focus();
    fireEvent.keyDown(toggle, { key: '1' });
    await vi.waitFor(() => expect(attemptBodies()).toEqual([{ success: true, expectedSeq: 1 }]));
  });

  it('undoes on Backspace', async () => {
    connect(tried);
    fireEvent.keyDown(window, { key: 'Backspace' });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual({ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 2 } });
  });

  describe('Nowa końcówka', () => {
    const skipUrl = `/api/matches/${MATCH_ID}/checkout-skips`;
    const skippedTried = checkoutPractice(checkoutSession(checkoutHistory([true]), { target: 77, range: '51-100', skips: 1 }), {
      id: MATCH_ID,
      eventSeq: 3,
    });
    const skippedFresh = checkoutPractice(checkoutSession([], { target: 77, range: '51-100', skips: 1 }), { id: MATCH_ID, eventSeq: 2 });

    function recentRows(): string[] {
      const recent = screen.getByRole('region', { name: 'Ostatnie próby' });
      return within(recent)
        .queryAllByRole('listitem')
        .map((row) => row.textContent ?? '');
    }

    it('posts once with the last eventSeq on a click and on N', async () => {
      respond = () => Promise.resolve(json(201, skippedFresh));
      connect(fresh);
      tap('Nowa końcówka');
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      await flush();
      fireEvent.keyDown(window, { key: 'n' });
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      await flush();
      expect(calls).toEqual([
        { url: skipUrl, body: { expectedSeq: 1 } },
        { url: skipUrl, body: { expectedSeq: 2 } },
      ]);
    });

    it('sends one request for a double click', async () => {
      const pending: (() => void)[] = [];
      respond = () => new Promise((resolve) => pending.push(() => resolve(json(201, skippedFresh))));
      connect(fresh);
      tap('Nowa końcówka');
      tap('Nowa końcówka');
      fireEvent.keyDown(window, { key: 'N' });
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      pending.shift()?.();
      await flush();
      await flush();
      expect(calls).toEqual([{ url: skipUrl, body: { expectedSeq: 1 } }]);
    });

    it('shows the new target and keeps the counter and the recent attempts', async () => {
      respond = () => Promise.resolve(json(201, skippedTried));
      connect(tried);
      const card = screen.getByRole('region', { name: 'Końcówka' });
      expect(within(card).getByText('1 z 1 · 100%')).toBeTruthy();
      const rowsBefore = recentRows();
      expect(rowsBefore).toHaveLength(1);

      tap('Nowa końcówka');
      expect(await within(card).findByText('77')).toBeTruthy();
      expect(within(card).getByText('1 z 1 · 100%')).toBeTruthy();
      expect(recentRows()).toEqual(rowsBefore);
    });

    it('enables Cofnij after a skip with no attempts', async () => {
      respond = (call) =>
        Promise.resolve(
          call.url.endsWith('/undo') ? json(200, { undoneThrowId: null, state: { ...fresh, eventSeq: 3 } }) : json(201, skippedFresh),
        );
      connect(fresh);
      const undoButton = screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' });
      expect(undoButton.disabled).toBe(true);
      tap('Nowa końcówka');
      await vi.waitFor(() => expect(undoButton.disabled).toBe(false));
      expect(within(screen.getByRole('region', { name: 'Końcówka' })).getByText('0 z 0 · —')).toBeTruthy();
      tap('Cofnij');
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      expect(calls[1]).toEqual({ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 2 } });
    });

    it('shows a failed skip', async () => {
      respond = () => Promise.resolve(json(500, { error: 'internal', message: 'boom' }));
      connect(fresh);
      tap('Nowa końcówka');
      expect(await screen.findByText('Nie udało się wylosować nowej końcówki')).toBeTruthy();
    });
  });

  it('prevents the default action of a handled key', () => {
    connect(fresh);
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  });

  function pressKey(key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    return event;
  }

  it('leaves Backspace to the browser with 0 attempts', () => {
    connect(fresh);
    expect(pressKey('Backspace').defaultPrevented).toBe(false);
    expect(pressKey('Enter').defaultPrevented).toBe(true);
  });

  it('leaves every key to the browser once the session has ended', async () => {
    connect(endedState);
    for (const key of ['Enter', '1', '0', 'n', 'Backspace']) {
      expect(pressKey(key).defaultPrevented).toBe(false);
    }
    await flush();
    expect(calls).toEqual([]);
  });

  it('leaves every key to the browser while the connection is lost', async () => {
    const ws = connect(tried);
    ws.serverClose(1006);
    expect(screen.getByText('Brak połączenia z serwerem. Łączę ponownie…')).toBeTruthy();
    for (const key of ['Enter', '1', '0', 'n', 'Backspace']) {
      expect(pressKey(key).defaultPrevented).toBe(false);
    }
    await flush();
    expect(calls).toEqual([]);
  });

  it('sends nothing for a held key, a modifier or Backspace with 0 attempts', async () => {
    connect(fresh);
    fireEvent.keyDown(window, { key: 'Enter', repeat: true });
    fireEvent.keyDown(window, { key: '1', ctrlKey: true });
    fireEvent.keyDown(window, { key: '0', metaKey: true });
    fireEvent.keyDown(window, { key: 'Enter', altKey: true });
    fireEvent.keyDown(window, { key: 'n', repeat: true });
    fireEvent.keyDown(window, { key: 'N', ctrlKey: true });
    fireEvent.keyDown(window, { key: 'Backspace' });
    await flush();
    expect(calls).toEqual([]);
  });

  it('sends nothing while the end practice dialog is open', async () => {
    connect(tried);
    tap('Zakończ trening');
    for (const key of ['Enter', '1', '0', 'n', 'Backspace']) {
      fireEvent.keyDown(window, { key });
    }
    await flush();
    expect(calls).toEqual([]);
    expect(screen.getByRole('dialog', { name: 'Zakończyć trening?' })).toBeTruthy();
  });

  it('shows a failed attempt', async () => {
    respond = () => Promise.resolve(json(500, { error: 'internal', message: 'boom' }));
    connect(fresh);
    tap('Nie udało się');
    expect(await screen.findByText('Nie udało się zapisać próby')).toBeTruthy();
  });

  it('offers Zakończ trening only after the first attempt', async () => {
    connect(fresh);
    expect(screen.queryByRole('button', { name: 'Zakończ trening' })).toBeNull();
    tap('Udało się');
    expect(await screen.findByRole('button', { name: 'Zakończ trening' })).toBeTruthy();
  });

  it('swaps the panel for the summary when another device ends the session', async () => {
    const ws = connect(tried);
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: endedState.eventSeq, state: endedState });
    const summaryPanel = screen.getByRole('region', { name: 'Podsumowanie treningu' });
    expect(within(summaryPanel).getByText('Udało się')).toBeTruthy();
    expect(screen.getByText('Trening zakończony. Tylko do odczytu.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Końcówka' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Udało się' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nie udało się' })).toBeNull();
    fireEvent.keyDown(window, { key: 'Enter' });
    await flush();
    expect(calls).toEqual([]);
    expect(summaryCalls).toEqual([]);
  });

  it('links Zamknij of an ended session to the history it was opened from', () => {
    openedFromHistory();
    connect(endedState);
    expect(linkTargets('Zamknij')).toEqual(['#/history']);
  });

  it('keeps the recent attempts under the scoreboard', () => {
    connect(tried);
    const recent = screen.getByRole('region', { name: 'Ostatnie próby' });
    expect(screen.getByRole('region', { name: 'Wyniki' }).compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('voice', () => {
  class FakeUtterance {
    readonly text: string;
    lang = '';

    constructor(text: string) {
      this.text = text;
    }
  }

  let speak: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    speak = vi.fn();
    vi.stubGlobal('speechSynthesis', { speak, cancel: vi.fn(), getVoices: () => [] });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  });

  afterEach(() => {
    localStorage.clear();
  });

  const BATCH_SEQ = 5;
  const darts = [{ segment: 20, multiplier: 3 }] as const;

  function sendBatch(ws: FakeWebSocket, events: LiveMessage[], state: MatchSnapshot = initial): void {
    for (const event of events) {
      ws.serverSend(event);
    }
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: BATCH_SEQ, state: { ...state, eventSeq: BATCH_SEQ } });
  }

  function sendTurn(ws: FakeWebSocket): void {
    sendBatch(ws, [
      {
        type: 'turn_completed',
        matchId: MATCH_ID,
        eventSeq: BATCH_SEQ,
        playerId: 'p2',
        legIndex: 0,
        turnIndex: 1,
        darts: [...darts],
        total: 100,
        remaining: 337,
      },
    ]);
  }

  function toggle(): HTMLElement {
    return screen.getByRole('button', { name: 'Głos' });
  }

  function spokenTexts(): string[] {
    return speak.mock.calls.map(([utterance]) => (utterance as FakeUtterance).text);
  }

  it('is on by default and plays the turn total clip', async () => {
    const ws = connect();
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    sendTurn(ws);
    expect(FakeAudio.played).toEqual(['/audio/pl/scores/100.mp3']);
    await flush();
    expect(speak).not.toHaveBeenCalled();
  });

  function sendZeroTurn(ws: FakeWebSocket): void {
    const miss = { segment: 0, multiplier: 0 } as const;
    sendBatch(ws, [
      {
        type: 'turn_completed',
        matchId: MATCH_ID,
        eventSeq: BATCH_SEQ,
        playerId: 'p2',
        legIndex: 0,
        turnIndex: 1,
        darts: [miss, miss, miss],
        total: 0,
        remaining: 437,
      },
    ]);
  }

  it('says only zero after a 0-point turn by default', async () => {
    const ws = connect();
    sendZeroTurn(ws);
    expect(FakeAudio.played).toEqual(['/audio/pl/scores/0.mp3']);
    await flush();
    FakeAudio.end('/audio/pl/scores/0.mp3');
    await flush();
    expect(FakeAudio.played).toEqual(['/audio/pl/scores/0.mp3']);
    expect(speak).not.toHaveBeenCalled();
  });

  it('plays a zero comment after zero when zero comments are on', async () => {
    localStorage.setItem('autoscore.zeroComments', 'on');
    const ws = connect();
    sendZeroTurn(ws);
    await flush();
    FakeAudio.end('/audio/pl/scores/0.mp3');
    await flush();
    expect(FakeAudio.played).toEqual(['/audio/pl/scores/0.mp3', expect.stringMatching(/^\/audio\/pl\/events\/zero_[12]\.mp3$/)]);
    expect(speak).not.toHaveBeenCalled();
  });

  const requiredDuel: MatchSnapshot = {
    ...initial,
    currentPlayerId: 'p1',
    players: [player('p1', 'Anna', { remaining: 24, legsWon: 0 }), player('p2', 'Bartek', { remaining: 337, legsWon: 0 })],
  };
  const requiredSolo = snapshot({
    id: MATCH_ID,
    type: 'practice',
    practiceMode: 'solo_501',
    legsToWin: null,
    eventSeq: 4,
    currentPlayerId: 'p1',
    players: [player('p1', 'Anna', { remaining: 24 })],
  });

  it.each<[string, MatchSnapshot, string]>([
    ['a 1v1 match', requiredDuel, 'p2'],
    ['a tournament match', { ...requiredDuel, tournament: { id: 't1', name: 'Liga', fixtureId: 'g-1', label: 'Kolejka 1' } }, 'p2'],
    ['Solo 501', requiredSolo, 'p1'],
  ])('plays the required score after the total in %s', async (_name, state, throwerId) => {
    const ws = connect(state);
    sendBatch(
      ws,
      [
        {
          type: 'turn_completed',
          matchId: MATCH_ID,
          eventSeq: BATCH_SEQ,
          playerId: throwerId,
          legIndex: 0,
          turnIndex: 1,
          darts: [...darts],
          total: 100,
          remaining: throwerId === 'p1' ? 24 : 337,
        },
        { type: 'turn_started', matchId: MATCH_ID, eventSeq: BATCH_SEQ, playerId: 'p1', remaining: 24 },
      ],
      state,
    );
    const expected = ['/audio/pl/scores/100.mp3', '/audio/pl/events/required_prefix.mp3', '/audio/pl/scores/24.mp3'];
    for (const [index, src] of expected.entries()) {
      expect(FakeAudio.played).toEqual(expected.slice(0, index + 1));
      FakeAudio.end(src);
    }
    await flush();
    expect(FakeAudio.played).toEqual(expected);
    expect(speak).not.toHaveBeenCalled();
  });

  it('stays silent after the toggle is off', async () => {
    const ws = connect();
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    sendTurn(ws);
    await flush();
    expect(FakeAudio.played).toEqual([]);
    expect(speak).not.toHaveBeenCalled();
  });

  it('plays a bust clip and a winner clip', () => {
    const ws = connect();
    sendBatch(ws, [
      {
        type: 'bust',
        matchId: MATCH_ID,
        eventSeq: BATCH_SEQ,
        playerId: 'p2',
        legIndex: 0,
        turnIndex: 1,
        darts: [...darts],
        remaining: 40,
      },
    ]);
    expect(FakeAudio.played).toEqual([expect.stringMatching(/^\/audio\/pl\/events\/bust_[123]\.mp3$/)]);
    sendBatch(ws, [{ type: 'match_won', matchId: MATCH_ID, eventSeq: BATCH_SEQ, playerId: 'p2', legsWon: { p1: 0, p2: 2 } }]);
    expect(FakeAudio.played).toEqual([
      expect.stringMatching(/bust_[123]\.mp3$/),
      expect.stringMatching(/^\/audio\/pl\/events\/winner_[12]\.mp3$/),
    ]);
  });

  it('plays Game shot on a leg win that does not end the match', () => {
    const ws = connect();
    sendBatch(ws, [
      { type: 'leg_won', matchId: MATCH_ID, eventSeq: BATCH_SEQ, playerId: 'p2', legIndex: 0, checkout: 40, dartsThrown: 15 },
    ]);
    expect(FakeAudio.played).toEqual(['/audio/pl/events/game_shot.mp3']);
  });

  it('speaks the total when the clip cannot play', async () => {
    FakeAudio.playResult = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));
    const ws = connect();
    sendTurn(ws);
    expect(FakeAudio.played).toEqual(['/audio/pl/scores/100.mp3']);
    await vi.waitFor(() => expect(spokenTexts()).toEqual(['sto']));
  });

  it('loads the 16 event clips and the required intro on mount', () => {
    connect();
    expect(FakeAudio.loaded).toEqual([
      '/audio/pl/events/bust_1.mp3',
      '/audio/pl/events/bust_2.mp3',
      '/audio/pl/events/bust_3.mp3',
      '/audio/pl/events/game_shot.mp3',
      '/audio/pl/events/winner_1.mp3',
      '/audio/pl/events/winner_2.mp3',
      '/audio/pl/events/zero_1.mp3',
      '/audio/pl/events/zero_2.mp3',
      '/audio/pl/events/first_100.mp3',
      '/audio/pl/events/first_120.mp3',
      '/audio/pl/events/first_140.mp3',
      '/audio/pl/events/first_180.mp3',
      '/audio/pl/events/achievement_turn_record.mp3',
      '/audio/pl/events/achievement_checkout_record.mp3',
      '/audio/pl/events/achievement_shortest_leg.mp3',
      '/audio/pl/events/achievement_longest_leg.mp3',
      '/audio/pl/events/required_prefix.mp3',
    ]);
    expect(FakeAudio.played).toEqual([]);
  });

  it('shows the voice state as text and keeps the name Głos', () => {
    connect();
    expect(toggle().textContent).toContain('włączony');
    expect(toggle().textContent).not.toContain('wyłączony');
    fireEvent.click(toggle());
    expect(toggle().textContent).toContain('wyłączony');
  });

  it('keeps the setting after a new render', () => {
    const { unmount } = render(<GameScreen matchId={MATCH_ID} />);
    fireEvent.click(toggle());
    unmount();
    expect(localStorage.getItem('autoscore.voice')).toBe('off');
    render(<GameScreen matchId={MATCH_ID} />);
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
  });

  it('never plays or speaks on a keypad tap', async () => {
    connect();
    tap('20');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(FakeAudio.played).toEqual([]);
    expect(speak).not.toHaveBeenCalled();
  });
});

describe('effects', () => {
  class FakeParam {
    value = 0;
    setValueAtTime(): void {}
    linearRampToValueAtTime(): void {}
    exponentialRampToValueAtTime(): void {}
  }

  class FakeNode extends EventTarget {
    connect(): void {}
    disconnect(): void {}
  }

  class FakeAudioContext {
    static oscillators = 0;
    state = 'running';
    currentTime = 0;
    destination = new FakeNode();

    createOscillator() {
      FakeAudioContext.oscillators++;
      return Object.assign(new FakeNode(), { type: 'sine', frequency: new FakeParam(), start() {}, stop() {} });
    }

    createGain() {
      return Object.assign(new FakeNode(), { gain: new FakeParam() });
    }

    async resume(): Promise<void> {}
    async close(): Promise<void> {}
  }

  class FakeUtterance {
    readonly text: string;
    lang = '';

    constructor(text: string) {
      this.text = text;
    }
  }

  let speak: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    FakeAudioContext.oscillators = 0;
    vi.stubGlobal('AudioContext', FakeAudioContext);
    speak = vi.fn();
    vi.stubGlobal('speechSynthesis', { speak, cancel: vi.fn(), getVoices: () => [] });
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  });

  afterEach(() => {
    localStorage.clear();
  });

  const BATCH_SEQ = 5;
  const darts = [{ segment: 20, multiplier: 3 }] as const;

  function sendBatch(ws: FakeWebSocket, event: LiveMessage): void {
    ws.serverSend(event);
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: BATCH_SEQ, state: { ...initial, eventSeq: BATCH_SEQ } });
  }

  function sendBust(ws: FakeWebSocket): void {
    sendBatch(ws, {
      type: 'bust',
      matchId: MATCH_ID,
      eventSeq: BATCH_SEQ,
      playerId: 'p2',
      legIndex: 0,
      turnIndex: 1,
      darts: [...darts],
      remaining: 40,
    });
  }

  function toggle(): HTMLElement {
    return screen.getByRole('button', { name: 'Efekty dźwiękowe' });
  }

  const BUST_CLIP = /^\/audio\/pl\/events\/bust_[123]\.mp3$/;

  function voiceOff(): void {
    localStorage.setItem('autoscore.voice', 'off');
  }

  it('is on by default', () => {
    connect();
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
  });

  it('plays a bust while the voice is off', () => {
    voiceOff();
    const ws = connect();
    sendBust(ws);
    expect(FakeAudioContext.oscillators).toBeGreaterThan(0);
    expect(FakeAudio.played).toEqual([]);
    expect(speak).not.toHaveBeenCalled();
  });

  it('plays nothing on a plain turn', () => {
    const ws = connect();
    sendBatch(ws, {
      type: 'turn_completed',
      matchId: MATCH_ID,
      eventSeq: BATCH_SEQ,
      playerId: 'p2',
      legIndex: 0,
      turnIndex: 1,
      darts: [...darts],
      total: 100,
      remaining: 337,
    });
    expect(FakeAudioContext.oscillators).toBe(0);
  });

  it('plays nothing on a keypad tap', async () => {
    connect();
    tap('20');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(FakeAudioContext.oscillators).toBe(0);
  });

  it('stores the off setting and stays silent', () => {
    const ws = connect();
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('autoscore.effects')).toBe('off');
    sendBust(ws);
    expect(FakeAudioContext.oscillators).toBe(0);
  });

  it('plays the bust clip after the effect ends', () => {
    vi.useFakeTimers();
    const ws = connect();
    sendBust(ws);
    expect(FakeAudioContext.oscillators).toBeGreaterThan(0);
    expect(FakeAudio.played).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(FakeAudio.played).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(FakeAudio.played).toEqual([expect.stringMatching(BUST_CLIP)]);
    expect(speak).not.toHaveBeenCalled();
  });

  it('plays the bust clip at once with the effects off', () => {
    localStorage.setItem('autoscore.effects', 'off');
    const ws = connect();
    sendBust(ws);
    expect(FakeAudio.played).toEqual([expect.stringMatching(BUST_CLIP)]);
  });
});

describe('live auth', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('sends the stored token as the first message after open', () => {
    localStorage.setItem('autoscore.token', 't1');
    render(<GameScreen matchId={MATCH_ID} />);
    const ws = socket();
    expect(ws.sent).toEqual([]);
    ws.serverOpen();
    expect(LiveAuthMessage.parse(JSON.parse(ws.sent[0] ?? 'null'))).toEqual({ type: 'auth', token: 't1' });
  });

  it('sends nothing without a token', () => {
    render(<GameScreen matchId={MATCH_ID} />);
    const ws = socket();
    ws.serverOpen();
    expect(ws.sent).toEqual([]);
  });

  it('removes the token on close code 4401 and stops', () => {
    vi.useFakeTimers();
    localStorage.setItem('autoscore.token', 't1');
    const ws = connect();
    ws.serverClose(4401);
    expect(localStorage.getItem('autoscore.token')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(FakeWebSocket.instances).toHaveLength(1);
  });
});

describe('GameScreen undo window', () => {
  const LOCKED_TEXT = 'Mecz zamknięty, nie można go już zmienić';

  function undoButton(): HTMLButtonElement {
    return screen.getByRole<HTMLButtonElement>('button', { name: /^Cofnij/ });
  }

  function finishedCasual(editableUntil: string) {
    return casual(['Anna', 'Bartek'], {
      id: MATCH_ID,
      eventSeq: 9,
      finished: true,
      currentPlayerId: null,
      placements: [
        { playerId: 'p1', place: 1 },
        { playerId: 'p2', place: 2 },
      ],
      finishedAt: new Date(Date.parse(editableUntil) - 300_000).toISOString(),
      editableUntil,
    });
  }

  it('counts down on Cofnij of a finished casual game and then locks it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-21T20:00:48.000Z'));
    connect(finishedCasual('2026-10-21T20:05:00.000Z'));
    expect(screen.getByRole('button', { name: 'Cofnij (4:12)' })).toBe(undoButton());
    expect(undoButton().disabled).toBe(false);
    expect(screen.queryByText(LOCKED_TEXT)).toBeNull();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('button', { name: 'Cofnij (3:12)' })).toBe(undoButton());

    act(() => {
      vi.advanceTimersByTime(192_000);
    });
    expect(screen.getByRole('button', { name: 'Cofnij' })).toBe(undoButton());
    expect(undoButton().disabled).toBe(true);
    expect(screen.getAllByText(LOCKED_TEXT)).toHaveLength(1);
  });

  it('announces the locked match as a status', async () => {
    respond = () => Promise.resolve(json(409, { error: 'match_locked', message: `Match ${MATCH_ID} is locked` }));
    connect(finishedCasual(new Date(Date.now() + 60_000).toISOString()));
    fireEvent.click(undoButton());
    await screen.findByText(LOCKED_TEXT);
    const notice = screen.getAllByRole('status').find((element) => element.textContent === LOCKED_TEXT);
    expect(notice).toBeTruthy();
    expect(screen.queryAllByRole('alert').some((element) => element.textContent === LOCKED_TEXT)).toBe(false);
  });

  it('shows the lock notice once on 409 match_locked and disables Cofnij', async () => {
    respond = () => Promise.resolve(json(409, { error: 'match_locked', message: `Match ${MATCH_ID} is locked` }));
    connect(finishedCasual(new Date(Date.now() + 60_000).toISOString()));
    expect(undoButton().disabled).toBe(false);
    fireEvent.click(undoButton());
    expect(await screen.findByText(LOCKED_TEXT)).toBeTruthy();
    expect(screen.getAllByText(LOCKED_TEXT)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Cofnij' })).toBe(undoButton());
    expect(undoButton().disabled).toBe(true);
  });

  it('shows the lock notice on 409 match_locked in the match end view', async () => {
    respond = () => Promise.resolve(json(409, { error: 'match_locked', message: `Match ${MATCH_ID} is locked` }));
    connect({
      ...initial,
      finished: true,
      status: 'finished',
      currentPlayerId: null,
      winnerId: 'p2',
      players: [player('p1', 'Anna', { remaining: 501, legsWon: 1 }), player('p2', 'Bartek', { remaining: 0, legsWon: 2 })],
      finishedAt: new Date(Date.now() - 60_000).toISOString(),
      editableUntil: new Date(Date.now() + 240_000).toISOString(),
    });
    expect(screen.getByText('Mecz zakończony')).toBeTruthy();
    fireEvent.click(undoButton());
    expect(await screen.findByText(LOCKED_TEXT)).toBeTruthy();
    expect(screen.getAllByText(LOCKED_TEXT)).toHaveLength(1);
    expect(undoButton().disabled).toBe(true);
  });

  it('shows a plain Cofnij in a game in progress', () => {
    vi.useFakeTimers();
    connect();
    expect(screen.getByRole('button', { name: 'Cofnij' })).toBe(undoButton());
    expect(undoButton().disabled).toBe(false);
    act(() => {
      vi.advanceTimersByTime(3_600_000);
    });
    expect(screen.getByRole('button', { name: 'Cofnij' })).toBe(undoButton());
    expect(screen.queryByText(LOCKED_TEXT)).toBeNull();
  });
});

describe('frequent hits', () => {
  const BARTEK_HITS = [
    { segment: 20, multiplier: 1, count: 9 },
    { segment: 1, multiplier: 1, count: 5 },
    { segment: 20, multiplier: 3, count: 2 },
  ];
  const ANNA_HITS = [{ segment: 19, multiplier: 3, count: 4 }];
  const annaThrows = { ...initial, eventSeq: 7, currentPlayerId: 'p1' };

  function row(name: string): HTMLElement | null {
    return screen.queryByRole('group', { name: `Najczęstsze: ${name}` });
  }

  function rowLabels(name: string): string[] {
    const group = row(name);
    return group
      ? within(group)
          .getAllByRole('button')
          .map((element) => element.textContent ?? '')
      : [];
  }

  beforeEach(() => {
    respondFrequent = (playerId) => Promise.resolve(json(200, { playerId, hits: playerId === 'p2' ? BARTEK_HITS : ANNA_HITS }));
  });

  it('shows the hits of the current thrower', async () => {
    connect();
    expect(await screen.findByRole('group', { name: 'Najczęstsze: Bartek' })).toBeTruthy();
    expect(rowLabels('Bartek')).toEqual(['S20', 'S1', 'T20']);
    expect(frequentCalls).toEqual(['p2']);
  });

  it('fetches the hits of the next thrower and never shows the old list under the new name', async () => {
    const pending: (() => void)[] = [];
    const ws = connect();
    await screen.findByRole('group', { name: 'Najczęstsze: Bartek' });
    respondFrequent = (playerId) => new Promise((resolve) => pending.push(() => resolve(json(200, { playerId, hits: ANNA_HITS }))));

    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: 7, state: annaThrows });
    await vi.waitFor(() => expect(frequentCalls).toEqual(['p2', 'p1']));
    expect(row('Bartek')).toBeNull();
    expect(row('Anna')).toBeNull();
    expect(screen.queryByRole('button', { name: 'S20' })).toBeNull();

    pending.shift()?.();
    expect(await screen.findByRole('group', { name: 'Najczęstsze: Anna' })).toBeTruthy();
    expect(rowLabels('Anna')).toEqual(['T19']);
  });

  it('ignores a late response for the previous thrower', async () => {
    const pending = new Map<string, () => void>();
    respondFrequent = (playerId) =>
      new Promise((resolve) =>
        pending.set(playerId, () => resolve(json(200, { playerId, hits: playerId === 'p2' ? BARTEK_HITS : ANNA_HITS }))),
      );
    const ws = connect();
    ws.serverSend({ type: 'state_updated', matchId: MATCH_ID, eventSeq: 7, state: annaThrows });
    await vi.waitFor(() => expect(frequentCalls).toEqual(['p2', 'p1']));

    pending.get('p2')?.();
    await act(flush);
    expect(row('Bartek')).toBeNull();
    expect(row('Anna')).toBeNull();

    pending.get('p1')?.();
    expect(await screen.findByRole('group', { name: 'Najczęstsze: Anna' })).toBeTruthy();
    expect(rowLabels('Anna')).toEqual(['T19']);
  });

  it.each([
    ['an error', () => json(500, { error: 'internal', message: 'boom' })],
    ['an empty list', () => json(200, { playerId: 'p2', hits: [] })],
  ])('shows no row buttons after %s', async (_name, response) => {
    respondFrequent = () => Promise.resolve(response());
    connect();
    await vi.waitFor(() => expect(frequentCalls).toEqual(['p2']));
    await act(flush);
    expect(row('Bartek')).toBeNull();
    expect(screen.queryByText('Najczęstsze: Bartek')).toBeNull();
    expect(screen.getAllByRole('button', { name: '20' })).toHaveLength(1);
  });

  it('posts a row click as a HitEvent with that segment and multiplier', async () => {
    connect();
    const group = await screen.findByRole('group', { name: 'Najczęstsze: Bartek' });
    tap('D');
    fireEvent.click(within(group).getByRole('button', { name: 'T20' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.url).toBe(`/api/matches/${MATCH_ID}/throws`);
    expect(HitEvent.parse(calls[0]?.body)).toMatchObject({ matchId: MATCH_ID, source: 'keypad', segment: 20, multiplier: 3 });
  });

  it('fetches nothing for a finished game', async () => {
    connect({ ...initial, finished: true, status: 'finished', currentPlayerId: null, winnerId: 'p2' });
    await act(flush);
    expect(frequentCalls).toEqual([]);
  });
});

describe('achievements', () => {
  afterEach(() => {
    localStorage.clear();
  });

  function achievement(eventSeq: number, overrides: Partial<Extract<LiveMessage, { type: 'achievement' }>> = {}): LiveMessage {
    return {
      type: 'achievement',
      matchId: MATCH_ID,
      eventSeq,
      playerId: 'p2',
      kind: 'turn_record',
      value: 140,
      previous: 121,
      ...overrides,
    };
  }

  function notices(): string[] {
    const list = screen.queryByRole('list', { name: 'Osiągnięcia' });
    return list
      ? within(list)
          .getAllByRole('listitem')
          .map((item) => item.textContent)
      : [];
  }

  it('shows the notice with the player name and the text inside the status overlay', () => {
    const ws = connect();
    ws.serverSend(achievement(5));
    const status = screen.getByRole('status');
    const list = within(status).getByRole('list', { name: 'Osiągnięcia' });
    expect(within(list).getByText('Bartek')).toBeTruthy();
    expect(within(list).getByText('Rekord tury: 140 (było 121)', { exact: false })).toBeTruthy();
    expect(list.querySelector('svg')).not.toBeNull();
  });

  it('groups achievements with the same eventSeq and replaces them on a new one', () => {
    const ws = connect();
    ws.serverSend(achievement(5, { kind: 'first_140', value: 140, previous: null }));
    ws.serverSend(achievement(5));
    expect(notices()).toEqual(['Bartek Pierwsza tura 140+: 140', 'Bartek Rekord tury: 140 (było 121)']);
    ws.serverSend(achievement(6, { playerId: 'p1', kind: 'checkout_record', value: 121, previous: 100 }));
    expect(notices()).toEqual(['Anna Rekord zamknięcia: 121 (było 100)']);
  });

  it('hides the notices after ACHIEVEMENT_DURATION_MS', () => {
    vi.useFakeTimers();
    const ws = connect();
    ws.serverSend(achievement(5));
    act(() => {
      vi.advanceTimersByTime(ACHIEVEMENT_DURATION_MS - 1);
    });
    expect(notices()).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(notices()).toEqual([]);
  });

  it('restarts the timer for an achievement in the same group', () => {
    vi.useFakeTimers();
    const ws = connect();
    ws.serverSend(achievement(5, { kind: 'first_140', value: 140, previous: null }));
    act(() => {
      vi.advanceTimersByTime(ACHIEVEMENT_DURATION_MS - 1);
    });
    ws.serverSend(achievement(5));
    act(() => {
      vi.advanceTimersByTime(ACHIEVEMENT_DURATION_MS - 1);
    });
    expect(notices()).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(notices()).toEqual([]);
  });

  it('hides the notices on throw_undone', () => {
    const ws = connect();
    ws.serverSend(achievement(5));
    ws.serverSend({ type: 'throw_undone', matchId: MATCH_ID, eventSeq: 6, throwId: 't_5' });
    expect(notices()).toEqual([]);
  });

  it('shows the notice with the voice off', () => {
    localStorage.setItem('autoscore.voice', 'off');
    localStorage.setItem('autoscore.effects', 'off');
    const ws = connect();
    ws.serverSend(achievement(5));
    expect(notices()).toEqual(['Bartek Rekord tury: 140 (było 121)']);
  });

  it('shows the notice on the match end view', () => {
    const ws = connect({
      ...initial,
      finished: true,
      status: 'finished',
      currentPlayerId: null,
      winnerId: 'p2',
      players: [player('p1', 'Anna', { remaining: 501, legsWon: 0 }), player('p2', 'Bartek', { remaining: 0, legsWon: 1 })],
    });
    expect(screen.getByText('Mecz zakończony')).toBeTruthy();
    ws.serverSend(achievement(4, { kind: 'shortest_leg', value: 15, previous: 18 }));
    const status = screen.getByRole('status');
    expect(within(status).getByRole('list', { name: 'Osiągnięcia' }).textContent).toBe('Bartek Najkrótszy leg: 15 lotek (było 18)');
  });
});

describe('turn panel, checkout card and keypad', () => {
  // Bartkowi zostaje 40, więc karta zamknięcia pokazuje D20.
  const onForty: MatchSnapshot = {
    ...initial,
    players: [player('p1', 'Anna', { remaining: 501, legsWon: 0 }), player('p2', 'Bartek', { remaining: 40, legsWon: 0 })],
  };

  function finishedCasual() {
    return casual(['Anna', 'Bartek', 'Cezary'], {
      id: MATCH_ID,
      eventSeq: 9,
      finished: true,
      currentPlayerId: null,
      placements: [
        { playerId: 'p1', place: 1 },
        { playerId: 'p2', place: 2 },
        { playerId: 'p3', place: 3 },
      ],
      finishedAt: new Date(Date.now() - 60_000).toISOString(),
      editableUntil: new Date(Date.now() + 240_000).toISOString(),
    });
  }

  function keypad(): HTMLElement {
    return screen.getByRole('region', { name: 'Klawiatura rzutek' });
  }

  it('shows the shortcut badges on the keys and on the checkout card', () => {
    connect(onForty);
    const expected: [RegExp, string, string][] = [
      [/^S$/, 'S', 'S'],
      [/^D$/, 'D', 'D'],
      [/^T$/, 'T', 'T'],
      [/^25$/, 'B', 'B'],
      [/^Bull$/, 'Shift+B', 'Shift+B'],
      [/^Miss$/, 'Spacja', 'Space'],
      [/^Cofnij$/, 'Backspace', 'Backspace'],
      [/^Zamknięcie/, 'Enter', 'Enter'],
    ];
    for (const [name, badge, keys] of expected) {
      const element = within(document.body)
        .getAllByRole('button', { name })
        .find((candidate) => candidate.hasAttribute('aria-keyshortcuts'));
      expect(element?.getAttribute('aria-keyshortcuts')).toBe(keys);
      const found = within(element as HTMLElement)
        .getAllByText(badge)
        .filter((span) => span.getAttribute('aria-hidden') === 'true');
      expect(found).toHaveLength(1);
    }
  });

  it('has no Nowa runda, Do weryfikacji or Wkrótce on the game screen', () => {
    connect(onForty);
    for (const text of [/Nowa runda/, /Do weryfikacji/, /Wkrótce/]) {
      expect(screen.queryAllByText(text)).toHaveLength(0);
      expect(screen.queryAllByRole('button', { name: text })).toHaveLength(0);
    }
  });

  it('has exactly one Cofnij in a game in progress, inside the keypad', () => {
    connect(onForty);
    const undo = screen.getAllByRole('button', { name: /^Cofnij/ });
    expect(undo).toHaveLength(1);
    expect(keypad().contains(undo[0] as HTMLElement)).toBe(true);
  });

  it('has exactly one Cofnij in a finished casual game', () => {
    connect(finishedCasual());
    const undo = screen.getAllByRole('button', { name: /^Cofnij/ });
    expect(undo).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect((undo[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it('has exactly one standalone Cofnij under the turn panel in a finished Solo 501', () => {
    connect(
      snapshot({
        id: MATCH_ID,
        type: 'practice',
        practiceMode: 'solo_501',
        legsToWin: null,
        eventSeq: 4,
        finished: true,
        currentPlayerId: null,
        winnerId: 'p1',
        players: [player('p1', 'Anna', { remaining: 0 })],
        finishedAt: new Date(Date.now() - 60_000).toISOString(),
        editableUntil: new Date(Date.now() + 240_000).toISOString(),
      }),
    );
    const undo = screen.getAllByRole('button', { name: /^Cofnij/ });
    expect(undo).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect((undo[0] as HTMLButtonElement).disabled).toBe(false);
    expect(undo[0]?.getAttribute('aria-keyshortcuts')).toBe('Backspace');
    const turnPanel = screen.getByText('w tej turze').closest('section') as HTMLElement;
    expect(turnPanel.compareDocumentPosition(undo[0] as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps the checkout card out of the keypad dock and inside main', () => {
    connect(onForty);
    const card = screen.getByRole('button', { name: /^Zamknięcie/ });
    // Dok to bezpośredni kontener klawiatury, w którym poniżej lg stoją też komunikaty o połączeniu.
    expect(keypad().parentElement?.contains(card)).toBe(false);
    expect(screen.getByRole('main').contains(card)).toBe(true);
  });

  it('shows the turn total and no checkout card without a route', () => {
    connect();
    expect(screen.getByText('w tej turze')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Zamknięcie/ })).toBeNull();
  });
});

describe('leg panel', () => {
  // Bartek rzuca drugą turę, a Anna ma za sobą bust. Bartkowi zostaje 40, więc jest też karta zamknięcia.
  const midLeg: MatchSnapshot = {
    ...initial,
    players: [player('p1', 'Anna', { remaining: 501, legsWon: 0 }), player('p2', 'Bartek', { remaining: 40, legsWon: 0 })],
    legTurns: [legTurn('p2', { points: 100, remainingAfter: 140 }), legTurn('p1', { bust: true, remainingAfter: 501 })],
  };

  function panel(): HTMLElement {
    return screen.getByRole('heading', { name: 'Historia tur · Leg 1' }).closest('section[id]') as HTMLElement;
  }

  it('puts the leg panel after the stats panel in a 1v1, outside the keypad dock', () => {
    connect(midLeg);
    const stats = screen.getByRole('table', { name: 'Statystyki meczu' });
    expect(stats.compareDocumentPosition(panel()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Klawiatura rzutek' }).parentElement?.contains(panel())).toBe(false);
  });

  it('opens the panel with Tury and keeps the keypad', () => {
    connect(midLeg);
    const tury = screen.getByRole('button', { name: 'Tury' });
    expect(tury.getAttribute('aria-expanded')).toBe('false');
    expect(tury.getAttribute('aria-controls')).toBe(panel().id);

    fireEvent.click(tury);
    expect(tury.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('region', { name: 'Klawiatura rzutek' })).toBeTruthy();
  });

  it('closes the panel with its close button and moves focus back to Tury', () => {
    connect(midLeg);
    const tury = screen.getByRole('button', { name: 'Tury' });
    fireEvent.click(tury);
    fireEvent.click(screen.getByRole('button', { name: 'Zamknij historię tur' }));
    expect(tury.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(tury);
  });

  it('shows the turn history and the leg tiles from legTurns', () => {
    connect(midLeg);
    const history = within(panel());
    expect(history.getByRole('table', { name: 'Historia tur: wynik po turze i punkty w turze' })).toBeTruthy();
    expect(within(history.getByText('Rzutek w legu').closest('dl') as HTMLElement).getByRole('definition').textContent).toBe('6');
    expect(within(history.getByText('Busty').closest('dl') as HTMLElement).getByRole('definition').textContent).toBe('1');
  });

  it('has a leg panel and Tury in a casual game', () => {
    connect(casual(['Anna', 'Bartek', 'Celina'], { id: MATCH_ID, eventSeq: 4, currentPlayerId: 'p1' }));
    expect(screen.getByRole('heading', { name: 'Historia tur' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tury' })).toBeTruthy();
  });

  it('has no leg panel and no Tury button in checkout practice', () => {
    connect(checkoutPractice(checkoutSession([], { target: 100, range: '51-100' }), { id: MATCH_ID, eventSeq: 1 }));
    expect(screen.queryByRole('button', { name: 'Tury' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /^Historia tur/ })).toBeNull();
  });

  it('has no Tury button before the first state', () => {
    render(<GameScreen matchId={MATCH_ID} />);
    expect(screen.queryByRole('button', { name: 'Tury' })).toBeNull();
  });
});

describe('Snajper', () => {
  const D20 = { segment: 20, multiplier: 2 } as const;
  const BULL = { segment: 25, multiplier: 2 } as const;
  const fresh = sniperPractice(sniperSession({ targets: [D20, BULL] }), { id: MATCH_ID, eventSeq: 3 });
  const missed = sniperPractice(sniperSession({ targets: [D20, BULL], currentDarts: 1 }), { id: MATCH_ID, eventSeq: 4 });
  const ended = sniperPractice(
    sniperSession({
      targets: [D20, BULL],
      targetIndex: 1,
      players: [
        {
          playerId: 'p1',
          results: [
            { hit: true, darts: 3 },
            { hit: false, darts: 4 },
          ],
        },
        {
          playerId: 'p2',
          results: [
            { hit: true, darts: 2 },
            { hit: true, darts: 1 },
          ],
        },
      ],
      ranking: [
        { playerId: 'p2', place: 1, targetsHit: 2, darts: 3 },
        { playerId: 'p1', place: 2, targetsHit: 1, darts: 7 },
      ],
    }),
    {
      id: MATCH_ID,
      eventSeq: 9,
      finishedAt: new Date(Date.now() + 60_000).toISOString(),
      editableUntil: new Date(Date.now() + 300_000).toISOString(),
    },
  );

  function sniperBodies(): unknown[] {
    return calls.filter((call) => call.url === `/api/matches/${MATCH_ID}/sniper/darts`).map((call) => call.body);
  }

  it('renders the Snajper view without the dart keypad', async () => {
    connect(fresh);
    expect(screen.getByRole('heading', { name: 'Snajper', level: 1 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pudło' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trafione D20' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Miss' })).toBeNull();
    expect(screen.queryByText('Free run')).toBeNull();
    await flush();
    expect(frequentCalls).toEqual([]);
    expect(summaryCalls).toEqual([]);
  });

  it('posts Space as a miss and Enter as a hit with the eventSeq', async () => {
    respond = () => Promise.resolve(json(201, missed));
    connect(fresh);
    fireEvent.keyDown(window, { key: ' ' });
    await vi.waitFor(() => expect(sniperBodies()).toEqual([{ hit: false, expectedSeq: 3 }]));
    expect(await screen.findByRole('heading', { name: 'Rzutki w polu D20 · 1 pudło' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Enter' });
    await vi.waitFor(() =>
      expect(sniperBodies()).toEqual([
        { hit: false, expectedSeq: 3 },
        { hit: true, expectedSeq: 4 },
      ]),
    );
  });

  it('posts the skip only after the confirmation', async () => {
    respond = () => Promise.resolve(json(201, { ...missed, eventSeq: 5 }));
    connect(missed);
    tap('Pomiń pole (✗)');
    expect(calls).toEqual([]);
    tap('Pomiń pole');
    await vi.waitFor(() => expect(calls).toEqual([{ url: `/api/matches/${MATCH_ID}/sniper/skip`, body: { expectedSeq: 4 } }]));
  });

  it('posts the new player order from an arrow in the edit mode', async () => {
    const movable = sniperPractice(sniperSession({ targets: [D20, BULL], movablePlayers: [true, true] }), {
      id: MATCH_ID,
      eventSeq: 3,
    });
    respond = () => Promise.resolve(json(201, { ...movable, eventSeq: 4 }));
    connect(movable);
    tap('Zmień kolejność');
    tap('Przesuń w dół: Anna');
    await vi.waitFor(() =>
      expect(calls).toEqual([{ url: `/api/matches/${MATCH_ID}/sniper/order`, body: { playerIds: ['p2', 'p1'], expectedSeq: 3 } }]),
    );
  });

  it('renders the end table of a finished game', () => {
    connect(ended);
    expect(screen.getByRole('heading', { name: 'Bartek wygrywa' })).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Wyniki gry' })).toBeTruthy();
    expect(screen.getByText('✗ (4)')).toBeTruthy();
    expect(screen.getByText('7 ✗')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pudło' })).toBeNull();
    expect(summaryCalls).toEqual([]);
  });

  it('links Zamknij of a finished game to the history it was opened from', () => {
    openedFromHistory();
    connect(ended);
    expect(linkTargets('Zamknij')).toEqual(['#/history']);
    expect(screen.queryByRole('link', { name: 'Na start' })).toBeNull();
  });

  it('links Na start of a finished game to the start screen without a remembered screen', () => {
    connect(ended);
    expect(linkTargets('Na start')).toEqual(['#/']);
    expect(screen.queryByRole('link', { name: 'Zamknij' })).toBeNull();
  });

  it('brings the game view back after Cofnij on the end view', async () => {
    const reopened = sniperPractice(
      sniperSession({
        targets: [D20, BULL],
        targetIndex: 1,
        players: [
          {
            playerId: 'p1',
            results: [
              { hit: true, darts: 3 },
              { hit: false, darts: 4 },
            ],
          },
          { playerId: 'p2', results: [{ hit: true, darts: 2 }] },
        ],
      }),
      { id: MATCH_ID, eventSeq: 10, currentPlayerId: 'p2' },
    );
    respond = () => Promise.resolve(json(200, { undoneThrowId: null, state: reopened }));
    connect(ended);
    fireEvent.click(screen.getByRole('button', { name: /^Cofnij/ }));
    await vi.waitFor(() => expect(calls).toEqual([{ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 9 } }]));
    expect(await screen.findByRole('button', { name: 'Trafione Bull' })).toBeTruthy();
    expect(screen.queryByRole('table', { name: 'Wyniki gry' })).toBeNull();
  });
});

describe('Finisher', () => {
  const ATTEMPTS_URL = `/api/matches/${MATCH_ID}/finisher/attempts`;
  const fresh = finisherPractice(finisherSession(), { id: MATCH_ID, eventSeq: 3 });
  const failed = finisherPractice(finisherSession({ currentAttempts: 1 }), { id: MATCH_ID, eventSeq: 4 });
  const ended = finisherPractice(
    finisherSession({
      targetIndex: 1,
      players: [
        {
          playerId: 'p1',
          results: [
            { closed: true, attempts: 3 },
            { closed: false, attempts: 4 },
          ],
        },
        {
          playerId: 'p2',
          results: [
            { closed: true, attempts: 2 },
            { closed: true, attempts: 1 },
          ],
        },
      ],
      ranking: [
        { playerId: 'p2', place: 1, targetsClosed: 2, attempts: 3 },
        { playerId: 'p1', place: 2, targetsClosed: 1, attempts: 7 },
      ],
    }),
    {
      id: MATCH_ID,
      eventSeq: 9,
      finishedAt: new Date(Date.now() + 60_000).toISOString(),
      editableUntil: new Date(Date.now() + 300_000).toISOString(),
    },
  );

  it('renders the Finisher view without the dart keypad and extra requests', async () => {
    connect(fresh);
    expect(screen.getByRole('heading', { name: 'Finisher', level: 1 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Udało się 121' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Klawiatura rzutek' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Potrójne pudło' })).toBeNull();
    expect(screen.queryByText('Free run')).toBeNull();
    await flush();
    expect(frequentCalls).toEqual([]);
    expect(summaryCalls).toEqual([]);
  });

  it('posts Space as a failed attempt and Enter as a success with the eventSeq', async () => {
    respond = () => Promise.resolve(json(201, failed));
    connect(fresh);
    fireEvent.keyDown(window, { key: ' ' });
    await vi.waitFor(() => expect(calls).toEqual([{ url: ATTEMPTS_URL, body: { success: false, expectedSeq: 3 } }]));
    expect(await screen.findByRole('heading', { name: 'Podejścia do zakończenia 121 · 1 nieudane' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 't' });
    fireEvent.keyDown(window, { key: 'Enter' });
    await vi.waitFor(() =>
      expect(calls).toEqual([
        { url: ATTEMPTS_URL, body: { success: false, expectedSeq: 3 } },
        { url: ATTEMPTS_URL, body: { success: true, expectedSeq: 4 } },
      ]),
    );
  });

  it('posts the skip only after the confirmation', async () => {
    respond = () => Promise.resolve(json(201, { ...failed, eventSeq: 5 }));
    connect(failed);
    tap('Pomiń zakończenie (✗)');
    fireEvent.keyDown(window, { key: ' ' });
    fireEvent.keyDown(window, { key: 'Enter' });
    await flush();
    expect(calls).toEqual([]);
    tap('Pomiń zakończenie');
    await vi.waitFor(() => expect(calls).toEqual([{ url: `/api/matches/${MATCH_ID}/finisher/skip`, body: { expectedSeq: 4 } }]));
  });

  it('posts only the new checkout order in the edit mode', async () => {
    const movable = finisherPractice(finisherSession({ movableTargets: [true, true] }), { id: MATCH_ID, eventSeq: 3 });
    respond = () => Promise.resolve(json(201, { ...movable, eventSeq: 4 }));
    connect(movable);
    tap('Zmień kolejność');
    fireEvent.keyDown(window, { key: ' ' });
    fireEvent.keyDown(window, { key: 'Enter' });
    tap('Przesuń 121 w prawo');
    await vi.waitFor(() =>
      expect(calls).toEqual([{ url: `/api/matches/${MATCH_ID}/finisher/order`, body: { targets: [40, 121], expectedSeq: 3 } }]),
    );
  });

  it('renders the end table of a finished game without a summary request', async () => {
    connect(ended);
    expect(screen.getByRole('heading', { name: 'Bartek wygrywa' })).toBeTruthy();
    expect(screen.getByText('✗ (4)')).toBeTruthy();
    expect(screen.getByText('7 ✗')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nie udało się' })).toBeNull();
    await flush();
    expect(summaryCalls).toEqual([]);
  });

  it('undoes the last attempt of a finished game', async () => {
    const reopened = finisherPractice(finisherSession({ targetIndex: 1 }), { id: MATCH_ID, eventSeq: 10, currentPlayerId: 'p2' });
    respond = () => Promise.resolve(json(200, { undoneThrowId: null, state: reopened }));
    connect(ended);
    fireEvent.click(screen.getByRole('button', { name: /^Cofnij/ }));
    expect(await screen.findByRole('button', { name: 'Udało się 40' })).toBeTruthy();
    expect(calls).toEqual([{ url: `/api/matches/${MATCH_ID}/undo`, body: { expectedSeq: 9 } }]);
  });
});
