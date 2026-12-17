import { randomUUID } from 'node:crypto';
import {
  ApiError,
  LiveMessage,
  MatchListItem,
  MatchSnapshot,
  MatchSummary,
  SpectatorList,
  StaleStateError,
  UndoResult,
  type FinisherTarget,
} from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchEventType } from '../db/database.js';
import { effectiveFinisherSteps } from '../replay.js';
import type { LogEntry } from '../store/store.js';
import {
  LEG_301,
  abandon,
  countRows,
  createGame,
  createPlayer,
  createPlayers,
  endPractice,
  finisherAttempt,
  finisherOrder,
  finisherSkip,
  flagThrow,
  getMatch,
  hitEvent,
  listMatches,
  postThrow,
  restMiss,
  resume,
  setup,
  sniperDart,
  sniperOrder,
  sniperSkip,
  throwDarts,
  undo,
  verifyThrow,
  type TestApp,
} from '../test-helpers.js';

// Typy ws nie są zależnością pakietu, więc opisujemy tylko to, czego używa test.
interface TestSocket {
  on(event: 'message', listener: (data: Buffer) => void): void;
  terminate(): void;
}

type Step = 'close' | 'fail' | 'skip';

const THREE_TARGETS = [121, 40, 87];
const TWO_TARGETS = [121, 40];
const START = '2026-12-17T20:00:00.000Z';

let t: TestApp;
let anna: string;
let bartek: string;
let celina: string;
let darek: string;
let ewa: string;
let filip: string;
const sockets: TestSocket[] = [];

async function start(): Promise<void> {
  t = await setup();
  [anna, bartek, celina, darek, ewa, filip] = (await createPlayers(t.app, 6)) as [string, string, string, string, string, string];
}

beforeEach(start);
afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.terminate();
  }
  await t.close();
  vi.useRealTimers();
});

// Aplikacja bierze zegar przy starcie, więc test z udawanym czasem startuje ją od nowa.
async function useClock(): Promise<void> {
  await t.close();
  vi.useFakeTimers({ toFake: ['Date'] });
  at(START);
  await start();
}

function at(time: string): void {
  vi.setSystemTime(new Date(time));
}

function after(seconds: number): string {
  return new Date(Date.parse(START) + seconds * 1000).toISOString();
}

function finisher(playerIds: readonly string[], targets: readonly FinisherTarget[] = TWO_TARGETS) {
  return createGame(t.app, { type: 'practice', practiceMode: 'finisher', playerIds, finisherTargets: targets });
}

function sniper(playerIds: readonly string[]) {
  const sniperTargets = [
    { segment: 20, multiplier: 2 },
    { segment: 25, multiplier: 2 },
  ];
  return createGame(t.app, { type: 'practice', practiceMode: 'sniper', playerIds, sniperTargets });
}

function checkouts(playerId: string) {
  return createGame(t.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [playerId], checkoutRange: '2-50' });
}

function ok(response: { statusCode: number; json(): unknown }): MatchSnapshot {
  expect(response.statusCode).toBe(201);
  return MatchSnapshot.parse(response.json());
}

async function attemptOk(matchId: string, success: boolean): Promise<MatchSnapshot> {
  return ok(await finisherAttempt(t.app, matchId, success));
}

async function skipOk(matchId: string): Promise<MatchSnapshot> {
  return ok(await finisherSkip(t.app, matchId));
}

async function orderOk(matchId: string, payload: object): Promise<MatchSnapshot> {
  return ok(await finisherOrder(t.app, matchId, payload));
}

async function undoOk(matchId: string): Promise<MatchSnapshot> {
  const response = await undo(t.app, matchId);
  expect(response.statusCode).toBe(200);
  const result = UndoResult.parse(response.json());
  expect(result.undoneThrowId).toBeNull();
  return result.state;
}

async function play(matchId: string, steps: readonly Step[], tick?: () => void): Promise<MatchSnapshot[]> {
  const states: MatchSnapshot[] = [];
  for (const step of steps) {
    tick?.();
    states.push(step === 'skip' ? await skipOk(matchId) : await attemptOk(matchId, step === 'close'));
  }
  return states;
}

function expectError(response: { statusCode: number; json(): unknown }, statusCode: number, code: string) {
  expect(response.statusCode).toBe(statusCode);
  expect(ApiError.parse(response.json()).error).toBe(code);
}

async function logRows(matchId: string) {
  return t.db
    .selectFrom('match_events')
    .select(['seq', 'type', 'success', 'finisher_order'])
    .where('match_id', '=', matchId)
    .orderBy('seq')
    .execute();
}

async function storedTargets(matchId: string): Promise<string | null> {
  const row = await t.db.selectFrom('matches').select('finisher_targets').where('id', '=', matchId).executeTakeFirstOrThrow();
  return row.finisher_targets;
}

function appendRow(matchId: string, seq: number, type: MatchEventType, success: number | null) {
  return t.db.insertInto('match_events').values({ match_id: matchId, seq, type, success, created_at: new Date().toISOString() }).execute();
}

async function subscribe(matchId: string): Promise<unknown[]> {
  const messages: unknown[] = [];
  const socket: TestSocket = await t.app.injectWS(
    `/matches/${matchId}/live`,
    {},
    {
      onInit(ws: TestSocket) {
        ws.on('message', (data) => messages.push(JSON.parse(data.toString())));
      },
    },
  );
  sockets.push(socket);
  await vi.waitFor(() => expect(messages).toHaveLength(1));
  return messages;
}

async function messagesFrom(messages: readonly unknown[], from: number, count: number): Promise<LiveMessage[]> {
  await vi.waitFor(() => expect(messages).toHaveLength(from + count));
  return messages.slice(from).map((message) => LiveMessage.parse(message));
}

// Trzy komendy Finishera z poprawnym body dla gry z graczami anna i bartek.
function commands(matchId: string, extra: object = {}) {
  return [
    () => finisherAttempt(t.app, matchId, true, extra),
    () => finisherSkip(t.app, matchId, extra),
    () => finisherOrder(t.app, matchId, { playerIds: [bartek, anna], ...extra }),
  ];
}

// Cel 121: Anna zamyka w 2. próbie, Bartek w 1., Celina pomija po 1 nieudanej. Cel 40: Anna w 1., Bartek w 2., Celina w 1.
// Anna i Bartek mają po 3 próby, więc dzielą 1. miejsce. Celina ma mniej prób, ale pominięty cel daje jej 3. miejsce.
const TIED_GAME: readonly Step[] = ['fail', 'close', 'close', 'fail', 'skip', 'close', 'fail', 'close', 'close'];

describe('POST /matches with practiceMode finisher', () => {
  it.each([
    ['1 player', 1],
    ['6 players', 6],
  ])('creates a game for %s', async (_name, count) => {
    const playerIds = [anna, bartek, celina, darek, ewa, filip].slice(0, count);
    const state = MatchSnapshot.parse(await finisher(playerIds, THREE_TARGETS));
    expect(state).toEqual({
      id: state.id,
      type: 'practice',
      practiceMode: 'finisher',
      startingScore: null,
      legsToWin: null,
      countsToStats: false,
      createdAt: state.createdAt,
      finished: false,
      status: 'in_progress',
      abandonment: null,
      endedAt: null,
      finishedAt: null,
      editableUntil: null,
      round: null,
      startedAt: null,
      legStartedAt: null,
      pausedMs: 0,
      legPausedMs: 0,
      eventSeq: 0,
      currentPlayerId: anna,
      legIndex: 0,
      turnIndex: 0,
      currentDarts: [],
      legTurns: [],
      players: state.players,
      winnerId: null,
      placements: [],
      freeRun: null,
      checkouts: null,
      sniper: null,
      finisher: {
        targets: THREE_TARGETS,
        targetIndex: 0,
        currentAttempts: 0,
        players: playerIds.map((playerId) => ({ playerId, results: [] })),
        ranking: [],
        movablePlayers: playerIds.map(() => true),
        movableTargets: [true, true, true],
      },
      tournament: null,
      lastTurnThrows: [],
      awaitingReview: false,
    });
    expect(state.players.map((player) => player.id)).toEqual(playerIds);
    for (const player of state.players) {
      expect(player).toMatchObject({ remaining: null, legsWon: null, place: null, dartsThrownInLeg: 0 });
    }
    expect(await storedTargets(state.id)).toBe('121,40,87');
    expect(await getMatch(t.app, state.id)).toEqual(state);
  });

  it('stores no targets and gives no finisher block in the other modes', async () => {
    const games = [
      await createGame(t.app, { type: 'match', playerIds: [anna, bartek] }),
      await createGame(t.app, { type: 'casual', playerIds: [anna, bartek, celina] }),
      await createGame(t.app, { type: 'practice', practiceMode: 'solo_501', playerIds: [anna] }),
      await createGame(t.app, { type: 'practice', practiceMode: 'free_run', playerIds: [anna] }),
      await checkouts(anna),
      await sniper([anna]),
    ];
    for (const state of games) {
      expect(state.finisher).toBeNull();
      expect(await storedTargets(state.id)).toBeNull();
    }
  });

  it.each<[string, object]>([
    ['a duplicate target', { practiceMode: 'finisher', finisherTargets: [121, 40, 121] }],
    ['1 target', { practiceMode: 'finisher', finisherTargets: [121] }],
    ['7 targets', { practiceMode: 'finisher', finisherTargets: [2, 3, 4, 5, 6, 7, 8] }],
    ...[1, 171, 159, 162, 163, 165, 166, 168, 169].map((score): [string, object] => [
      `the score ${score}`,
      { practiceMode: 'finisher', finisherTargets: [40, score] },
    ]),
    ['no targets', { practiceMode: 'finisher' }],
    ['targets in Solo 501', { practiceMode: 'solo_501', finisherTargets: TWO_TARGETS }],
  ])('rejects %s with 400 and stores nothing', async (_name, payload) => {
    const response = await t.app.inject({ method: 'POST', url: '/matches', payload: { type: 'practice', playerIds: [anna], ...payload } });
    expectError(response, 400, 'invalid_request');
    expect(await countRows(t.db, 'matches')).toBe(0);
  });

  it('rejects 7 players with 400 and stores nothing', async () => {
    const { id: gosia } = await createPlayer(t.app, 'Gosia');
    const playerIds = [anna, bartek, celina, darek, ewa, filip, gosia];
    const payload = { type: 'practice', practiceMode: 'finisher', playerIds, finisherTargets: TWO_TARGETS };
    expectError(await t.app.inject({ method: 'POST', url: '/matches', payload }), 400, 'invalid_request');
    expect(await countRows(t.db, 'matches')).toBe(0);
  });
});

describe('a full Finisher game', () => {
  it('plays 3 players on 2 targets with a skip and a tie for 1st place', async () => {
    await useClock();
    const { id } = await finisher([anna, bartek, celina]);
    let second = 0;
    const states = await play(id, TIED_GAME, () => at(after(++second)));

    expect(states[0]).toMatchObject({
      currentPlayerId: anna,
      startedAt: after(1),
      legStartedAt: after(1),
      finisher: { targetIndex: 0, currentAttempts: 1 },
    });
    expect(states[1]).toMatchObject({ currentPlayerId: bartek, finisher: { targetIndex: 0, currentAttempts: 0 } });
    expect(states[1]?.finisher?.players[0]?.results).toEqual([{ closed: true, attempts: 2 }]);
    expect(states[4]).toMatchObject({ currentPlayerId: anna, finisher: { targetIndex: 1, currentAttempts: 0 } });
    expect(states[4]?.finisher?.players[2]?.results).toEqual([{ closed: false, attempts: 1 }]);
    expect(states[7]).toMatchObject({ status: 'in_progress', currentPlayerId: celina });

    const state = states.at(-1) as MatchSnapshot;
    expect(state).toMatchObject({
      finished: true,
      status: 'finished',
      eventSeq: 9,
      currentPlayerId: null,
      startedAt: after(1),
      legStartedAt: after(1),
      pausedMs: 0,
      legPausedMs: 0,
      finishedAt: after(9),
      editableUntil: after(9 + 5 * 60),
      winnerId: null,
      placements: [
        { playerId: anna, place: 1 },
        { playerId: bartek, place: 1 },
        { playerId: celina, place: 3 },
      ],
    });
    expect(state.finisher).toEqual({
      targets: TWO_TARGETS,
      targetIndex: 1,
      currentAttempts: 0,
      players: [
        {
          playerId: anna,
          results: [
            { closed: true, attempts: 2 },
            { closed: true, attempts: 1 },
          ],
        },
        {
          playerId: bartek,
          results: [
            { closed: true, attempts: 1 },
            { closed: true, attempts: 2 },
          ],
        },
        {
          playerId: celina,
          results: [
            { closed: false, attempts: 1 },
            { closed: true, attempts: 1 },
          ],
        },
      ],
      ranking: [
        { playerId: anna, place: 1, targetsClosed: 2, attempts: 3 },
        { playerId: bartek, place: 1, targetsClosed: 2, attempts: 3 },
        { playerId: celina, place: 3, targetsClosed: 1, attempts: 2 },
      ],
      movablePlayers: [false, false, false],
      movableTargets: [false, false],
    });
    expect(state.players.map((player) => [player.place, player.dartsThrownInLeg])).toEqual([
      [1, 0],
      [1, 0],
      [3, 0],
    ]);
    expect(await getMatch(t.app, id)).toEqual(state);
  });

  it('plays 6 players to the end with places 1 to 6', async () => {
    const playerIds = [anna, bartek, celina, darek, ewa, filip];
    const { id } = await finisher(playerIds);
    // Na pierwszym celu każdy kolejny gracz ma o jedną nieudaną próbę więcej, a drugi wszyscy zamykają od razu.
    const firstTarget = playerIds.flatMap((_, failures) => [...Array<Step>(failures).fill('fail'), 'close' as const]);
    const state = (await play(id, [...firstTarget, ...Array<Step>(6).fill('close')])).at(-1);

    expect(state).toMatchObject({ status: 'finished', winnerId: anna });
    expect(state?.placements).toEqual(playerIds.map((playerId, index) => ({ playerId, place: index + 1 })));
    expect(state?.players.map((player) => [player.id, player.place])).toEqual(playerIds.map((playerId, index) => [playerId, index + 1]));
    expect(state?.finisher?.ranking).toEqual(
      playerIds.map((playerId, index) => ({ playerId, place: index + 1, targetsClosed: 2, attempts: index + 2 })),
    );
    expect(await getMatch(t.app, id)).toEqual(state);
  });

  it('counts closed pauses since the first step and not before it', async () => {
    await useClock();
    const { id } = await finisher([anna]);
    at(after(5));
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    at(after(20));
    expect((await resume(t.app, id)).statusCode).toBe(200);
    at(after(30));
    await skipOk(id);
    at(after(40));
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    at(after(100));
    const response = await resume(t.app, id);
    expect(response.statusCode).toBe(200);
    expect(MatchSnapshot.parse(response.json())).toMatchObject({
      status: 'in_progress',
      startedAt: after(30),
      legStartedAt: after(30),
      pausedMs: 60_000,
      legPausedMs: 60_000,
    });
  });
});

describe('Finisher messages over the WebSocket', () => {
  it('sends the domain events before state_updated with the same eventSeq', async () => {
    const { id } = await finisher([anna]);
    const messages = await subscribe(id);

    const failed = await attemptOk(id, false);
    expect(await messagesFrom(messages, 1, 2)).toEqual([
      { type: 'finisher_failed', matchId: id, eventSeq: 1, playerId: anna, targetIndex: 0, attempts: 1 },
      { type: 'state_updated', matchId: id, eventSeq: 1, state: failed },
    ]);

    const closed = await attemptOk(id, true);
    expect(await messagesFrom(messages, 3, 3)).toEqual([
      { type: 'finisher_closed', matchId: id, eventSeq: 2, playerId: anna, targetIndex: 0, attempts: 2 },
      { type: 'finisher_target_started', matchId: id, eventSeq: 2, targetIndex: 1, target: 40 },
      { type: 'state_updated', matchId: id, eventSeq: 2, state: closed },
    ]);

    const last = await skipOk(id);
    expect(await messagesFrom(messages, 6, 3)).toEqual([
      { type: 'finisher_skipped', matchId: id, eventSeq: 3, playerId: anna, targetIndex: 1, attempts: 0 },
      { type: 'finisher_finished', matchId: id, eventSeq: 3, ranking: [{ playerId: anna, place: 1, targetsClosed: 1, attempts: 2 }] },
      { type: 'state_updated', matchId: id, eventSeq: 3, state: last },
    ]);
  });

  it('sends only state_updated on undo', async () => {
    const { id } = await finisher([anna]);
    await attemptOk(id, true);
    const messages = await subscribe(id);
    const state = await undoOk(id);
    expect(await messagesFrom(messages, 1, 1)).toEqual([{ type: 'state_updated', matchId: id, eventSeq: 2, state }]);
    // Następna komenda pokazuje, że po cofnięciu nie przyszło nic więcej.
    await attemptOk(id, false);
    expect((await messagesFrom(messages, 2, 2)).map((message) => message.type)).toEqual(['finisher_failed', 'state_updated']);
  });
});

describe('POST /matches/:id/undo in Finisher', () => {
  it('goes back across a player boundary', async () => {
    const { id } = await finisher([anna, bartek]);
    await play(id, ['fail', 'close']);
    const state = await undoOk(id);
    expect(state).toMatchObject({ currentPlayerId: anna, finisher: { targetIndex: 0, currentAttempts: 1 } });
    expect(state.finisher?.players.map((player) => player.results)).toEqual([[], []]);
  });

  it('goes back across a target boundary', async () => {
    const { id } = await finisher([anna, bartek]);
    await play(id, ['close', 'fail', 'close']);
    const state = await undoOk(id);
    expect(state).toMatchObject({ currentPlayerId: bartek, finisher: { targetIndex: 0, currentAttempts: 1 } });
    expect(state.finisher?.players.map((player) => player.results)).toEqual([[{ closed: true, attempts: 1 }], []]);
  });

  it('undoes a skip', async () => {
    const { id } = await finisher([anna, bartek]);
    await play(id, ['fail', 'skip']);
    const state = await undoOk(id);
    expect(state).toMatchObject({ currentPlayerId: anna, finisher: { targetIndex: 0, currentAttempts: 1 } });
    expect(state.finisher?.players[0]?.results).toEqual([]);
  });

  it('undoes both reorders back to the previous order', async () => {
    const { id } = await finisher([anna, bartek, celina], THREE_TARGETS);
    await play(id, ['close', 'close', 'close']);
    await orderOk(id, { playerIds: [celina, bartek, anna] });
    await orderOk(id, { targets: [121, 87, 40] });

    const targets = await undoOk(id);
    expect(targets.finisher?.targets).toEqual(THREE_TARGETS);
    expect(targets).toMatchObject({ currentPlayerId: celina, players: [{ id: celina }, { id: bartek }, { id: anna }] });
    const players = await undoOk(id);
    expect(players).toMatchObject({ currentPlayerId: anna, players: [{ id: anna }, { id: bartek }, { id: celina }] });
    expect(players.finisher?.players.map((player) => player.playerId)).toEqual([anna, bartek, celina]);
  });

  it('reopens a finished game inside the lock and answers 409 match_locked after it', async () => {
    await useClock();
    const { id } = await finisher([anna, bartek]);
    at(after(1));
    await play(id, ['close', 'close', 'close', 'close']);
    at(after(1 + 5 * 60 - 1));
    const reopened = await undoOk(id);
    expect(reopened).toMatchObject({
      finished: false,
      status: 'in_progress',
      finishedAt: null,
      editableUntil: null,
      currentPlayerId: bartek,
      winnerId: null,
      placements: [],
      finisher: { targetIndex: 1, ranking: [] },
    });
    expect(reopened.players.map((player) => player.place)).toEqual([null, null]);

    at(after(400));
    expect(await attemptOk(id, true)).toMatchObject({
      status: 'finished',
      finishedAt: after(400),
      editableUntil: after(400 + 5 * 60),
    });

    at(after(400 + 5 * 60));
    const rows = await logRows(id);
    expectError(await undo(t.app, id), 409, 'match_locked');
    expect(await logRows(id)).toEqual(rows);
  });

  it('answers 409 nothing_to_undo in a new game and after every step is undone', async () => {
    const { id } = await finisher([anna]);
    expectError(await undo(t.app, id), 409, 'nothing_to_undo');
    await play(id, ['fail', 'skip']);
    await undoOk(id);
    await undoOk(id);
    expectError(await undo(t.app, id), 409, 'nothing_to_undo');
    expect((await logRows(id)).map((row) => row.type)).toEqual([
      'finisher_attempt',
      'finisher_skipped',
      'finisher_step_undone',
      'finisher_step_undone',
    ]);
  });

  it('answers 409 stale_state before match_abandoned and stores nothing', async () => {
    const { id } = await finisher([anna]);
    await attemptOk(id, false);
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    expectError(await undo(t.app, id, { expectedSeq: 1 }), 409, 'stale_state');
    expectError(await undo(t.app, id, { expectedSeq: 2 }), 409, 'match_abandoned');
    expect(await logRows(id)).toHaveLength(2);
  });

  it('only appends rows to the log', async () => {
    const { id } = await finisher([anna, bartek]);
    let previous = await logRows(id);
    for (const command of [
      () => finisherAttempt(t.app, id, true),
      () => finisherAttempt(t.app, id, false),
      () => finisherSkip(t.app, id),
      () => undo(t.app, id),
      () => undo(t.app, id),
      () => finisherAttempt(t.app, id, false),
    ]) {
      expect((await command()).statusCode).toBeLessThan(300);
      const rows = await logRows(id);
      expect(rows).toHaveLength(previous.length + 1);
      expect(rows.slice(0, -1)).toEqual(previous);
      previous = rows;
    }
    expect(previous.map(({ seq, type, success }) => [seq, type, success])).toEqual([
      [1, 'finisher_attempt', 1],
      [2, 'finisher_attempt', 0],
      [3, 'finisher_skipped', null],
      [4, 'finisher_step_undone', null],
      [5, 'finisher_step_undone', null],
      [6, 'finisher_attempt', 0],
    ]);
    expect(await getMatch(t.app, id)).toMatchObject({ currentPlayerId: bartek, finisher: { currentAttempts: 1 } });
  });
});

describe('POST /matches/:id/finisher/order', () => {
  it('reorders players and targets and plays to the end in the new order', async () => {
    const { id } = await finisher([anna, bartek, celina], THREE_TARGETS);
    const first = await attemptOk(id, true);
    expect(first.finisher).toMatchObject({ movablePlayers: [false, true, true], movableTargets: [false, true, true] });

    const reordered = await orderOk(id, { playerIds: [anna, celina, bartek], expectedSeq: 1 });
    expect(reordered).toMatchObject({
      eventSeq: 2,
      currentPlayerId: celina,
      players: [{ id: anna }, { id: celina }, { id: bartek }],
      finisher: { targetIndex: 0, movablePlayers: [false, true, true], movableTargets: [false, true, true] },
    });
    expect(reordered.finisher?.players).toEqual([
      { playerId: anna, results: [{ closed: true, attempts: 1 }] },
      { playerId: celina, results: [] },
      { playerId: bartek, results: [] },
    ]);
    expect(await getMatch(t.app, id)).toEqual(reordered);

    await play(id, ['close', 'close']);
    const targets = await orderOk(id, { targets: [121, 87, 40] });
    expect(targets.finisher).toMatchObject({ targets: [121, 87, 40], targetIndex: 1, movableTargets: [false, true, true] });

    const last = (await play(id, ['close', 'close', 'fail', 'close', 'close', 'close', 'close'])).at(-1) as MatchSnapshot;
    expect(last).toMatchObject({
      status: 'finished',
      winnerId: null,
      placements: [
        { playerId: anna, place: 1 },
        { playerId: celina, place: 1 },
        { playerId: bartek, place: 3 },
      ],
    });
    expect(last.players.map((player) => [player.id, player.place])).toEqual([
      [anna, 1],
      [celina, 1],
      [bartek, 3],
    ]);
    expect(await storedTargets(id)).toBe('121,40,87');
  });

  it('only appends rows and keeps the starting targets in matches.finisher_targets', async () => {
    const { id } = await finisher([anna, bartek], THREE_TARGETS);
    await orderOk(id, { playerIds: [bartek, anna] });
    await orderOk(id, { targets: [87, 40, 121] });
    await undoOk(id);
    expect(await logRows(id)).toEqual([
      { seq: 1, type: 'finisher_players_reordered', success: null, finisher_order: `${bartek},${anna}` },
      { seq: 2, type: 'finisher_targets_reordered', success: null, finisher_order: '87,40,121' },
      { seq: 3, type: 'finisher_step_undone', success: null, finisher_order: null },
    ]);
    expect(await storedTargets(id)).toBe('121,40,87');
    expect((await getMatch(t.app, id)).finisher?.targets).toEqual(THREE_TARGETS);
  });

  it('announces a new current target from the second target on and sends only state_updated otherwise', async () => {
    const { id } = await finisher([anna], [121, 40, 87, 100]);
    const messages = await subscribe(id);
    const first = await orderOk(id, { targets: [40, 121, 87, 100] });
    expect(await messagesFrom(messages, 1, 1)).toEqual([{ type: 'state_updated', matchId: id, eventSeq: 1, state: first }]);
    await attemptOk(id, true);
    await messagesFrom(messages, 2, 3);

    const current = await orderOk(id, { targets: [40, 87, 121, 100] });
    expect(await messagesFrom(messages, 5, 2)).toEqual([
      { type: 'finisher_target_started', matchId: id, eventSeq: 3, targetIndex: 1, target: 87 },
      { type: 'state_updated', matchId: id, eventSeq: 3, state: current },
    ]);
    const later = await orderOk(id, { targets: [40, 87, 100, 121] });
    expect(await messagesFrom(messages, 7, 1)).toEqual([{ type: 'state_updated', matchId: id, eventSeq: 4, state: later }]);
  });

  it('sends only state_updated for a player reorder', async () => {
    const { id } = await finisher([anna, bartek]);
    const messages = await subscribe(id);
    const state = await orderOk(id, { playerIds: [bartek, anna] });
    expect(await messagesFrom(messages, 1, 1)).toEqual([{ type: 'state_updated', matchId: id, eventSeq: 1, state }]);
  });

  it('does not start the game time on a reorder', async () => {
    await useClock();
    const { id } = await finisher([anna, bartek]);
    at(after(5));
    expect(await orderOk(id, { playerIds: [bartek, anna] })).toMatchObject({ startedAt: null, legStartedAt: null });
    at(after(10));
    expect(await attemptOk(id, false)).toMatchObject({ startedAt: after(10), legStartedAt: after(10) });
  });

  it.each<[string, (ids: { anna: string; bartek: string; celina: string; darek: string }) => object]>([
    ['a started player', (p) => ({ playerIds: [p.bartek, p.anna, p.celina] })],
    ['the current target after an attempt', () => ({ targets: [40, 121, 87] })],
    ['an unchanged player order', (p) => ({ playerIds: [p.anna, p.bartek, p.celina] })],
    ['an unchanged target order', () => ({ targets: THREE_TARGETS })],
    ['an unknown player', (p) => ({ playerIds: [p.anna, p.celina, p.darek] })],
    ['a missing player', (p) => ({ playerIds: [p.anna, p.celina] })],
    ['an unknown target', () => ({ targets: [121, 87, 100] })],
    ['a missing target', () => ({ targets: [121, 87] })],
  ])('answers 409 invalid_order for %s and stores nothing', async (_name, payload) => {
    const { id } = await finisher([anna, bartek, celina], THREE_TARGETS);
    await attemptOk(id, false);
    expectError(await finisherOrder(t.app, id, payload({ anna, bartek, celina, darek })), 409, 'invalid_order');
    expect(await logRows(id)).toHaveLength(1);
  });

  it('answers 409 invalid_order for a played target', async () => {
    const { id } = await finisher([anna], THREE_TARGETS);
    await attemptOk(id, true);
    expectError(await finisherOrder(t.app, id, { targets: [40, 121, 87] }), 409, 'invalid_order');
    expect((await orderOk(id, { targets: [121, 87, 40] })).finisher?.targets).toEqual([121, 87, 40]);
  });

  it.each([
    ['both lists', () => ({ playerIds: [bartek, anna], targets: [40, 121] })],
    ['neither list', () => ({})],
    ['duplicate players', () => ({ playerIds: [anna, anna] })],
    ['duplicate targets', () => ({ targets: [40, 40] })],
    ['an impossible target', () => ({ targets: [40, 159] })],
    ['a negative expectedSeq', () => ({ playerIds: [bartek, anna], expectedSeq: -1 })],
  ])('rejects %s with 400', async (_name, payload) => {
    const { id } = await finisher([anna, bartek]);
    expectError(await finisherOrder(t.app, id, payload()), 400, 'invalid_request');
    expect(await logRows(id)).toEqual([]);
  });
});

describe('Finisher command errors', () => {
  it('answers 404 for an unknown game, after the body check', async () => {
    for (const command of commands('nope')) {
      expectError(await command(), 404, 'not_found');
    }
    const payload = { success: 'yes' };
    expectError(await t.app.inject({ method: 'POST', url: '/matches/nope/finisher/attempts', payload }), 400, 'invalid_request');
  });

  it('answers 409 not_finisher in other games, also with an old expectedSeq', async () => {
    const games = [
      await createGame(t.app, { type: 'match', playerIds: [anna, bartek] }),
      await checkouts(anna),
      await sniper([anna, bartek]),
    ];
    for (const { id } of games) {
      for (const command of [...commands(id), ...commands(id, { expectedSeq: 9 })]) {
        expectError(await command(), 409, 'not_finisher');
      }
      expect(await logRows(id)).toEqual([]);
    }
  });

  it('answers 409 not_sniper for Snajper commands in a Finisher game', async () => {
    const { id } = await finisher([anna, bartek]);
    expectError(await sniperDart(t.app, id, true), 409, 'not_sniper');
    expectError(await sniperSkip(t.app, id), 409, 'not_sniper');
    expectError(await sniperOrder(t.app, id, { playerIds: [bartek, anna] }), 409, 'not_sniper');
    expect(await logRows(id)).toEqual([]);
  });

  it('answers 409 match_finished after the end and stores nothing', async () => {
    const { id } = await finisher([anna, bartek]);
    await play(id, ['close', 'close', 'close', 'close']);
    for (const command of [...commands(id), () => finisherOrder(t.app, id, { targets: [40, 121] })]) {
      expectError(await command(), 409, 'match_finished');
    }
    expectError(await abandon(t.app, id, { playerId: anna }), 409, 'match_finished');
    expect(await logRows(id)).toHaveLength(4);
  });

  it('answers 409 match_abandoned while abandoned and 201 after resume', async () => {
    const { id } = await finisher([anna, bartek]);
    await attemptOk(id, false);
    expect((await abandon(t.app, id, { playerId: bartek, reason: 'przerwa' })).statusCode).toBe(200);
    for (const command of commands(id)) {
      expectError(await command(), 409, 'match_abandoned');
    }
    for (const command of commands(id, { expectedSeq: 1 })) {
      expectError(await command(), 409, 'stale_state');
    }
    expect(await logRows(id)).toHaveLength(2);

    const resumed = await resume(t.app, id);
    expect(resumed.statusCode).toBe(200);
    expect(MatchSnapshot.parse(resumed.json())).toMatchObject({
      status: 'in_progress',
      currentPlayerId: anna,
      finisher: { currentAttempts: 1 },
    });
    expect((await attemptOk(id, true)).currentPlayerId).toBe(bartek);
  });

  it('answers 409 stale_state with the current state for an old expectedSeq', async () => {
    const { id } = await finisher([anna, bartek]);
    const state = ok(await finisherAttempt(t.app, id, false, { expectedSeq: 0 }));
    for (const command of commands(id, { expectedSeq: 0 })) {
      const response = await command();
      expect(response.statusCode).toBe(409);
      expect(StaleStateError.parse(response.json()).state).toEqual(state);
    }
    expect(await logRows(id)).toHaveLength(1);
  });

  it('stores one of two equal attempts sent at once', async () => {
    const { id } = await finisher([anna]);
    const responses = await Promise.all([1, 2].map(() => finisherAttempt(t.app, id, false, { expectedSeq: 0 })));
    expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    const rejected = responses.find((response) => response.statusCode === 409);
    expect(StaleStateError.parse(rejected?.json()).error).toBe('stale_state');
    expect(await logRows(id)).toHaveLength(1);
    expect((await getMatch(t.app, id)).finisher?.currentAttempts).toBe(1);
  });

  it.each([
    ['an empty body', {}],
    ['a string', { success: 'yes' }],
    ['a number', { success: 1 }],
    ['a negative expectedSeq', { success: true, expectedSeq: -1 }],
  ])('rejects an attempt with %s with 400', async (_name, payload) => {
    const { id } = await finisher([anna]);
    expectError(await t.app.inject({ method: 'POST', url: `/matches/${id}/finisher/attempts`, payload }), 400, 'invalid_request');
    expect(await logRows(id)).toEqual([]);
  });

  it('reads the skip body leniently', async () => {
    const { id } = await finisher([anna]);
    const response = await t.app.inject({
      method: 'POST',
      url: `/matches/${id}/finisher/skip`,
      headers: { 'content-type': 'application/json' },
      payload: '{bad',
    });
    expect(ok(response).finisher?.targetIndex).toBe(1);
    expectError(await finisherSkip(t.app, id, { expectedSeq: 'one' }), 400, 'invalid_request');
  });

  it('answers 409 throws_not_allowed for a camera hit, rest-miss, flag and verify', async () => {
    const { id } = await finisher([anna]);
    const state = await attemptOk(id, false);
    for (const response of [
      await postThrow(t.app, id, hitEvent(id, [20, 1], { source: 'camera-1' })),
      await postThrow(t.app, id, { broken: true }),
      await restMiss(t.app, id, { eventId: randomUUID() }),
      await flagThrow(t.app, id, 'any'),
      await verifyThrow(t.app, id, 'any', [20, 1]),
    ]) {
      expectError(response, 409, 'throws_not_allowed');
    }
    expect(await countRows(t.db, 'throws')).toBe(0);
    expect(await getMatch(t.app, id)).toEqual(state);
  });

  it('answers 409 not_endable for POST /end and stores nothing', async () => {
    const { id } = await finisher([anna]);
    await attemptOk(id, false);
    const response = await endPractice(t.app, id);
    expectError(response, 409, 'not_endable');
    expect(ApiError.parse(response.json()).message).toContain('finisher');
    expect(await logRows(id)).toHaveLength(1);
  });
});

describe('Finisher in lists, summaries and stats', () => {
  it('lists the game with its finisher block', async () => {
    const { id } = await finisher([anna, bartek]);
    const state = await attemptOk(id, false);
    for (const query of ['', '?type=practice', '?status=unfinished']) {
      const items = MatchListItem.array().parse((await listMatches(t.app, query)).json());
      const item = items.find((entry) => entry.id === id);
      expect(item).toMatchObject({ practiceMode: 'finisher', status: 'in_progress', currentPlayerId: anna });
      expect(item?.finisher).toEqual(state.finisher);
    }
  });

  it('answers GET /matches/:id/summary', async () => {
    const { id } = await finisher([anna, bartek]);
    await play(id, ['close', 'fail', 'close']);
    const response = await t.app.inject({ method: 'GET', url: `/matches/${id}/summary` });
    expect(response.statusCode).toBe(200);
    expect(MatchSummary.parse(response.json())).toMatchObject({ matchId: id, type: 'practice', finished: false, eventSeq: 3 });
  });

  it('leaves the player stats, rankings and head-to-head unchanged', async () => {
    async function statsSnapshot() {
      const urls = [
        ...[anna, bartek].flatMap((player) =>
          ['all', 'match', 'casual', 'practice'].map((type) => `/players/${player}/stats?type=${type}`),
        ),
        ...['all', 'match', 'practice'].map((type) => `/stats/rankings?type=${type}`),
        `/players/${anna}/head-to-head/${bartek}`,
      ];
      const responses = await Promise.all(urls.map((url) => t.app.inject({ method: 'GET', url })));
      for (const response of responses) {
        expect(response.statusCode).toBe(200);
      }
      return responses.map((response) => response.json<unknown>());
    }

    const match = await createGame(t.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301 });
    await throwDarts(t.app, match.id, LEG_301);
    const before = await statsSnapshot();

    const { id } = await finisher([anna, bartek, celina]);
    expect((await play(id, TIED_GAME)).at(-1)?.status).toBe('finished');
    expect(await statsSnapshot()).toEqual(before);
  });

  it('stays out of /public/live', async () => {
    const { id } = await finisher([anna, bartek]);
    await attemptOk(id, false);
    const response = await t.app.inject({ method: 'GET', url: '/public/live' });
    expect(response.statusCode).toBe(200);
    expect(SpectatorList.parse(response.json()).matches.map((entry) => entry.id)).not.toContain(id);
    expectError(await t.app.inject({ method: 'GET', url: `/public/live/${id}` }), 404, 'not_found');
  });
});

describe('corrupt Finisher games', () => {
  it.each(['040,121', '', null])('fails a game with finisher_targets %j and leaves it out of the list', async (targets) => {
    const healthy = await finisher([anna]);
    const { id } = await finisher([bartek]);
    await t.db.updateTable('matches').set({ finisher_targets: targets }).where('id', '=', id).execute();
    expect((await t.app.inject({ method: 'GET', url: `/matches/${id}` })).statusCode).toBe(500);
    const items = MatchListItem.array().parse((await listMatches(t.app)).json());
    expect(items.map((item) => item.id)).toEqual([healthy.id]);
  });

  it('fails a finisher_attempt in another game with wrong_mode and leaves the game out of the list', async () => {
    const games = [await createGame(t.app, { type: 'match', playerIds: [anna, bartek] }), await checkouts(anna), await sniper([anna])];
    for (const { id } of games) {
      await appendRow(id, 1, 'finisher_attempt', 1);
      expectError(await t.app.inject({ method: 'GET', url: `/matches/${id}` }), 409, 'wrong_mode');
    }
    expect(MatchListItem.array().parse((await listMatches(t.app)).json())).toEqual([]);
  });

  it('fails a sniper_dart in a Finisher game with wrong_mode', async () => {
    const { id } = await finisher([anna]);
    await attemptOk(id, false);
    await appendRow(id, 2, 'sniper_dart', 1);
    expectError(await t.app.inject({ method: 'GET', url: `/matches/${id}` }), 409, 'wrong_mode');
  });

  it('fails a finisher_attempt row without success', async () => {
    const { id } = await finisher([anna]);
    await appendRow(id, 1, 'finisher_attempt', null);
    expect((await t.app.inject({ method: 'GET', url: `/matches/${id}` })).statusCode).toBe(500);
  });
});

describe('effectiveFinisherSteps', () => {
  const createdAt = START;
  function log(entries: readonly LogEntry[]) {
    return { entries, throws: new Map() };
  }

  it('keeps the steps in log order and pops the last one of any kind on undo', () => {
    const steps = effectiveFinisherSteps(
      log([
        { seq: 1, type: 'finisher_players_reordered', playerIds: ['p2', 'p1'], createdAt },
        { seq: 2, type: 'finisher_attempt', success: false, createdAt },
        { seq: 3, type: 'finisher_targets_reordered', targets: [121, 87, 40], createdAt },
        { seq: 4, type: 'finisher_step_undone', createdAt },
        { seq: 5, type: 'match_abandoned', playerId: 'p1', reason: null, createdAt },
        { seq: 6, type: 'match_resumed', createdAt },
        { seq: 7, type: 'finisher_skipped', createdAt },
        { seq: 8, type: 'finisher_step_undone', createdAt },
        { seq: 9, type: 'finisher_attempt', success: true, createdAt },
        { seq: 10, type: 'finisher_skipped', createdAt },
        { seq: 11, type: 'finisher_targets_reordered', targets: [121, 40, 87], createdAt },
      ]),
    );
    expect(steps.map(({ step }) => step)).toEqual([
      { type: 'reorder_players', playerIds: ['p2', 'p1'] },
      { type: 'attempt', success: false },
      { type: 'attempt', success: true },
      { type: 'skip' },
      { type: 'reorder_targets', targets: [121, 40, 87] },
    ]);
    expect(steps.map(({ entry }) => entry.seq)).toEqual([1, 2, 9, 10, 11]);
  });

  it('throws on an undo with nothing to pop', () => {
    expect(() =>
      effectiveFinisherSteps(
        log([
          { seq: 1, type: 'finisher_attempt', success: true, createdAt },
          { seq: 2, type: 'finisher_step_undone', createdAt },
          { seq: 3, type: 'finisher_step_undone', createdAt },
        ]),
      ),
    ).toThrow('Corrupt log: finisher_step_undone at seq 3 has no step to undo');
  });
});
