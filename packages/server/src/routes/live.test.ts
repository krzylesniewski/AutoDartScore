import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LiveMessage, RestMissResult, type ThrowResult } from '@autoscore/schema';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  D,
  LEG_301,
  MISS,
  S,
  createGame,
  createPlayers,
  hitEvent,
  postThrow,
  restMiss,
  setup,
  throwDarts,
  undo,
  type TestApp,
} from '../test-helpers.js';
import { MATCH_NOT_FOUND_CLOSE_CODE } from './live.js';

// Typy ws nie są zależnością pakietu, więc opisujemy tylko to, czego używa test.
interface TestSocket {
  on(event: 'message', listener: (data: Buffer) => void): void;
  on(event: 'close', listener: (code: number) => void): void;
  terminate(): void;
}

interface Subscriber {
  readonly messages: unknown[];
  closeCode: number | null;
  readonly socket: TestSocket;
}

let t: TestApp;
const sockets: TestSocket[] = [];
beforeEach(async () => {
  t = await setup();
});
afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.terminate();
  }
  await t.close();
});

// Nasłuch w onInit, bo pierwsza wiadomość może przyjść przed rozwiązaniem injectWS.
async function subscribe(matchId: string): Promise<Subscriber> {
  const messages: unknown[] = [];
  const subscriber = { messages, closeCode: null as number | null };
  const socket: TestSocket = await t.app.injectWS(
    `/matches/${matchId}/live`,
    {},
    {
      onInit(ws: TestSocket) {
        ws.on('message', (data) => messages.push(JSON.parse(data.toString())));
        ws.on('close', (code) => (subscriber.closeCode = code));
      },
    },
  );
  sockets.push(socket);
  return Object.assign(subscriber, { socket });
}

async function received(subscriber: Subscriber, count: number): Promise<LiveMessage[]> {
  await vi.waitFor(() => expect(subscriber.messages.length).toBeGreaterThanOrEqual(count));
  return subscriber.messages.map((message) => LiveMessage.parse(message));
}

async function match301(bestOf: number) {
  const [anna, bartek] = await createPlayers(t.app, 2);
  return createGame(t.app, { type: 'match', playerIds: [anna, bartek], startingScore: 301, bestOf });
}

async function expectOnlyStateOnConnect(matchId: string): Promise<void> {
  const subscriber = await subscribe(matchId);
  await received(subscriber, 1);
  // Cofnięcie domyka listę, więc złapie też wiadomość, która przyszłaby po połączeniu z opóźnieniem.
  expect((await undo(t.app, matchId)).statusCode).toBe(200);
  const messages = await received(subscriber, 3);
  expect(messages.map((message) => message.type)).toEqual(['state_updated', 'throw_undone', 'state_updated']);
}

describe('GET /matches/:id/live', () => {
  it('sends the current state on connect', async () => {
    const { id } = await match301(3);
    await throwDarts(t.app, id, [S(20)]);
    const subscriber = await subscribe(id);
    const [first] = await received(subscriber, 1);
    expect(first).toMatchObject({ type: 'state_updated', matchId: id, eventSeq: 1, state: { id, eventSeq: 1 } });
  });

  it('streams a match-winning checkout in engine order', async () => {
    const { id } = await match301(1);
    await throwDarts(t.app, id, LEG_301.slice(0, -1));
    const subscriber = await subscribe(id);
    await received(subscriber, 1);

    const response = await postThrow(t.app, id, hitEvent(id, D(5)));
    expect(response.statusCode).toBe(201);
    const messages = (await received(subscriber, 6)).slice(1);
    expect(messages.map((message) => message.type)).toEqual([
      'throw_registered',
      'turn_completed',
      'leg_won',
      'match_won',
      'state_updated',
    ]);
    expect(messages.every((message) => message.matchId === id && message.eventSeq === 9)).toBe(true);
    expect(messages.at(-1)).toEqual({ type: 'state_updated', matchId: id, eventSeq: 9, state: response.json<ThrowResult>().state });
  });

  it('sends the closed turns of the leg in state_updated like the throw response', async () => {
    const { id } = await match301(3);
    await throwDarts(t.app, id, [S(20), S(20)]);
    const subscriber = await subscribe(id);
    await received(subscriber, 1);

    const response = await postThrow(t.app, id, hitEvent(id, S(20)));
    expect(response.statusCode).toBe(201);
    const last = (await received(subscriber, 5)).at(-1);
    if (last?.type !== 'state_updated') {
      throw new Error(`Expected state_updated, got ${last?.type}`);
    }
    expect(last.state.legTurns).toHaveLength(1);
    expect(last.state.legTurns).toEqual(response.json<ThrowResult>().state.legTurns);
  });

  it('sends throw_undone and then state_updated after an undo', async () => {
    const { id } = await match301(3);
    const [thrown] = await throwDarts(t.app, id, [S(20)]);
    const subscriber = await subscribe(id);
    await received(subscriber, 1);

    expect((await undo(t.app, id)).statusCode).toBe(200);
    const messages = (await received(subscriber, 3)).slice(1);
    expect(messages).toEqual([
      { type: 'throw_undone', matchId: id, eventSeq: 2, throwId: thrown!.throw.id },
      expect.objectContaining({ type: 'state_updated', eventSeq: 2 }),
    ]);
  });

  it('sends one throw_registered per Miss, then turn_completed, turn_started and state_updated with the last seq after a rest-miss', async () => {
    const { id } = await match301(3);
    await throwDarts(t.app, id, [S(20)]);
    const subscriber = await subscribe(id);
    await received(subscriber, 1);

    const response = await restMiss(t.app, id, { eventId: randomUUID() });
    expect(response.statusCode).toBe(201);
    const result = RestMissResult.parse(response.json());
    const messages = (await received(subscriber, 6)).slice(1);
    expect(messages.map((message) => message.type)).toEqual([
      'throw_registered',
      'throw_registered',
      'turn_completed',
      'turn_started',
      'state_updated',
    ]);
    expect(messages.map((message) => message.eventSeq)).toEqual([2, 3, 3, 3, 3]);
    expect(messages.slice(0, 2)).toEqual(
      result.throws.map((record, index) => ({ type: 'throw_registered', matchId: id, eventSeq: 2 + index, throw: record })),
    );
    expect(messages[2]).toEqual({ ...result.events[0], matchId: id, eventSeq: 3 });
    expect(messages[3]).toEqual({ ...result.events[1], matchId: id, eventSeq: 3 });
    expect(messages[4]).toEqual({ type: 'state_updated', matchId: id, eventSeq: 3, state: result.state });
  });

  it('sends turn_started with the next player and their score between turn_completed and state_updated', async () => {
    const { id, players } = await match301(3);
    await throwDarts(t.app, id, [S(20), S(20), S(20), MISS, MISS]);
    const subscriber = await subscribe(id);
    await received(subscriber, 1);

    await throwDarts(t.app, id, [MISS]);
    const messages = (await received(subscriber, 5)).slice(1);
    expect(messages.map((message) => message.type)).toEqual(['throw_registered', 'turn_completed', 'turn_started', 'state_updated']);
    expect(messages.map((message) => message.eventSeq)).toEqual([6, 6, 6, 6]);
    expect(messages[2]).toEqual({ type: 'turn_started', matchId: id, eventSeq: 6, playerId: players[0]!.id, remaining: 241 });
  });

  it('sends no turn_started after an undo and sends it again when the turn closes again', async () => {
    const { id, players } = await match301(3);
    await throwDarts(t.app, id, [S(20), S(20), S(20)]);
    const subscriber = await subscribe(id);
    await received(subscriber, 1);

    expect((await undo(t.app, id)).statusCode).toBe(200);
    await received(subscriber, 3);
    await throwDarts(t.app, id, [S(1)]);
    const messages = (await received(subscriber, 7)).slice(1);
    expect(messages.map((message) => message.type)).toEqual([
      'throw_undone',
      'state_updated',
      'throw_registered',
      'turn_completed',
      'turn_started',
      'state_updated',
    ]);
    expect(messages[4]).toMatchObject({ playerId: players[1]!.id, remaining: 301 });
  });

  it('sends only state_updated on connect after a closed turn', async () => {
    const { id } = await match301(3);
    await throwDarts(t.app, id, [S(20), S(20), S(20)]);
    await expectOnlyStateOnConnect(id);
  });

  it('sends only state_updated on connect after a closed turn and a restart', async () => {
    await t.close();
    const dir = await mkdtemp(join(tmpdir(), 'autoscore-'));
    onTestFinished(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, 'games.sqlite');
    t = await setup({ path });
    const { id } = await match301(3);
    await throwDarts(t.app, id, [S(20), S(20), S(20)]);
    await t.close();

    t = await setup({ path });
    await expectOnlyStateOnConnect(id);
  });

  it('sends nothing for a stale command or a repeated rest-miss', async () => {
    const { id } = await match301(3);
    await throwDarts(t.app, id, [S(20)]);
    const eventId = randomUUID();
    expect((await restMiss(t.app, id, { eventId })).statusCode).toBe(201);
    const subscriber = await subscribe(id);
    await received(subscriber, 1);

    expect((await undo(t.app, id, { expectedSeq: 1 })).statusCode).toBe(409);
    expect((await restMiss(t.app, id, { eventId })).statusCode).toBe(200);
    expect((await undo(t.app, id, { expectedSeq: 3 })).statusCode).toBe(200);
    const messages = await received(subscriber, 3);
    expect(messages.map((message) => message.type)).toEqual(['state_updated', 'throw_undone', 'state_updated']);
    expect(messages[1]?.eventSeq).toBe(4);
  });

  it('delivers every message to two subscribers and skips idempotent resends', async () => {
    const { id } = await match301(3);
    const first = await subscribe(id);
    const second = await subscribe(id);
    await received(first, 1);
    await received(second, 1);

    const hit = hitEvent(id, S(20));
    await postThrow(t.app, id, hit);
    expect((await postThrow(t.app, id, hit)).statusCode).toBe(200);
    await undo(t.app, id);

    const expected = ['state_updated', 'throw_registered', 'state_updated', 'throw_undone', 'state_updated'];
    const fromFirst = await received(first, expected.length);
    const fromSecond = await received(second, expected.length);
    expect(fromFirst.map((message) => message.type)).toEqual(expected);
    expect(fromSecond).toEqual(fromFirst);
  });

  it('stops sending to a closed socket', async () => {
    const { id } = await match301(3);
    const subscriber = await subscribe(id);
    await received(subscriber, 1);
    subscriber.socket.terminate();
    await vi.waitFor(() => expect(subscriber.closeCode).not.toBeNull());

    expect((await postThrow(t.app, id, hitEvent(id, S(20)))).statusCode).toBe(201);
    expect(subscriber.messages).toHaveLength(1);
  });

  it('closes with 4404 for an unknown match', async () => {
    const subscriber = await subscribe('nope');
    await vi.waitFor(() => expect(subscriber.closeCode).toBe(MATCH_NOT_FOUND_CLOSE_CODE));
    expect(subscriber.messages).toEqual([]);
  });
});
