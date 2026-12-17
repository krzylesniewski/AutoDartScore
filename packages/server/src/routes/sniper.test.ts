import { randomUUID } from 'node:crypto';
import {
  ApiError,
  LiveMessage,
  MatchListItem,
  MatchSnapshot,
  MatchSummary,
  SpectatorList,
  UndoResult,
  type SniperTarget,
} from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectiveSniperSteps } from '../replay.js';
import type { LogEntry } from '../store/store.js';
import {
  LEG_301,
  abandon,
  checkoutAttempt,
  countRows,
  createGame,
  createPlayer,
  createPlayers,
  endPractice,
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

const D20: SniperTarget = { segment: 20, multiplier: 2 };
const D6: SniperTarget = { segment: 6, multiplier: 2 };
const OUTER_BULL: SniperTarget = { segment: 25, multiplier: 1 };
const BULL: SniperTarget = { segment: 25, multiplier: 2 };
const FOUR_TARGETS = [D20, D6, OUTER_BULL, BULL];
const TWO_TARGETS = [D20, BULL];

const START = '2026-12-10T20:00:00.000Z';

let t: TestApp;
let anna: string;
let bartek: string;
let celina: string;
let darek: string;
const sockets: TestSocket[] = [];
beforeEach(async () => {
  t = await setup();
  [anna, bartek, celina, darek] = (await createPlayers(t.app, 4)) as [string, string, string, string];
});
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
  t = await setup();
  [anna, bartek, celina, darek] = (await createPlayers(t.app, 4)) as [string, string, string, string];
}

function at(time: string): void {
  vi.setSystemTime(new Date(time));
}

function after(seconds: number, base = START): string {
  return new Date(Date.parse(base) + seconds * 1000).toISOString();
}

function sniper(playerIds: readonly string[], targets: readonly SniperTarget[] = TWO_TARGETS) {
  return createGame(t.app, { type: 'practice', practiceMode: 'sniper', playerIds, sniperTargets: targets });
}

async function dartOk(matchId: string, hit: boolean): Promise<MatchSnapshot> {
  const response = await sniperDart(t.app, matchId, hit);
  expect(response.statusCode).toBe(201);
  return MatchSnapshot.parse(response.json());
}

async function skipOk(matchId: string): Promise<MatchSnapshot> {
  const response = await sniperSkip(t.app, matchId);
  expect(response.statusCode).toBe(201);
  return MatchSnapshot.parse(response.json());
}

async function undoOk(matchId: string): Promise<MatchSnapshot> {
  const response = await undo(t.app, matchId);
  expect(response.statusCode).toBe(200);
  const result = UndoResult.parse(response.json());
  expect(result.undoneThrowId).toBeNull();
  return result.state;
}

function expectError(response: { statusCode: number; json(): unknown }, statusCode: number, code: string) {
  expect(response.statusCode).toBe(statusCode);
  expect(ApiError.parse(response.json()).error).toBe(code);
}

async function logRows(matchId: string) {
  return t.db.selectFrom('match_events').select(['seq', 'type', 'success']).where('match_id', '=', matchId).orderBy('seq').execute();
}

async function storedTargets(matchId: string): Promise<string | null> {
  const row = await t.db.selectFrom('matches').select('sniper_targets').where('id', '=', matchId).executeTakeFirstOrThrow();
  return row.sniper_targets;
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

// Pierwsze pole: Anna trafia drugą rzutką, Bartek pierwszą, Celina pomija bez rzutki. Drugie pole: Anna trafia pierwszą,
// Bartek drugą, Celina trzecią. Anna i Bartek mają po 2 pola i 3 rzutki, więc dzielą 1. miejsce, a Celina jest trzecia.
const TIED_GAME: readonly ('hit' | 'miss' | 'skip')[] = ['miss', 'hit', 'hit', 'skip', 'hit', 'miss', 'hit', 'miss', 'miss', 'hit'];

async function play(matchId: string, steps: readonly ('hit' | 'miss' | 'skip')[], tick?: () => void): Promise<MatchSnapshot[]> {
  const states: MatchSnapshot[] = [];
  for (const step of steps) {
    tick?.();
    states.push(step === 'skip' ? await skipOk(matchId) : await dartOk(matchId, step === 'hit'));
  }
  return states;
}

describe('POST /matches with practiceMode sniper', () => {
  it.each([
    ['1 player', 1],
    ['4 players', 4],
  ])('creates a game for %s', async (_name, count) => {
    const playerIds = [anna, bartek, celina, darek].slice(0, count);
    const state = MatchSnapshot.parse(await sniper(playerIds, FOUR_TARGETS));
    expect(state).toMatchObject({
      type: 'practice',
      practiceMode: 'sniper',
      startingScore: null,
      legsToWin: null,
      countsToStats: false,
      finished: false,
      status: 'in_progress',
      finishedAt: null,
      editableUntil: null,
      startedAt: null,
      legStartedAt: null,
      pausedMs: 0,
      eventSeq: 0,
      currentPlayerId: anna,
      legIndex: 0,
      turnIndex: 0,
      currentDarts: [],
      legTurns: [],
      winnerId: null,
      placements: [],
      freeRun: null,
      checkouts: null,
    });
    expect(state.sniper).toEqual({
      targets: FOUR_TARGETS,
      targetIndex: 0,
      currentDarts: 0,
      players: playerIds.map((playerId) => ({ playerId, results: [] })),
      ranking: [],
      movablePlayers: playerIds.map(() => true),
      movableTargets: [true, true, true, true],
    });
    expect(state.players.map((player) => player.id)).toEqual(playerIds);
    for (const player of state.players) {
      expect(player).toMatchObject({ remaining: null, legsWon: null, place: null, dartsThrownInLeg: 0 });
    }
    expect(await storedTargets(state.id)).toBe('D20,D6,25,Bull');
    expect(await getMatch(t.app, state.id)).toEqual(state);
  });

  it('stores no targets and gives no sniper block in the other modes', async () => {
    const games = [
      { type: 'match', playerIds: [anna, bartek] },
      { type: 'casual', playerIds: [anna, bartek, celina] },
      { type: 'practice', practiceMode: 'solo_501', playerIds: [anna] },
      { type: 'practice', practiceMode: 'free_run', playerIds: [anna] },
      { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '2-50' },
    ];
    for (const payload of games) {
      const state = await createGame(t.app, payload);
      expect(state.sniper).toBeNull();
      expect(await storedTargets(state.id)).toBeNull();
    }
  });

  it.each([
    ['a duplicate target', { practiceMode: 'sniper', sniperTargets: [D20, D6, D20] }],
    ['a treble Bull', { practiceMode: 'sniper', sniperTargets: [D20, { segment: 25, multiplier: 3 }] }],
    ['1 target', { practiceMode: 'sniper', sniperTargets: [D20] }],
    ['7 targets', { practiceMode: 'sniper', sniperTargets: [1, 2, 3, 4, 5, 6, 7].map((segment) => ({ segment, multiplier: 1 })) }],
    ['no targets', { practiceMode: 'sniper' }],
    ['targets in Solo 501', { practiceMode: 'solo_501', sniperTargets: TWO_TARGETS }],
    ['2 players in Solo 501', { practiceMode: 'solo_501', twoPlayers: true }],
  ])('rejects %s with 400 and stores nothing', async (_name, { twoPlayers, ...payload }: { twoPlayers?: boolean } & object) => {
    const playerIds = twoPlayers === true ? [anna, bartek] : [anna];
    const response = await t.app.inject({ method: 'POST', url: '/matches', payload: { type: 'practice', playerIds, ...payload } });
    expectError(response, 400, 'invalid_request');
    expect(await countRows(t.db, 'matches')).toBe(0);
  });

  it('rejects 7 players with 400', async () => {
    const playerIds = [anna, bartek, celina, darek];
    for (const name of ['Ewa', 'Filip', 'Gosia']) {
      playerIds.push((await createPlayer(t.app, name)).id);
    }
    const response = await t.app.inject({
      method: 'POST',
      url: '/matches',
      payload: { type: 'practice', practiceMode: 'sniper', playerIds, sniperTargets: TWO_TARGETS },
    });
    expectError(response, 400, 'invalid_request');
    expect(await countRows(t.db, 'matches')).toBe(0);
  });
});

describe('a full Snajper game', () => {
  it('plays 3 players on 2 fields with a skip and a tie for 1st place', async () => {
    await useClock();
    const { id } = await sniper([anna, bartek, celina]);
    let second = 0;
    const states = await play(id, TIED_GAME, () => at(after(++second)));

    expect(states[0]?.sniper).toMatchObject({ targetIndex: 0, currentDarts: 1 });
    expect(states[0]).toMatchObject({ currentPlayerId: anna, startedAt: after(1), legStartedAt: after(1) });
    expect(states[1]).toMatchObject({ currentPlayerId: bartek, sniper: { currentDarts: 0 } });
    expect(states[1]?.sniper?.players[0]?.results).toEqual([{ hit: true, darts: 2 }]);
    expect(states[3]).toMatchObject({ currentPlayerId: anna, sniper: { targetIndex: 1, currentDarts: 0 } });
    expect(states[3]?.sniper?.players[2]?.results).toEqual([{ hit: false, darts: 0 }]);
    expect(states[8]).toMatchObject({ status: 'in_progress', currentPlayerId: celina, sniper: { currentDarts: 2 } });

    const state = states.at(-1) as MatchSnapshot;
    expect(state).toMatchObject({
      finished: true,
      status: 'finished',
      eventSeq: 10,
      currentPlayerId: null,
      startedAt: after(1),
      legStartedAt: after(1),
      pausedMs: 0,
      legPausedMs: 0,
      finishedAt: after(10),
      editableUntil: after(10 + 5 * 60),
      winnerId: null,
      placements: [
        { playerId: anna, place: 1 },
        { playerId: bartek, place: 1 },
        { playerId: celina, place: 3 },
      ],
    });
    expect(state.sniper).toEqual({
      targets: TWO_TARGETS,
      targetIndex: 1,
      currentDarts: 0,
      players: [
        {
          playerId: anna,
          results: [
            { hit: true, darts: 2 },
            { hit: true, darts: 1 },
          ],
        },
        {
          playerId: bartek,
          results: [
            { hit: true, darts: 1 },
            { hit: true, darts: 2 },
          ],
        },
        {
          playerId: celina,
          results: [
            { hit: false, darts: 0 },
            { hit: true, darts: 3 },
          ],
        },
      ],
      ranking: [
        { playerId: anna, place: 1, targetsHit: 2, darts: 3 },
        { playerId: bartek, place: 1, targetsHit: 2, darts: 3 },
        { playerId: celina, place: 3, targetsHit: 1, darts: 3 },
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
    const { id: ewa } = await createPlayer(t.app, 'Ewa');
    const { id: filip } = await createPlayer(t.app, 'Filip');
    const playerIds = [anna, bartek, celina, darek, ewa, filip];
    const { id } = await sniper(playerIds);
    // W pierwszym polu każdy kolejny gracz ma o jedno pudło więcej, a w drugim wszyscy trafiają pierwszą rzutką.
    const firstField = playerIds.flatMap((_, misses) => [...Array<'miss'>(misses).fill('miss'), 'hit' as const]);
    const states = await play(id, [...firstField, ...Array<'hit'>(6).fill('hit')]);

    const state = states.at(-1);
    expect(state).toMatchObject({ status: 'finished', winnerId: anna });
    expect(state?.placements).toEqual(playerIds.map((playerId, index) => ({ playerId, place: index + 1 })));
    expect(state?.players.map((player) => [player.id, player.place])).toEqual(playerIds.map((playerId, index) => [playerId, index + 1]));
    expect(state?.sniper?.ranking).toEqual(
      playerIds.map((playerId, index) => ({ playerId, place: index + 1, targetsHit: 2, darts: index + 2 })),
    );
    expect(MatchSnapshot.parse(await getMatch(t.app, id))).toEqual(state);
  });

  it('gives a 1-player game to that player', async () => {
    const { id } = await sniper([anna]);
    const [, , state] = await play(id, ['miss', 'hit', 'hit']);
    expect(state).toMatchObject({ status: 'finished', winnerId: anna, placements: [{ playerId: anna, place: 1 }] });
    expect(state?.sniper?.ranking).toEqual([{ playerId: anna, place: 1, targetsHit: 2, darts: 3 }]);
  });

  it('counts closed pauses since the first step and not before it', async () => {
    await useClock();
    const { id } = await sniper([anna]);
    at(after(5));
    expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
    at(after(20));
    expect((await resume(t.app, id)).statusCode).toBe(200);
    at(after(30));
    await dartOk(id, false);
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

describe('Snajper messages over the WebSocket', () => {
  it('sends the hit and the next field before state_updated, then the finish', async () => {
    const { id } = await sniper([anna]);
    const messages = await subscribe(id);

    const first = await dartOk(id, true);
    await vi.waitFor(() => expect(messages).toHaveLength(4));
    expect(messages.slice(1).map((message) => LiveMessage.parse(message))).toEqual([
      { type: 'sniper_hit', matchId: id, eventSeq: 1, playerId: anna, targetIndex: 0, darts: 1 },
      { type: 'sniper_target_started', matchId: id, eventSeq: 1, targetIndex: 1, target: BULL },
      { type: 'state_updated', matchId: id, eventSeq: 1, state: first },
    ]);

    const last = await dartOk(id, true);
    await vi.waitFor(() => expect(messages).toHaveLength(7));
    expect(messages.slice(4).map((message) => LiveMessage.parse(message))).toEqual([
      { type: 'sniper_hit', matchId: id, eventSeq: 2, playerId: anna, targetIndex: 1, darts: 1 },
      { type: 'sniper_finished', matchId: id, eventSeq: 2, ranking: [{ playerId: anna, place: 1, targetsHit: 2, darts: 2 }] },
      { type: 'state_updated', matchId: id, eventSeq: 2, state: last },
    ]);
  });

  it('sends a miss and a final skip before state_updated', async () => {
    const { id } = await sniper([anna]);
    await dartOk(id, true);
    const messages = await subscribe(id);

    const missed = await dartOk(id, false);
    await vi.waitFor(() => expect(messages).toHaveLength(3));
    expect(messages.slice(1).map((message) => LiveMessage.parse(message))).toEqual([
      { type: 'sniper_missed', matchId: id, eventSeq: 2, playerId: anna, targetIndex: 1, darts: 1 },
      { type: 'state_updated', matchId: id, eventSeq: 2, state: missed },
    ]);

    const last = await skipOk(id);
    await vi.waitFor(() => expect(messages).toHaveLength(6));
    expect(messages.slice(3).map((message) => LiveMessage.parse(message))).toEqual([
      { type: 'sniper_skipped', matchId: id, eventSeq: 3, playerId: anna, targetIndex: 1, darts: 1 },
      { type: 'sniper_finished', matchId: id, eventSeq: 3, ranking: [{ playerId: anna, place: 1, targetsHit: 1, darts: 2 }] },
      { type: 'state_updated', matchId: id, eventSeq: 3, state: last },
    ]);
  });

  it('sends only state_updated on undo', async () => {
    const { id } = await sniper([anna]);
    await dartOk(id, true);
    const messages = await subscribe(id);
    const state = await undoOk(id);
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(LiveMessage.parse(messages[1])).toEqual({ type: 'state_updated', matchId: id, eventSeq: 2, state });
  });
});

describe('a triple miss in Snajper', () => {
  it('adds 3 misses, sends one event and goes away with one undo', async () => {
    const { id } = await sniper([anna, bartek]);
    await dartOk(id, false);
    const messages = await subscribe(id);

    const response = await sniperDart(t.app, id, false, { tripleMiss: true, expectedSeq: 1 });
    expect(response.statusCode).toBe(201);
    const state = MatchSnapshot.parse(response.json());
    expect(state).toMatchObject({ eventSeq: 2, currentPlayerId: anna, sniper: { targetIndex: 0, currentDarts: 4 } });
    await vi.waitFor(() => expect(messages).toHaveLength(3));
    expect(messages.slice(1).map((message) => LiveMessage.parse(message))).toEqual([
      { type: 'sniper_missed', matchId: id, eventSeq: 2, playerId: anna, targetIndex: 0, darts: 4, tripleMiss: true },
      { type: 'state_updated', matchId: id, eventSeq: 2, state },
    ]);
    expect((await getMatch(t.app, id)).sniper?.currentDarts).toBe(4);

    const undone = await undoOk(id);
    expect(undone).toMatchObject({ currentPlayerId: anna, sniper: { currentDarts: 1 } });
  });

  it('counts in the result of the field', async () => {
    const { id } = await sniper([anna, bartek]);
    expect((await sniperDart(t.app, id, false, { tripleMiss: true })).statusCode).toBe(201);
    const state = await dartOk(id, true);
    expect(state.sniper?.players[0]?.results).toEqual([{ hit: true, darts: 4 }]);
  });

  it('rejects a triple miss with a hit with 400 and stores nothing', async () => {
    const { id } = await sniper([anna]);
    expect((await sniperDart(t.app, id, true, { tripleMiss: true })).statusCode).toBe(400);
    expect(await logRows(id)).toEqual([]);
  });
});

describe('POST /matches/:id/undo in Snajper', () => {
  it('goes back across a player boundary', async () => {
    const { id } = await sniper([anna, bartek]);
    await play(id, ['miss', 'hit']);
    const state = await undoOk(id);
    expect(state).toMatchObject({ currentPlayerId: anna, sniper: { targetIndex: 0, currentDarts: 1 } });
    expect(state.sniper?.players.map((player) => player.results)).toEqual([[], []]);
  });

  it('goes back across a field boundary', async () => {
    const { id } = await sniper([anna, bartek]);
    await play(id, ['hit', 'miss', 'hit']);
    const state = await undoOk(id);
    expect(state).toMatchObject({ currentPlayerId: bartek, sniper: { targetIndex: 0, currentDarts: 1 } });
    expect(state.sniper?.players.map((player) => player.results)).toEqual([[{ hit: true, darts: 1 }], []]);
  });

  it('undoes a skip', async () => {
    const { id } = await sniper([anna, bartek]);
    await play(id, ['miss', 'skip']);
    const state = await undoOk(id);
    expect(state).toMatchObject({ currentPlayerId: anna, sniper: { targetIndex: 0, currentDarts: 1 } });
    expect(state.sniper?.players[0]?.results).toEqual([]);
  });

  it('reopens a finished game inside the lock and answers 409 match_locked after it', async () => {
    await useClock();
    const { id } = await sniper([anna, bartek]);
    at(after(1));
    await play(id, ['hit', 'hit', 'hit', 'hit']);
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
      sniper: { targetIndex: 1, ranking: [] },
    });
    expect(reopened.players.map((player) => player.place)).toEqual([null, null]);

    at(after(400));
    const refinished = await dartOk(id, true);
    expect(refinished).toMatchObject({ status: 'finished', finishedAt: after(400), editableUntil: after(400 + 5 * 60) });

    at(after(400 + 5 * 60));
    const rows = await countRows(t.db, 'match_events');
    expectError(await undo(t.app, id), 409, 'match_locked');
    expect(await countRows(t.db, 'match_events')).toBe(rows);
  });

  it('answers 409 nothing_to_undo in a new game and after every step is undone', async () => {
    const { id } = await sniper([anna]);
    expectError(await undo(t.app, id), 409, 'nothing_to_undo');
    await play(id, ['miss', 'skip']);
    await undoOk(id);
    await undoOk(id);
    expectError(await undo(t.app, id), 409, 'nothing_to_undo');
    expect((await logRows(id)).map((row) => row.type)).toEqual([
      'sniper_dart',
      'sniper_skipped',
      'sniper_step_undone',
      'sniper_step_undone',
    ]);
  });

  it('only appends rows to the log', async () => {
    const { id } = await sniper([anna, bartek]);
    const counts: number[] = [];
    for (const command of [
      () => sniperDart(t.app, id, true),
      () => sniperDart(t.app, id, false),
      () => sniperSkip(t.app, id),
      () => undo(t.app, id),
      () => undo(t.app, id),
      () => sniperDart(t.app, id, false),
    ]) {
      expect((await command()).statusCode).toBeLessThan(300);
      counts.push(await countRows(t.db, 'match_events'));
    }
    expect(counts).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await logRows(id)).map(({ seq, type, success }) => [seq, type, success])).toEqual([
      [1, 'sniper_dart', 1],
      [2, 'sniper_dart', 0],
      [3, 'sniper_skipped', null],
      [4, 'sniper_step_undone', null],
      [5, 'sniper_step_undone', null],
      [6, 'sniper_dart', 0],
    ]);
    expect(await getMatch(t.app, id)).toMatchObject({ currentPlayerId: bartek, sniper: { currentDarts: 1 } });
  });
});

describe('Snajper command errors', () => {
  it('answers 404 for an unknown game', async () => {
    expectError(await sniperDart(t.app, 'nope', true), 404, 'not_found');
    expectError(await sniperSkip(t.app, 'nope'), 404, 'not_found');
  });

  it('answers 409 not_sniper in a 1v1 match and a checkout practice', async () => {
    const match = await createGame(t.app, { type: 'match', playerIds: [anna, bartek] });
    const checkouts = await createGame(t.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '2-50' });
    for (const { id } of [match, checkouts]) {
      expectError(await sniperDart(t.app, id, true), 409, 'not_sniper');
      expectError(await sniperSkip(t.app, id), 409, 'not_sniper');
      expect(await logRows(id)).toEqual([]);
    }
  });

  it('answers 409 match_finished after the end and stores nothing', async () => {
    const { id } = await sniper([anna]);
    await play(id, ['hit', 'hit']);
    expectError(await sniperDart(t.app, id, true), 409, 'match_finished');
    expectError(await sniperSkip(t.app, id), 409, 'match_finished');
    expect(await logRows(id)).toHaveLength(2);
  });

  it('answers 409 match_abandoned while abandoned and 201 after resume', async () => {
    const { id } = await sniper([anna, bartek]);
    await dartOk(id, false);
    expect((await abandon(t.app, id, { playerId: bartek, reason: 'przerwa' })).statusCode).toBe(200);
    expectError(await sniperDart(t.app, id, true), 409, 'match_abandoned');
    expectError(await sniperSkip(t.app, id), 409, 'match_abandoned');
    expectError(await undo(t.app, id), 409, 'match_abandoned');
    const resumed = await resume(t.app, id);
    expect(resumed.statusCode).toBe(200);
    expect(MatchSnapshot.parse(resumed.json())).toMatchObject({
      status: 'in_progress',
      currentPlayerId: anna,
      sniper: { currentDarts: 1 },
    });
    expect((await dartOk(id, true)).currentPlayerId).toBe(bartek);
  });

  it('answers 409 stale_state on a repeated command with an old expectedSeq', async () => {
    const { id } = await sniper([anna]);
    expect((await sniperDart(t.app, id, false, { expectedSeq: 0 })).statusCode).toBe(201);
    expectError(await sniperDart(t.app, id, false, { expectedSeq: 0 }), 409, 'stale_state');
    expect(await logRows(id)).toHaveLength(1);
    expect((await sniperSkip(t.app, id, { expectedSeq: 1 })).statusCode).toBe(201);
    expectError(await sniperSkip(t.app, id, { expectedSeq: 1 }), 409, 'stale_state');
    expect(await logRows(id)).toHaveLength(2);
  });

  it.each([
    ['an empty body', {}],
    ['a string', { hit: 'yes' }],
    ['a number', { hit: 1 }],
    ['a negative expectedSeq', { hit: true, expectedSeq: -1 }],
  ])('rejects a dart with %s with 400', async (_name, payload) => {
    const { id } = await sniper([anna]);
    const response = await t.app.inject({ method: 'POST', url: `/matches/${id}/sniper/darts`, payload });
    expectError(response, 400, 'invalid_request');
    expect(await logRows(id)).toEqual([]);
  });

  it('reads the skip body leniently', async () => {
    const { id } = await sniper([anna]);
    const response = await t.app.inject({
      method: 'POST',
      url: `/matches/${id}/sniper/skip`,
      headers: { 'content-type': 'application/json' },
      payload: '{bad',
    });
    expect(response.statusCode).toBe(201);
    expect(MatchSnapshot.parse(response.json()).sniper?.targetIndex).toBe(1);
    expectError(await sniperSkip(t.app, id, { expectedSeq: 'one' }), 400, 'invalid_request');
  });

  it('takes throws, answers 409 throws_not_allowed for rest-miss and flag and 404 for verify of an unknown throw', async () => {
    const { id } = await sniper([anna]);
    expectError(await restMiss(t.app, id, { eventId: randomUUID() }), 409, 'throws_not_allowed');
    expectError(await flagThrow(t.app, id, 'any'), 409, 'throws_not_allowed');
    expectError(await verifyThrow(t.app, id, 'any', [20, 1]), 404, 'not_found');
    expect(await countRows(t.db, 'throws')).toBe(0);
    expect(await logRows(id)).toEqual([]);
    expect((await postThrow(t.app, id, hitEvent(id, [20, 1]))).statusCode).toBe(201);
    expect(await countRows(t.db, 'throws')).toBe(1);
  });

  it('answers 409 throws_not_allowed for throws in a checkout practice', async () => {
    const { id } = await createGame(t.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '2-50' });
    expectError(await postThrow(t.app, id, hitEvent(id, [20, 1])), 409, 'throws_not_allowed');
    expect(await countRows(t.db, 'throws')).toBe(0);
  });

  it('answers 409 not_endable for POST /end and stores nothing', async () => {
    const { id } = await sniper([anna]);
    await dartOk(id, false);
    expectError(await endPractice(t.app, id), 409, 'not_endable');
    expect(await logRows(id)).toHaveLength(1);
  });

  it('answers 409 match_finished when abandoning a finished game', async () => {
    const { id } = await sniper([anna]);
    await play(id, ['hit', 'hit']);
    expectError(await abandon(t.app, id, { playerId: anna }), 409, 'match_finished');
    expect(await logRows(id)).toHaveLength(2);
  });
});

describe('Snajper in lists, summaries and stats', () => {
  it('lists the game with its sniper block', async () => {
    const { id } = await sniper([anna, bartek]);
    const state = await dartOk(id, false);
    for (const query of ['', '?type=practice', '?status=unfinished']) {
      const items = MatchListItem.array().parse((await listMatches(t.app, query)).json());
      const item = items.find((entry) => entry.id === id);
      expect(item).toMatchObject({ practiceMode: 'sniper', status: 'in_progress', currentPlayerId: anna });
      expect(item?.sniper).toEqual(state.sniper);
    }
  });

  it('answers GET /matches/:id/summary', async () => {
    const { id } = await sniper([anna, bartek]);
    await play(id, ['hit', 'miss', 'hit']);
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

    const { id } = await sniper([anna, bartek, celina]);
    const states = await play(id, TIED_GAME);
    expect(states.at(-1)?.status).toBe('finished');
    expect(await statsSnapshot()).toEqual(before);
  });

  it('stays out of /public/live', async () => {
    const { id } = await sniper([anna, bartek]);
    await dartOk(id, false);
    const response = await t.app.inject({ method: 'GET', url: '/public/live' });
    expect(response.statusCode).toBe(200);
    expect(SpectatorList.parse(response.json()).matches.map((entry) => entry.id)).not.toContain(id);
    expectError(await t.app.inject({ method: 'GET', url: `/public/live/${id}` }), 404, 'not_found');
  });
});

describe('corrupt Snajper games', () => {
  it('fails a game with a bad target and leaves it out of the list', async () => {
    const healthy = await sniper([anna]);
    const { id } = await sniper([bartek]);
    await t.db.updateTable('matches').set({ sniper_targets: 'D07' }).where('id', '=', id).execute();
    expect((await t.app.inject({ method: 'GET', url: `/matches/${id}` })).statusCode).toBe(500);
    const items = MatchListItem.array().parse((await listMatches(t.app)).json());
    expect(items.map((item) => item.id)).toEqual([healthy.id]);
  });

  it('fails a Snajper row in another game with wrong_mode and leaves the game out of the list', async () => {
    const { id } = await createGame(t.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '2-50' });
    expect((await checkoutAttempt(t.app, id, true)).statusCode).toBe(201);
    await t.db
      .insertInto('match_events')
      .values({ match_id: id, seq: 2, type: 'sniper_dart', success: 1, created_at: new Date().toISOString() })
      .execute();
    expectError(await t.app.inject({ method: 'GET', url: `/matches/${id}` }), 409, 'wrong_mode');
    expect(MatchListItem.array().parse((await listMatches(t.app)).json())).toEqual([]);
  });

  it('fails a sniper_dart row without success', async () => {
    const { id } = await sniper([anna]);
    await t.db
      .insertInto('match_events')
      .values({ match_id: id, seq: 1, type: 'sniper_dart', created_at: new Date().toISOString() })
      .execute();
    expect((await t.app.inject({ method: 'GET', url: `/matches/${id}` })).statusCode).toBe(500);
  });
});

describe('POST /matches/:id/sniper/order', () => {
  const THREE_TARGETS = [D20, D6, BULL];

  async function orderOk(matchId: string, payload: object): Promise<MatchSnapshot> {
    const response = await sniperOrder(t.app, matchId, payload);
    expect(response.statusCode).toBe(201);
    return MatchSnapshot.parse(response.json());
  }

  async function orderRows(matchId: string) {
    return t.db.selectFrom('match_events').select(['seq', 'type', 'sniper_order']).where('match_id', '=', matchId).orderBy('seq').execute();
  }

  function order(state: MatchSnapshot) {
    return {
      players: state.players.map((player) => player.id),
      sniper: state.sniper?.players.map((player) => player.playerId),
      current: state.currentPlayerId,
    };
  }

  it('reorders players mid-field and fields before the next field, then plays to the end in the new order', async () => {
    const { id } = await sniper([anna, bartek, celina], THREE_TARGETS);
    const first = await dartOk(id, true);
    expect(first.sniper).toMatchObject({ movablePlayers: [false, true, true], movableTargets: [false, true, true] });

    const reordered = await orderOk(id, { playerIds: [anna, celina, bartek], expectedSeq: 1 });
    expect(order(reordered)).toEqual({ players: [anna, celina, bartek], sniper: [anna, celina, bartek], current: celina });
    expect(reordered.sniper).toMatchObject({
      targetIndex: 0,
      currentDarts: 0,
      movablePlayers: [false, true, true],
      movableTargets: [false, true, true],
    });
    expect(reordered.sniper?.players.map((player) => player.results)).toEqual([[{ hit: true, darts: 1 }], [], []]);
    expect(reordered.eventSeq).toBe(2);
    expect(await getMatch(t.app, id)).toEqual(reordered);

    const missed = await dartOk(id, false);
    expect(missed.sniper).toMatchObject({ movablePlayers: [false, false, true], movableTargets: [false, true, true] });
    const [, nextField] = await play(id, ['hit', 'hit']);
    expect(nextField).toMatchObject({ currentPlayerId: anna, sniper: { targetIndex: 1 } });
    expect(nextField?.sniper).toMatchObject({ movablePlayers: [true, true, true], movableTargets: [false, true, true] });

    const fields = await orderOk(id, { targets: [D20, BULL, D6] });
    expect(fields.sniper?.targets).toEqual([D20, BULL, D6]);
    expect(fields.sniper).toMatchObject({ targetIndex: 1, movableTargets: [false, true, true] });
    expect(await storedTargets(id)).toBe('D20,D6,Bull');

    // Pole Bull: Anna 1, Celina 1, Bartek 2. Pole D6: wszyscy po 1. Anna ma 3 rzutki, Celina i Bartek po 4.
    const states = await play(id, ['hit', 'hit', 'miss', 'hit', 'hit', 'hit', 'hit']);
    expect(states[2]).toMatchObject({ currentPlayerId: bartek, sniper: { targetIndex: 1, currentDarts: 1 } });
    const last = states.at(-1) as MatchSnapshot;
    expect(last).toMatchObject({
      finished: true,
      currentPlayerId: null,
      winnerId: anna,
      placements: [
        { playerId: anna, place: 1 },
        { playerId: celina, place: 2 },
        { playerId: bartek, place: 2 },
      ],
    });
    expect(order(last)).toEqual({ players: [anna, celina, bartek], sniper: [anna, celina, bartek], current: null });
    expect(last.sniper).toMatchObject({
      targets: [D20, BULL, D6],
      movablePlayers: [false, false, false],
      movableTargets: [false, false, false],
    });
    expect(last.players.map((player) => player.place)).toEqual([1, 2, 2]);
    expect(await getMatch(t.app, id)).toEqual(last);
    const listed = MatchListItem.array().parse((await listMatches(t.app)).json());
    expect(listed.find((item) => item.id === id)).toMatchObject({
      players: [{ id: anna }, { id: celina }, { id: bartek }],
      sniper: { targets: [D20, BULL, D6] },
    });
  });

  it('only appends rows and keeps the starting fields in matches.sniper_targets', async () => {
    const { id } = await sniper([anna, bartek], THREE_TARGETS);
    await orderOk(id, { playerIds: [bartek, anna] });
    await orderOk(id, { targets: [BULL, D6, D20] });
    await undoOk(id);
    expect(await orderRows(id)).toEqual([
      { seq: 1, type: 'sniper_players_reordered', sniper_order: `${bartek},${anna}` },
      { seq: 2, type: 'sniper_targets_reordered', sniper_order: 'Bull,D6,D20' },
      { seq: 3, type: 'sniper_step_undone', sniper_order: null },
    ]);
    expect(await storedTargets(id)).toBe('D20,D6,Bull');
    expect((await getMatch(t.app, id)).sniper?.targets).toEqual(THREE_TARGETS);
  });

  it('restores the previous order on undo and sends only state_updated', async () => {
    const { id } = await sniper([anna, bartek, celina], THREE_TARGETS);
    await play(id, ['hit', 'hit', 'hit']);
    await orderOk(id, { playerIds: [celina, bartek, anna] });
    await orderOk(id, { targets: [D20, BULL, D6] });
    const messages = await subscribe(id);

    const fields = await undoOk(id);
    expect(fields.sniper?.targets).toEqual(THREE_TARGETS);
    expect(order(fields)).toEqual({ players: [celina, bartek, anna], sniper: [celina, bartek, anna], current: celina });
    const players = await undoOk(id);
    expect(order(players)).toEqual({ players: [anna, bartek, celina], sniper: [anna, bartek, celina], current: anna });
    expect(players.sniper?.players.map((player) => player.results)).toEqual([
      [{ hit: true, darts: 1 }],
      [{ hit: true, darts: 1 }],
      [{ hit: true, darts: 1 }],
    ]);

    await vi.waitFor(() => expect(messages).toHaveLength(3));
    expect(messages.slice(1).map((message) => LiveMessage.parse(message))).toEqual([
      { type: 'state_updated', matchId: id, eventSeq: 6, state: fields },
      { type: 'state_updated', matchId: id, eventSeq: 7, state: players },
    ]);
  });

  it('announces a new current field before state_updated and sends only state_updated otherwise', async () => {
    const { id } = await sniper([anna], [D20, D6, OUTER_BULL, BULL]);
    const messages = await subscribe(id);
    const atStart = await orderOk(id, { targets: [D6, D20, OUTER_BULL, BULL] });
    const players = await orderOk(id, { targets: [D6, D20, BULL, OUTER_BULL] });
    await dartOk(id, true);
    await vi.waitFor(() => expect(messages).toHaveLength(6));
    const current = await orderOk(id, { targets: [D6, BULL, D20, OUTER_BULL] });
    const later = await orderOk(id, { targets: [D6, BULL, OUTER_BULL, D20] });
    await vi.waitFor(() => expect(messages).toHaveLength(9));
    const parsed = messages.slice(1).map((message) => LiveMessage.parse(message));
    expect(parsed.slice(0, 2)).toEqual([
      { type: 'state_updated', matchId: id, eventSeq: 1, state: atStart },
      { type: 'state_updated', matchId: id, eventSeq: 2, state: players },
    ]);
    expect(parsed.slice(5)).toEqual([
      { type: 'sniper_target_started', matchId: id, eventSeq: 4, targetIndex: 1, target: BULL },
      { type: 'state_updated', matchId: id, eventSeq: 4, state: current },
      { type: 'state_updated', matchId: id, eventSeq: 5, state: later },
    ]);
  });

  it('sends only state_updated for a player reorder', async () => {
    const { id } = await sniper([anna, bartek]);
    const messages = await subscribe(id);
    const state = await orderOk(id, { playerIds: [bartek, anna] });
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(LiveMessage.parse(messages[1])).toEqual({ type: 'state_updated', matchId: id, eventSeq: 1, state });
  });

  it('does not start the game time on a reorder', async () => {
    await useClock();
    const { id } = await sniper([anna, bartek]);
    at(after(5));
    expect(await orderOk(id, { playerIds: [bartek, anna] })).toMatchObject({ startedAt: null, legStartedAt: null });
    at(after(10));
    expect(await dartOk(id, true)).toMatchObject({ startedAt: after(10), legStartedAt: after(10) });
  });

  describe('errors', () => {
    it('answers 404 for an unknown game', async () => {
      expectError(await sniperOrder(t.app, 'nope', { playerIds: [anna] }), 404, 'not_found');
    });

    it('answers 409 not_sniper in a 1v1 match and a checkout practice', async () => {
      const match = await createGame(t.app, { type: 'match', playerIds: [anna, bartek] });
      const checkouts = await createGame(t.app, { type: 'practice', practiceMode: 'checkouts', playerIds: [anna], checkoutRange: '2-50' });
      for (const { id } of [match, checkouts]) {
        expectError(await sniperOrder(t.app, id, { playerIds: [bartek, anna] }), 409, 'not_sniper');
        expectError(await sniperOrder(t.app, id, { targets: [BULL, D20] }), 409, 'not_sniper');
        expect(await logRows(id)).toEqual([]);
      }
    });

    it('answers 409 stale_state with an old expectedSeq and stores nothing', async () => {
      const { id } = await sniper([anna, bartek]);
      await dartOk(id, false);
      expectError(await sniperOrder(t.app, id, { playerIds: [anna, bartek], expectedSeq: 0 }), 409, 'stale_state');
      expect(await logRows(id)).toHaveLength(1);
    });

    it('answers 409 match_abandoned while abandoned', async () => {
      const { id } = await sniper([anna, bartek]);
      expect((await abandon(t.app, id, { playerId: anna })).statusCode).toBe(200);
      expectError(await sniperOrder(t.app, id, { playerIds: [bartek, anna] }), 409, 'match_abandoned');
      expect((await resume(t.app, id)).statusCode).toBe(200);
      expect(order(await orderOk(id, { playerIds: [bartek, anna] })).current).toBe(bartek);
    });

    it('answers 409 match_finished after the end and stores nothing', async () => {
      const { id } = await sniper([anna, bartek]);
      await play(id, ['hit', 'hit', 'hit', 'hit']);
      expectError(await sniperOrder(t.app, id, { playerIds: [bartek, anna] }), 409, 'match_finished');
      expectError(await sniperOrder(t.app, id, { targets: [BULL, D20] }), 409, 'match_finished');
      expect(await logRows(id)).toHaveLength(4);
    });

    it.each<[string, (ids: { anna: string; bartek: string; celina: string; darek: string }) => object]>([
      ['a started player', (p) => ({ playerIds: [p.bartek, p.anna, p.celina] })],
      ['the current field after a dart', () => ({ targets: [D6, D20, BULL] })],
      ['an unchanged order', (p) => ({ playerIds: [p.anna, p.bartek, p.celina] })],
      ['an unknown player', (p) => ({ playerIds: [p.anna, p.celina, p.darek] })],
      ['a missing player', (p) => ({ playerIds: [p.anna, p.celina] })],
      ['an unknown field', () => ({ targets: [D20, BULL, OUTER_BULL] })],
    ])('answers 409 invalid_order for %s and stores nothing', async (_name, payload) => {
      const { id } = await sniper([anna, bartek, celina], [D20, D6, BULL]);
      await dartOk(id, false);
      expectError(await sniperOrder(t.app, id, payload({ anna, bartek, celina, darek })), 409, 'invalid_order');
      expect(await logRows(id)).toHaveLength(1);
    });

    it('answers 409 invalid_order for a played field', async () => {
      const { id } = await sniper([anna], [D20, D6, BULL]);
      await dartOk(id, true);
      expectError(await sniperOrder(t.app, id, { targets: [D6, D20, BULL] }), 409, 'invalid_order');
      expect((await orderOk(id, { targets: [D20, BULL, D6] })).sniper?.targets).toEqual([D20, BULL, D6]);
    });

    it.each([
      ['both lists', () => ({ playerIds: [bartek, anna], targets: [BULL, D20] })],
      ['neither list', () => ({})],
      ['only expectedSeq', () => ({ expectedSeq: 0 })],
      ['duplicate players', () => ({ playerIds: [anna, anna] })],
      ['duplicate fields', () => ({ targets: [D20, D20] })],
      ['a treble Bull', () => ({ targets: [D20, { segment: 25, multiplier: 3 }] })],
      ['a negative expectedSeq', () => ({ playerIds: [bartek, anna], expectedSeq: -1 })],
    ])('rejects %s with 400', async (_name, payload) => {
      const { id } = await sniper([anna, bartek]);
      expectError(await sniperOrder(t.app, id, payload()), 400, 'invalid_request');
      expect(await logRows(id)).toEqual([]);
    });
  });
});

describe('effectiveSniperSteps', () => {
  const createdAt = '2026-12-10T20:00:00.000Z';
  function log(entries: readonly LogEntry[]) {
    return { entries, throws: new Map() };
  }

  it('maps both reorder entries and pops them on undo', () => {
    const entries: LogEntry[] = [
      { seq: 1, type: 'sniper_players_reordered', playerIds: ['p2', 'p1'], createdAt },
      { seq: 2, type: 'sniper_dart', hit: true, tripleMiss: false, throwId: null, createdAt },
      { seq: 3, type: 'sniper_targets_reordered', targets: [D20, BULL, D6], createdAt },
      { seq: 4, type: 'sniper_step_undone', createdAt },
      { seq: 5, type: 'sniper_targets_reordered', targets: [D20, D6, BULL], createdAt },
    ];
    const steps = effectiveSniperSteps(log(entries));
    expect(steps.map(({ step }) => step)).toEqual([
      { type: 'reorder_players', playerIds: ['p2', 'p1'] },
      { type: 'dart', hit: true },
      { type: 'reorder_targets', targets: [D20, D6, BULL] },
    ]);
    expect(steps.map(({ entry }) => entry.seq)).toEqual([1, 2, 5]);
  });

  it('keeps darts and skips in log order and pops the last one on undo', () => {
    const entries: LogEntry[] = [
      { seq: 1, type: 'sniper_dart', hit: false, tripleMiss: false, throwId: null, createdAt },
      { seq: 2, type: 'sniper_skipped', createdAt },
      { seq: 3, type: 'sniper_step_undone', createdAt },
      { seq: 4, type: 'sniper_dart', hit: true, tripleMiss: false, throwId: null, createdAt },
      { seq: 5, type: 'sniper_step_undone', createdAt },
      { seq: 6, type: 'match_abandoned', playerId: 'p1', reason: null, createdAt },
      { seq: 7, type: 'match_resumed', createdAt },
      { seq: 8, type: 'sniper_skipped', createdAt },
      { seq: 9, type: 'sniper_dart', hit: false, tripleMiss: true, throwId: null, createdAt },
    ];
    const steps = effectiveSniperSteps(log(entries));
    expect(steps.map(({ step }) => step)).toEqual([
      { type: 'dart', hit: false },
      { type: 'skip' },
      { type: 'dart', hit: false, tripleMiss: true },
    ]);
    expect(steps.map(({ entry }) => entry.seq)).toEqual([1, 8, 9]);
  });

  it('throws on an undo with nothing to pop', () => {
    expect(() => effectiveSniperSteps(log([{ seq: 1, type: 'sniper_step_undone', createdAt }]))).toThrow(
      'Corrupt log: sniper_step_undone at seq 1 has no step to undo',
    );
    expect(() =>
      effectiveSniperSteps(
        log([
          { seq: 1, type: 'sniper_dart', hit: true, tripleMiss: false, throwId: null, createdAt },
          { seq: 2, type: 'sniper_step_undone', createdAt },
          { seq: 3, type: 'sniper_step_undone', createdAt },
        ]),
      ),
    ).toThrow('Corrupt log: sniper_step_undone at seq 3 has no step to undo');
  });
});
