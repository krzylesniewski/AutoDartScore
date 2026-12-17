import { TournamentConfig, TournamentEvent } from '@autoscore/schema';
import type { Kysely } from 'kysely';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrateToLatest, openDatabase, type Database } from '../db/index.js';
import { MISS, S, countRows, hitEvent, logEntries } from '../test-helpers.js';
import { TRIPLE_MISS_REASON, createStore, type NewMatch, type Store } from './store.js';

let db: Kysely<Database>;
let store: Store;
let matchId: string;

beforeEach(async () => {
  db = openDatabase(':memory:');
  await migrateToLatest(db);
  store = createStore(db);
  const playerId = (await store.createPlayer({ name: 'Anna', guest: false })).id;
  matchId = await store.createMatch({
    type: 'practice',
    practiceMode: 'free_run',
    startingScore: null,
    legsToWin: null,
    firstPlayerIndex: null,
    countsToStats: false,
    checkoutRange: null,
    checkoutSeed: null,
    checkoutRule: null,
    sniperTargets: null,
    finisherTargets: null,
    playerIds: [playerId],
  });
});
afterEach(async () => {
  await db.destroy();
});

describe('appendThrows', () => {
  it('writes the throws with consecutive seqs in order', async () => {
    await store.appendThrow(hitEvent(matchId, S(20)), null);
    const hits = [hitEvent(matchId, MISS, { sequence: 0 }), hitEvent(matchId, MISS, { sequence: 1 })];

    const { throws, seqs } = await store.appendThrows(hits);
    expect(seqs).toEqual([2, 3]);
    expect(throws.map((record) => record.eventId)).toEqual(hits.map((hit) => hit.eventId));
    expect((await logEntries(db, matchId)).map((entry) => [entry.seq, entry.type, entry.throw_id])).toEqual([
      [1, 'throw', expect.any(String)],
      [2, 'throw', throws[0]?.id],
      [3, 'throw', throws[1]?.id],
    ]);
  });

  it('leaves no row and no log entry from the batch when the second insert fails', async () => {
    const existing = hitEvent(matchId, S(20));
    await store.appendThrow(existing, null);

    await expect(store.appendThrows([hitEvent(matchId, MISS), hitEvent(matchId, MISS, { eventId: existing.eventId })])).rejects.toThrow();
    expect(await countRows(db, 'throws')).toBe(1);
    expect(await logEntries(db, matchId)).toHaveLength(1);
  });
});

describe('review entries', () => {
  const review = { reason: 'near_wire' as const, candidates: [{ segment: 20 as const, multiplier: 1 as const, probability: 0.4 }] };

  it('writes the throw, its flag and the review in one call and returns the seq of the flag', async () => {
    const { throw: record, seq } = await store.appendThrow(hitEvent(matchId, S(20), { confidence: 0.4, review }), {
      reason: 'near_wire',
      actor: 'system',
    });
    expect(seq).toBe(2);
    expect(record.review).toEqual(review);
    const log = await store.loadLog(matchId);
    expect(log.entries).toEqual([
      { seq: 1, type: 'throw', throwId: record.id, createdAt: record.receivedAt },
      { seq: 2, type: 'throw_flagged', throwId: record.id, reason: 'near_wire', actor: 'system', createdAt: record.receivedAt },
    ]);
    expect(log.throws.get(record.id)).toEqual(record);
    expect(await store.findThrowByEventId(record.eventId)).toEqual(record);
  });

  it('leaves the review key out of a throw without one', async () => {
    const { throw: record } = await store.appendThrow(hitEvent(matchId, S(20)), null);
    expect(record).not.toHaveProperty('review');
    expect((await store.loadLog(matchId)).throws.get(record.id)).not.toHaveProperty('review');
  });

  it('appends flags and verifications and reads them back from loadLog and loadLogs', async () => {
    const { throw: record } = await store.appendThrow(hitEvent(matchId, S(20)), null);
    expect(await store.appendFlag(matchId, record.id, 'manual', 'player')).toBe(2);
    expect(await store.appendVerify(matchId, record.id, { segment: 25, multiplier: 2 }, 'player')).toBe(3);
    const log = await store.loadLog(matchId);
    expect(log.entries.slice(1)).toEqual([
      { seq: 2, type: 'throw_flagged', throwId: record.id, reason: 'manual', actor: 'player', createdAt: expect.any(String) as string },
      {
        seq: 3,
        type: 'throw_verified',
        throwId: record.id,
        hit: { segment: 25, multiplier: 2 },
        actor: 'player',
        createdAt: expect.any(String) as string,
      },
    ]);
    expect((await store.loadLogs([matchId])).get(matchId)).toEqual(log);
  });

  it.each([
    ['a flag with an unknown reason', { type: 'throw_flagged', throw_id: 't1', reason: 'guess', actor: 'system' }, /invalid reason/],
    ['a flag with an unknown actor', { type: 'throw_flagged', throw_id: 't1', reason: 'manual', actor: 'camera' }, /invalid actor/],
    ['a flag without a throw id', { type: 'throw_flagged', reason: 'manual', actor: 'player' }, /no throw_id/],
    [
      'a verification with a treble Bull',
      { type: 'throw_verified', throw_id: 't1', segment: 25, multiplier: 3, actor: 'player' },
      /invalid hit/,
    ],
    ['a verification without a hit', { type: 'throw_verified', throw_id: 't1', actor: 'player' }, /invalid hit/],
    ['a verification without an actor', { type: 'throw_verified', throw_id: 't1', segment: 20, multiplier: 1 }, /invalid actor/],
  ] as const)('treats %s as a corrupt log', async (_name, row, message) => {
    const { throw: record } = await store.appendThrow(hitEvent(matchId, S(20)), null);
    const throwId = 'throw_id' in row ? { throw_id: record.id } : {};
    await db
      .insertInto('match_events')
      .values({ match_id: matchId, seq: 2, created_at: '2026-12-01T18:00:00.000Z', ...row, ...throwId })
      .execute();
    await expect(store.loadLog(matchId)).rejects.toThrow(message);
    expect((await store.loadLogs([matchId])).get(matchId)).toBeInstanceOf(Error);
  });

  it.each([
    ['not JSON', '{reason', /review is not JSON/],
    ['not a valid review', JSON.stringify({ reason: 'manual', candidates: [] }), /invalid review/],
  ])('treats a stored review that is %s as a corrupt throw', async (_name, stored, message) => {
    const { throw: record } = await store.appendThrow(hitEvent(matchId, S(20)), null);
    await db.updateTable('throws').set({ review: stored }).where('id', '=', record.id).execute();
    await expect(store.loadLog(matchId)).rejects.toThrow(message);
    await expect(store.findThrowByEventId(record.eventId)).rejects.toThrow(message);
  });
});

describe('checkout attempts', () => {
  it('writes the triple_miss reason only for a triple miss and reads it back', async () => {
    await store.appendCheckoutAttempt(matchId, true);
    await store.appendCheckoutAttempt(matchId, false);
    await store.appendCheckoutAttempt(matchId, false, true);
    expect((await logEntries(db, matchId)).map((row) => row.reason)).toEqual([null, null, TRIPLE_MISS_REASON]);
    const at = expect.any(String) as string;
    const log = await store.loadLog(matchId);
    expect(log.entries).toEqual([
      { seq: 1, type: 'checkout_attempt', success: true, tripleMiss: false, createdAt: at },
      { seq: 2, type: 'checkout_attempt', success: false, tripleMiss: false, createdAt: at },
      { seq: 3, type: 'checkout_attempt', success: false, tripleMiss: true, createdAt: at },
    ]);
    expect((await store.loadLogs([matchId])).get(matchId)).toEqual(log);
  });

  it.each([
    ['an unknown reason', { success: 0, reason: 'other' }],
    ['a successful triple miss', { success: 1, reason: 'triple_miss' }],
  ])('treats a checkout_attempt with %s as a corrupt log', async (_name, row) => {
    await db
      .insertInto('match_events')
      .values({ match_id: matchId, seq: 1, type: 'checkout_attempt', created_at: '2026-12-01T18:00:00.000Z', ...row })
      .execute();
    await expect(store.loadLog(matchId)).rejects.toThrow(/^Corrupt log: checkout_attempt at seq 1 has an invalid reason/);
    expect((await store.loadLogs([matchId])).get(matchId)).toBeInstanceOf(Error);
  });
});

describe('Snajper darts', () => {
  it('writes the triple_miss reason only for a triple miss and reads it back', async () => {
    await store.appendSniperDart(matchId, true);
    await store.appendSniperDart(matchId, false);
    await store.appendSniperDart(matchId, false, true);
    expect((await logEntries(db, matchId)).map((row) => row.reason)).toEqual([null, null, TRIPLE_MISS_REASON]);
    const log = await store.loadLog(matchId);
    expect(log.entries).toMatchObject([
      { type: 'sniper_dart', hit: true, tripleMiss: false, throwId: null },
      { type: 'sniper_dart', hit: false, tripleMiss: false, throwId: null },
      { type: 'sniper_dart', hit: false, tripleMiss: true, throwId: null },
    ]);
    expect((await store.loadLogs([matchId])).get(matchId)).toEqual(log);
  });

  it.each([
    ['an unknown reason', { success: 0, reason: 'other' }],
    ['a triple miss that hit', { success: 1, reason: 'triple_miss' }],
  ])('treats a sniper_dart with %s as a corrupt log', async (_name, row) => {
    await db
      .insertInto('match_events')
      .values({ match_id: matchId, seq: 1, type: 'sniper_dart', created_at: '2026-12-01T18:00:00.000Z', ...row })
      .execute();
    await expect(store.loadLog(matchId)).rejects.toThrow(/^Corrupt log: sniper_dart at seq 1 has an invalid reason/);
  });
});

describe('Snajper camera hits', () => {
  it('writes the throw and a sniper_dart with its id and decision, without a throw entry', async () => {
    const hit = hitEvent(matchId, S(20), { source: 'camera-1' });
    const { throw: record, seq } = await store.appendSniperHit(hit, { success: true });
    expect(seq).toBe(1);
    expect(record).toMatchObject({ eventId: hit.eventId, source: 'camera-1', segment: 20, multiplier: 1 });
    const missed = await store.appendSniperHit(hitEvent(matchId, MISS), { success: false });
    expect(missed.seq).toBe(2);
    const log = await store.loadLog(matchId);
    expect(log.entries).toEqual([
      { seq: 1, type: 'sniper_dart', hit: true, tripleMiss: false, throwId: record.id, createdAt: record.receivedAt },
      { seq: 2, type: 'sniper_dart', hit: false, tripleMiss: false, throwId: missed.throw.id, createdAt: missed.throw.receivedAt },
    ]);
    expect(log.throws.get(record.id)).toEqual(record);
    expect(await store.findThrowByEventId(hit.eventId)).toEqual(record);
    expect((await store.loadLogs([matchId])).get(matchId)).toEqual(log);
  });

  it('writes the throw and its flag without a step', async () => {
    const { throw: record, seq } = await store.appendSniperHit(hitEvent(matchId, S(20), { confidence: 0.4 }), {
      flag: { reason: 'low_confidence', actor: 'system' },
    });
    expect(seq).toBe(1);
    expect((await store.loadLog(matchId)).entries).toEqual([
      { seq: 1, type: 'throw_flagged', throwId: record.id, reason: 'low_confidence', actor: 'system', createdAt: record.receivedAt },
    ]);
  });

  it('reads a manual sniper_dart with a null throw id', async () => {
    await store.appendSniperDart(matchId, true);
    expect((await store.loadLog(matchId)).entries).toEqual([
      { seq: 1, type: 'sniper_dart', hit: true, tripleMiss: false, throwId: null, createdAt: expect.any(String) as string },
    ]);
  });

  it('writes the verification and the step of the same throw and returns the seq of the step', async () => {
    const { throw: record } = await store.appendSniperHit(hitEvent(matchId, S(20), { confidence: 0.4 }), {
      flag: { reason: 'low_confidence', actor: 'system' },
    });
    expect(await store.appendSniperVerify(matchId, record.id, { segment: 20, multiplier: 2 }, true)).toBe(3);
    expect((await store.loadLog(matchId)).entries.slice(1)).toEqual([
      {
        seq: 2,
        type: 'throw_verified',
        throwId: record.id,
        hit: { segment: 20, multiplier: 2 },
        actor: 'player',
        createdAt: expect.any(String) as string,
      },
      { seq: 3, type: 'sniper_dart', hit: true, tripleMiss: false, throwId: record.id, createdAt: expect.any(String) as string },
    ]);
  });

  it('leaves no throw and no entry when the eventId is taken', async () => {
    const hit = hitEvent(matchId, S(20));
    await store.appendSniperHit(hit, { success: true });
    await expect(store.appendSniperHit({ ...hit, segment: 5 }, { success: false })).rejects.toThrow();
    expect(await countRows(db, 'throws')).toBe(1);
    expect(await logEntries(db, matchId)).toHaveLength(1);
  });
});

describe('Snajper order entries', () => {
  const createdAt = expect.any(String) as string;

  it('reads back a player order and a target order', async () => {
    expect(await store.appendSniperOrder(matchId, { playerIds: ['p2', 'p1', 'p3'] })).toBe(1);
    const targets = [
      { segment: 25, multiplier: 2 },
      { segment: 20, multiplier: 2 },
      { segment: 25, multiplier: 1 },
      { segment: 6, multiplier: 3 },
    ] as const;
    expect(await store.appendSniperOrder(matchId, { targets })).toBe(2);
    expect((await store.loadLog(matchId)).entries).toEqual([
      { seq: 1, type: 'sniper_players_reordered', playerIds: ['p2', 'p1', 'p3'], createdAt },
      { seq: 2, type: 'sniper_targets_reordered', targets, createdAt },
    ]);
    const rows = await db.selectFrom('match_events').select(['type', 'sniper_order']).orderBy('seq').execute();
    expect(rows).toEqual([
      { type: 'sniper_players_reordered', sniper_order: 'p2,p1,p3' },
      { type: 'sniper_targets_reordered', sniper_order: 'Bull,D20,25,T6' },
    ]);
  });

  it.each([
    ['sniper_players_reordered', null],
    ['sniper_players_reordered', ''],
    ['sniper_players_reordered', 'p1,,p2'],
    ['sniper_targets_reordered', null],
    ['sniper_targets_reordered', ''],
    ['sniper_targets_reordered', 'D20,D07'],
  ] as const)('fails a %s row with sniper_order %j as a corrupt log', async (type, sniperOrder) => {
    await db
      .insertInto('match_events')
      .values({ match_id: matchId, seq: 1, type, sniper_order: sniperOrder, created_at: new Date().toISOString() })
      .execute();
    await expect(store.loadLog(matchId)).rejects.toThrow(`Corrupt log: ${type} at seq 1 has an invalid sniper_order`);
  });
});

describe('Finisher entries', () => {
  const createdAt = expect.any(String) as string;

  it('writes and reads back an attempt, a skip and an undo', async () => {
    expect(await store.appendFinisherAttempt(matchId, true)).toBe(1);
    expect(await store.appendFinisherAttempt(matchId, false)).toBe(2);
    expect(await store.appendFinisherSkip(matchId)).toBe(3);
    expect(await store.appendFinisherUndo(matchId)).toBe(4);
    const log = await store.loadLog(matchId);
    expect(log.entries).toEqual([
      { seq: 1, type: 'finisher_attempt', success: true, createdAt },
      { seq: 2, type: 'finisher_attempt', success: false, createdAt },
      { seq: 3, type: 'finisher_skipped', createdAt },
      { seq: 4, type: 'finisher_step_undone', createdAt },
    ]);
    expect((await store.loadLogs([matchId])).get(matchId)).toEqual(log);
  });

  it('writes and reads back a player order and a target order', async () => {
    expect(await store.appendFinisherOrder(matchId, { playerIds: ['p2', 'p1', 'p3'] })).toBe(1);
    expect(await store.appendFinisherOrder(matchId, { targets: [121, 40, 87] })).toBe(2);
    expect((await store.loadLog(matchId)).entries).toEqual([
      { seq: 1, type: 'finisher_players_reordered', playerIds: ['p2', 'p1', 'p3'], createdAt },
      { seq: 2, type: 'finisher_targets_reordered', targets: [121, 40, 87], createdAt },
    ]);
    const rows = await db.selectFrom('match_events').select(['type', 'sniper_order', 'finisher_order']).orderBy('seq').execute();
    expect(rows).toEqual([
      { type: 'finisher_players_reordered', sniper_order: null, finisher_order: 'p2,p1,p3' },
      { type: 'finisher_targets_reordered', sniper_order: null, finisher_order: '121,40,87' },
    ]);
  });

  it('fails a finisher_attempt row without success as a corrupt log', async () => {
    await db
      .insertInto('match_events')
      .values({ match_id: matchId, seq: 1, type: 'finisher_attempt', created_at: new Date().toISOString() })
      .execute();
    await expect(store.loadLog(matchId)).rejects.toThrow('Corrupt log: finisher_attempt at seq 1 has no success');
    expect((await store.loadLogs([matchId])).get(matchId)).toBeInstanceOf(Error);
  });

  it.each([
    ['finisher_players_reordered', null],
    ['finisher_players_reordered', ''],
    ['finisher_players_reordered', 'p1,,p2'],
    ['finisher_targets_reordered', null],
    ['finisher_targets_reordered', ''],
    ['finisher_targets_reordered', '121,040'],
  ] as const)('fails a %s row with finisher_order %j as a corrupt log', async (type, finisherOrder) => {
    await db
      .insertInto('match_events')
      .values({ match_id: matchId, seq: 1, type, finisher_order: finisherOrder, created_at: new Date().toISOString() })
      .execute();
    await expect(store.loadLog(matchId)).rejects.toThrow(`Corrupt log: ${type} at seq 1 has an invalid finisher_order`);
  });
});

describe('tournaments', () => {
  async function tournament(): Promise<string> {
    const ids = [];
    for (const name of ['Bartek', 'Celina', 'Darek']) {
      ids.push((await store.createPlayer({ name, guest: false })).id);
    }
    const config = TournamentConfig.parse({ name: 'Liga testowa', format: 'league', playerIds: ids, startingScore: 301 });
    return store.createTournament(config, [...ids].reverse());
  }

  const fixtureMatch = (playerIds: readonly string[]): NewMatch => ({
    type: 'match',
    practiceMode: null,
    startingScore: 301,
    legsToWin: 1,
    firstPlayerIndex: 0,
    countsToStats: true,
    checkoutRange: null,
    checkoutSeed: null,
    checkoutRule: null,
    sniperTargets: null,
    finisherTargets: null,
    playerIds,
  });

  it('stores the config, the players in entry order and the first draw', async () => {
    const id = await tournament();
    expect(id).toMatch(/^t_[A-Za-z0-9_-]{22}$/);
    const stored = await store.findTournament(id);
    const playerIds = stored?.players.map((player) => player.id) ?? [];
    expect(stored?.config).toMatchObject({ name: 'Liga testowa', format: 'league', playerIds, startingScore: 301, sharing: true });
    expect(stored?.players.map((player) => player.name)).toEqual(['Bartek', 'Celina', 'Darek']);
    const [draw, ...rest] = await store.loadTournamentLog(id);
    expect(draw).toMatchObject({ type: 'draw', order: [...playerIds].reverse(), seq: 1 });
    expect(rest).toEqual([]);
    expect(await store.findTournament('t_nope')).toBeNull();
  });

  it('links the fixture match to the tournament and logs the start in one step', async () => {
    const id = await tournament();
    const players = (await store.findTournament(id))?.players.map((player) => player.id) ?? [];
    const started = await store.startFixture(id, 'g-1', fixtureMatch(players.slice(0, 2)));
    expect(started.seq).toBe(2);
    const link = { id, name: 'Liga testowa', format: 'league', fixtureId: 'g-1' };
    expect((await store.findMatch(started.matchId))?.tournament).toEqual(link);
    expect((await store.findMatch(matchId))?.tournament).toBeNull();
    expect((await store.listMatches({ tournamentId: id })).map((match) => [match.id, match.tournament])).toEqual([[started.matchId, link]]);
    expect((await store.loadTournamentLog(id)).at(-1)).toMatchObject({
      type: 'fixture_started',
      fixtureId: 'g-1',
      matchId: started.matchId,
      seq: 2,
    });
  });

  it('lists only tournament matches or only the others with inTournament', async () => {
    const id = await tournament();
    const players = (await store.findTournament(id))?.players.map((player) => player.id) ?? [];
    const { matchId: fixtureId } = await store.startFixture(id, 'g-1', fixtureMatch(players.slice(0, 2)));
    const plainId = await store.createMatch(fixtureMatch(players.slice(0, 2)));
    const ids = async (inTournament: boolean | undefined) =>
      (await store.listMatches({ types: ['match'], inTournament })).map((match) => match.id);

    expect(await ids(true)).toEqual([fixtureId]);
    expect(await ids(false)).toEqual([plainId]);
    expect((await ids(undefined)).sort()).toEqual([fixtureId, plainId].sort());
  });

  it('leaves no match and no log entry when the start fails', async () => {
    const id = await tournament();
    await expect(store.startFixture(id, 'g-1', fixtureMatch(['nope', 'nada']))).rejects.toThrow();
    expect(await countRows(db, 'matches')).toBe(1);
    expect(await store.loadTournamentLog(id)).toHaveLength(1);
  });

  it('abandons the matches and logs the withdrawal in one step', async () => {
    const id = await tournament();
    const players = (await store.findTournament(id))?.players.map((player) => player.id) ?? [];
    const started = await store.startFixture(id, 'g-1', fixtureMatch(players.slice(0, 2)));
    await store.appendThrow(hitEvent(started.matchId, S(20)), null);

    expect(await store.withdrawPlayer(id, players[1] ?? '', [started.matchId])).toBe(3);
    expect((await logEntries(db, started.matchId)).map((entry) => [entry.seq, entry.type, entry.player_id, entry.reason])).toEqual([
      [1, 'throw', null, null],
      [2, 'match_abandoned', players[1], null],
    ]);
    expect((await store.loadTournamentLog(id)).at(-1)).toMatchObject({ type: 'player_withdrawn', playerId: players[1], seq: 3 });

    expect(await store.withdrawPlayer(id, players[2] ?? '', [])).toBe(4);
    expect(await logEntries(db, started.matchId)).toHaveLength(2);
  });

  it('leaves no abandonment when the withdrawal entry fails', async () => {
    const id = await tournament();
    const players = (await store.findTournament(id))?.players.map((player) => player.id) ?? [];
    const started = await store.startFixture(id, 'g-1', fixtureMatch(players.slice(0, 2)));
    const before = await countRows(db, 'match_events');

    await expect(store.withdrawPlayer('t_nope', players[0] ?? '', [started.matchId])).rejects.toThrow();
    expect(await countRows(db, 'match_events')).toBe(before);
    expect(await logEntries(db, started.matchId)).toEqual([]);
    expect(await store.loadTournamentLog('t_nope')).toEqual([]);
  });

  it('round-trips every event type and rejects a corrupt row', async () => {
    const id = await tournament();
    const playerId = (await store.findTournament(id))?.players[0]?.id ?? '';
    await store.appendTournamentEvent(id, { type: 'player_withdrawn', playerId });
    await store.appendTournamentEvent(id, { type: 'result_corrected', fixtureId: 'g-1', legs: [0, 1] });
    await store.appendTournamentEvent(id, { type: 'sharing_changed', sharing: false });
    expect(await store.appendTournamentEvent(id, { type: 'archived' })).toBe(5);
    expect((await store.loadTournamentLog(id)).slice(1).map((entry) => TournamentEvent.parse(entry))).toEqual([
      { type: 'player_withdrawn', playerId },
      { type: 'result_corrected', fixtureId: 'g-1', legs: [0, 1] },
      { type: 'sharing_changed', sharing: false },
      { type: 'archived' },
    ]);

    await db
      .insertInto('tournament_events')
      .values({ tournament_id: id, seq: 6, type: 'draw', draw_order: 'nie json', created_at: new Date().toISOString() })
      .execute();
    await expect(store.loadTournamentLog(id)).rejects.toThrow('Corrupt tournament log: draw at seq 6');
  });
});
