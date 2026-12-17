import { checkoutTarget } from '@autoscore/engine';
import type { MatchSnapshot } from '@autoscore/schema';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { defaultPlayerColor } from '../store/player-color.js';
import { LEG_301 } from '../test-helpers.js';
import { migrateTo, migrateToLatest, openDatabase } from './index.js';

describe('migrateToLatest', () => {
  it('creates the tables and is a no-op the second time', async () => {
    const db = openDatabase(':memory:');
    await migrateToLatest(db);
    await migrateToLatest(db);
    const tables = await db.introspection.getTables();
    expect(tables.map((table) => table.name).sort()).toEqual([
      'camera_calibrations',
      'camera_photo_export_items',
      'camera_photo_exports',
      'camera_photos',
      'cameras',
      'match_events',
      'match_players',
      'matches',
      'player_changes',
      'players',
      'throws',
      'tournament_events',
      'tournament_players',
      'tournaments',
    ]);
    await db.destroy();
  });

  it('keeps the log written under 0001_initial', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0001_initial');
    const createdAt = '2026-10-15T18:30:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, guest: 0, created_at: createdAt },
        { id: 'p2', name: 'Bartek', avatar: null, guest: 0, created_at: createdAt },
      ])
      .execute();
    await db
      .insertInto('matches')
      .values({
        id: 'm1',
        type: 'match',
        practice_mode: null,
        starting_score: 301,
        legs_to_win: 2,
        first_player_index: 0,
        counts_to_stats: 1,
        created_at: createdAt,
      })
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
      ])
      .execute();
    const dart = { match_id: 'm1', source: 'keypad', sequence: 0, confidence: 1, detected_at: createdAt, received_at: createdAt };
    await db
      .insertInto('throws')
      .values([
        { ...dart, id: 't1', event_id: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d', segment: 20, multiplier: 3 },
        { ...dart, id: 't2', event_id: '5c9f8b72-3d1a-4a6f-8e2b-7d4c3b2a1f0e', segment: 19, multiplier: 1 },
      ])
      .execute();
    await db
      .insertInto('match_events')
      .values([
        { match_id: 'm1', seq: 1, type: 'throw', throw_id: 't1', created_at: createdAt },
        { match_id: 'm1', seq: 2, type: 'throw', throw_id: 't2', created_at: createdAt },
        { match_id: 'm1', seq: 3, type: 'undo', throw_id: 't2', created_at: createdAt },
      ])
      .execute();

    await migrateToLatest(db);
    const rows = await db.selectFrom('match_events').selectAll().orderBy('seq').execute();
    const empty = {
      player_id: null,
      reason: null,
      success: null,
      segment: null,
      multiplier: null,
      actor: null,
      sniper_order: null,
      finisher_order: null,
      created_at: createdAt,
    };
    expect(rows).toEqual([
      { match_id: 'm1', seq: 1, type: 'throw', throw_id: 't1', ...empty },
      { match_id: 'm1', seq: 2, type: 'throw', throw_id: 't2', ...empty },
      { match_id: 'm1', seq: 3, type: 'undo', throw_id: 't2', ...empty },
    ]);

    const app = await buildApp({ db, auth: null });
    try {
      const response = await app.inject({ method: 'GET', url: '/matches/m1' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({ eventSeq: 3, status: 'in_progress', currentDarts: [{ segment: 20, multiplier: 3 }] });
      expect(response.json<MatchSnapshot>().players.map((player) => player.remaining)).toEqual([241, 301]);
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('keeps the players created under 0002_match_lifecycle', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0002_match_lifecycle');
    const createdAt = '2026-10-15T18:30:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: '🎯', guest: 0, created_at: createdAt },
        { id: 'p2', name: 'Bartek', avatar: null, guest: 0, created_at: createdAt },
      ])
      .execute();

    await migrateToLatest(db);
    const app = await buildApp({ db, auth: null });
    try {
      const response = await app.inject({ method: 'GET', url: '/players' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual([
        { id: 'p1', name: 'Anna', avatar: '🎯', color: 2, guest: false, archivedAt: null, createdAt },
        { id: 'p2', name: 'Bartek', avatar: null, color: 3, guest: false, archivedAt: null, createdAt },
      ]);
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('reads the games written under 0004_player_color without checkouts', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0004_player_color');
    const createdAt = '2026-10-15T18:30:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: createdAt },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: createdAt },
      ])
      .execute();
    await db
      .insertInto('matches')
      .values([
        {
          id: 'm1',
          type: 'match',
          practice_mode: null,
          starting_score: 301,
          legs_to_win: 1,
          first_player_index: 0,
          counts_to_stats: 1,
          created_at: createdAt,
        },
        {
          id: 'f1',
          type: 'practice',
          practice_mode: 'free_run',
          starting_score: null,
          legs_to_win: null,
          first_player_index: null,
          counts_to_stats: 0,
          created_at: createdAt,
        },
      ])
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
        { match_id: 'f1', player_id: 'p1', position: 0 },
      ])
      .execute();
    const dart = { source: 'keypad', sequence: 0, confidence: 1, detected_at: createdAt, received_at: createdAt };
    await db
      .insertInto('throws')
      .values([
        { ...dart, match_id: 'm1', id: 't1', event_id: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d', segment: 20, multiplier: 3 },
        { ...dart, match_id: 'f1', id: 't2', event_id: '5c9f8b72-3d1a-4a6f-8e2b-7d4c3b2a1f0e', segment: 19, multiplier: 1 },
        { ...dart, match_id: 'f1', id: 't3', event_id: '6d0a9c83-4e2b-4b7a-9f3c-8e5d4c3b2a1f', segment: 5, multiplier: 1 },
      ])
      .execute();
    await db
      .insertInto('match_events')
      .values([
        { match_id: 'm1', seq: 1, type: 'throw', throw_id: 't1', player_id: null, reason: null, created_at: createdAt },
        { match_id: 'f1', seq: 1, type: 'throw', throw_id: 't2', player_id: null, reason: null, created_at: createdAt },
        { match_id: 'f1', seq: 2, type: 'throw', throw_id: 't3', player_id: null, reason: null, created_at: createdAt },
      ])
      .execute();

    await migrateToLatest(db);
    const matches = await db
      .selectFrom('matches')
      .select(['id', 'checkout_range', 'checkout_seed', 'checkout_rule'])
      .orderBy('id')
      .execute();
    expect(matches).toEqual([
      { id: 'f1', checkout_range: null, checkout_seed: null, checkout_rule: null },
      { id: 'm1', checkout_range: null, checkout_seed: null, checkout_rule: null },
    ]);
    const events = await db.selectFrom('match_events').select('success').execute();
    expect(events).toEqual([{ success: null }, { success: null }, { success: null }]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const match = await app.inject({ method: 'GET', url: '/matches/m1' });
      expect(match.statusCode).toBe(200);
      expect(match.json()).toMatchObject({
        eventSeq: 1,
        status: 'in_progress',
        currentDarts: [{ segment: 20, multiplier: 3 }],
        freeRun: null,
        checkouts: null,
      });
      expect(match.json<MatchSnapshot>().players.map((player) => player.remaining)).toEqual([241, 301]);

      const freeRun = await app.inject({ method: 'GET', url: '/matches/f1' });
      expect(freeRun.statusCode).toBe(200);
      expect(freeRun.json()).toMatchObject({
        eventSeq: 2,
        practiceMode: 'free_run',
        freeRun: { dartsThrown: 2, totalPoints: 24 },
        checkouts: null,
      });

      const created = await app.inject({
        method: 'POST',
        url: '/matches',
        payload: { type: 'practice', practiceMode: 'checkouts', playerIds: ['p1'], checkoutRange: '2-50' },
      });
      expect(created.statusCode).toBe(201);
      expect(created.json()).toMatchObject({ practiceMode: 'checkouts', checkouts: { range: '2-50', attempts: 0 } });
      const attempt = await app.inject({
        method: 'POST',
        url: `/matches/${created.json<MatchSnapshot>().id}/checkout-attempts`,
        payload: { success: true },
      });
      expect(attempt.statusCode).toBe(201);
      expect(attempt.json<MatchSnapshot>().checkouts).toMatchObject({ attempts: 1, successes: 1 });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('keeps the old checkout rule for sessions written under 0005_checkout_practice', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0005_checkout_practice');
    const createdAt = '2026-10-24T18:30:00.000Z';
    const seed = 424_242;
    const target = (n: number) => checkoutTarget(seed, '51-100', n);
    await db.insertInto('players').values({ id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: createdAt }).execute();
    const practice = {
      type: 'practice',
      starting_score: null,
      legs_to_win: null,
      first_player_index: null,
      counts_to_stats: 0,
      created_at: createdAt,
    };
    await db
      .insertInto('matches')
      .values([
        { ...practice, id: 'c1', practice_mode: 'checkouts', checkout_range: '51-100', checkout_seed: seed },
        { ...practice, id: 'f1', practice_mode: 'free_run', checkout_range: null, checkout_seed: null },
      ])
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'c1', player_id: 'p1', position: 0 },
        { match_id: 'f1', player_id: 'p1', position: 0 },
      ])
      .execute();
    const entry = { match_id: 'c1', throw_id: null, player_id: null, reason: null, created_at: createdAt };
    await db
      .insertInto('match_events')
      .values([
        { ...entry, seq: 1, type: 'checkout_attempt', success: 1 },
        { ...entry, seq: 2, type: 'checkout_attempt', success: 0 },
        { ...entry, seq: 3, type: 'checkout_attempt', success: 1 },
        { ...entry, seq: 4, type: 'checkout_attempt_undone', success: null },
        { ...entry, seq: 5, type: 'checkout_attempt', success: 0 },
      ])
      .execute();

    await migrateToLatest(db);
    const matches = await db.selectFrom('matches').select(['id', 'checkout_rule']).orderBy('id').execute();
    expect(matches).toEqual([
      { id: 'c1', checkout_rule: 'new_each_attempt' },
      { id: 'f1', checkout_rule: null },
    ]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const session = await app.inject({ method: 'GET', url: '/matches/c1' });
      expect(session.statusCode).toBe(200);
      expect(session.json<MatchSnapshot>().checkouts).toEqual({
        range: '51-100',
        target: target(3),
        attempts: 3,
        successes: 1,
        skips: 0,
        history: [
          { target: target(0), success: true },
          { target: target(1), success: false },
          { target: target(2), success: false },
        ],
      });

      const failed = await app.inject({ method: 'POST', url: '/matches/c1/checkout-attempts', payload: { success: false } });
      expect(failed.statusCode).toBe(201);
      expect(failed.json<MatchSnapshot>().checkouts).toMatchObject({ target: target(4), attempts: 4 });
      expect(failed.json<MatchSnapshot>().checkouts?.history.at(-1)).toEqual({ target: target(3), success: false });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('gives the players and profile changes from before 0004_player_color the default color', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0003_player_changes');
    const createdAt = '2026-10-15T18:30:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'anna', name: 'Anna', avatar: null, guest: 0, created_at: createdAt },
        { id: 'p2', name: 'Bartek', avatar: null, guest: 0, created_at: createdAt },
      ])
      .execute();
    await db
      .insertInto('player_changes')
      .values({ player_id: 'p2', seq: 1, name: 'Bartosz', avatar: '🎯', guest: 0, archived_at: null, created_at: createdAt })
      .execute();

    await migrateToLatest(db);
    const app = await buildApp({ db, auth: null });
    try {
      const response = await app.inject({ method: 'GET', url: '/players' });
      expect(response.statusCode).toBe(200);
      const players: { id: string; name: string; color: number }[] = response.json();
      expect(players.map(({ id, name }) => [id, name])).toEqual([
        ['anna', 'Anna'],
        ['p2', 'Bartosz'],
      ]);
      for (const player of players) {
        expect(player.color).toBe(defaultPlayerColor(player.id));
      }
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the list indexes under 0007_list_indexes and keeps the games written under 0006_checkout_rule', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0006_checkout_rule');
    const createdAt = '2026-11-15T18:30:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: createdAt },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: createdAt },
      ])
      .execute();
    await db
      .insertInto('matches')
      .values({
        id: 'm1',
        type: 'match',
        practice_mode: null,
        starting_score: 301,
        legs_to_win: 1,
        first_player_index: 0,
        counts_to_stats: 1,
        checkout_range: null,
        checkout_seed: null,
        checkout_rule: null,
        created_at: createdAt,
      })
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
      ])
      .execute();
    const darts = LEG_301.map(([segment, multiplier], index) => ({
      id: `t${index + 1}`,
      match_id: 'm1',
      event_id: `00000000-0000-4000-8000-00000000000${index + 1}`,
      source: 'keypad',
      sequence: index,
      segment,
      multiplier,
      confidence: 1,
      detected_at: createdAt,
      received_at: createdAt,
    }));
    await db.insertInto('throws').values(darts).execute();
    await db
      .insertInto('match_events')
      .values(
        darts.map((dart, index) => ({
          match_id: 'm1',
          seq: index + 1,
          type: 'throw' as const,
          throw_id: dart.id,
          player_id: null,
          reason: null,
          success: null,
          created_at: createdAt,
        })),
      )
      .execute();
    const rows = async () => ({
      matches: await db.selectFrom('matches').selectAll().execute(),
      matchPlayers: await db.selectFrom('match_players').selectAll().orderBy('position').execute(),
      throws: await db.selectFrom('throws').selectAll().orderBy('id').execute(),
      events: await db.selectFrom('match_events').selectAll().orderBy('seq').execute(),
    });
    const indexes = async () =>
      (
        await sql<{ name: string }>`select name from sqlite_master where type = 'index' and name like '%_idx' order by name`.execute(db)
      ).rows.map((row) => row.name);
    const migrations = async () =>
      (await sql<{ name: string }>`select name from kysely_migration order by name`.execute(db)).rows.map((row) => row.name);
    const before = await rows();
    expect(await indexes()).toEqual([]);

    await migrateTo(db, '0007_list_indexes');
    expect(await indexes()).toEqual(['match_players_player_id_idx', 'throws_match_id_idx']);
    expect(await rows()).toEqual(before);
    const applied = await migrations();
    expect(applied.at(-1)).toBe('0007_list_indexes');

    await migrateTo(db, '0007_list_indexes');
    expect(await migrations()).toEqual(applied);
    expect(await indexes()).toEqual(['match_players_player_id_idx', 'throws_match_id_idx']);
    expect(await rows()).toEqual(before);

    await migrateToLatest(db);
    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const list = await app.inject({ method: 'GET', url: '/matches' });
      expect(list.statusCode).toBe(200);
      expect(list.json()).toMatchObject([{ id: 'm1', status: 'finished', winnerId: 'p1' }]);
      const rankings = await app.inject({ method: 'GET', url: '/stats/rankings' });
      expect(rankings.statusCode).toBe(200);
      expect(rankings.json()).toMatchObject({ games: 1, legs: 1 });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the tournament tables under 0008_tournaments and reads a match written under 0007_list_indexes', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0007_list_indexes');
    const createdAt = '2026-11-16T18:30:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: createdAt },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: createdAt },
      ])
      .execute();
    await db
      .insertInto('matches')
      .values({
        id: 'm1',
        type: 'match',
        practice_mode: null,
        starting_score: 301,
        legs_to_win: 1,
        first_player_index: 0,
        counts_to_stats: 1,
        checkout_range: null,
        checkout_seed: null,
        checkout_rule: null,
        created_at: createdAt,
      })
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
      ])
      .execute();
    const darts = LEG_301.slice(0, 4).map(([segment, multiplier], index) => ({
      id: `t${index + 1}`,
      match_id: 'm1',
      event_id: `00000000-0000-4000-8000-00000000000${index + 1}`,
      source: 'keypad',
      sequence: index,
      segment,
      multiplier,
      confidence: 1,
      detected_at: createdAt,
      received_at: createdAt,
    }));
    await db.insertInto('throws').values(darts).execute();
    await db
      .insertInto('match_events')
      .values(
        darts.map((dart, index) => ({
          match_id: 'm1',
          seq: index + 1,
          type: 'throw' as const,
          throw_id: dart.id,
          player_id: null,
          reason: null,
          success: null,
          created_at: createdAt,
        })),
      )
      .execute();

    await migrateToLatest(db);
    const tables = (await db.introspection.getTables()).map((table) => table.name);
    expect(tables).toEqual(expect.arrayContaining(['tournaments', 'tournament_players', 'tournament_events']));
    expect(await db.selectFrom('matches').select(['id', 'tournament_id', 'fixture_id']).execute()).toEqual([
      { id: 'm1', tournament_id: null, fixture_id: null },
    ]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const match = await app.inject({ method: 'GET', url: '/matches/m1' });
      expect(match.statusCode).toBe(200);
      expect(match.json()).toMatchObject({ eventSeq: 4, status: 'in_progress', tournament: null });
      expect(match.json<MatchSnapshot>().players.map((player) => player.remaining)).toEqual([121, 301]);
      const list = await app.inject({ method: 'GET', url: '/matches' });
      expect(list.statusCode).toBe(200);
      expect(list.json()).toMatchObject([{ id: 'm1', tournament: null }]);
      const tournaments = await app.inject({ method: 'GET', url: '/tournaments' });
      expect(tournaments.statusCode).toBe(200);
      expect(tournaments.json()).toEqual([]);
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the cameras table under 0009_cameras and reads a player written under 0008_tournaments', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0008_tournaments');
    const createdAt = '2026-11-30T18:00:00.000Z';
    await db.insertInto('players').values({ id: 'p1', name: 'Anna', avatar: null, color: 3, guest: 0, created_at: createdAt }).execute();

    await migrateToLatest(db);
    const tables = (await db.introspection.getTables()).map((table) => table.name);
    expect(tables).toContain('cameras');
    expect(await db.selectFrom('cameras').selectAll().execute()).toEqual([]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const players = await app.inject({ method: 'GET', url: '/players' });
      expect(players.statusCode).toBe(200);
      expect(players.json()).toMatchObject([{ id: 'p1', name: 'Anna', color: 3 }]);
      const cameras = await app.inject({ method: 'GET', url: '/cameras' });
      expect(cameras.statusCode).toBe(200);
      expect(cameras.json()).toEqual([]);
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the camera_calibrations table under 0010_camera_calibrations and keeps a camera paired under 0009_cameras', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0009_cameras');
    const pairedAt = '2026-11-30T18:00:00.000Z';
    await db
      .insertInto('cameras')
      .values({
        id: '0123456789abcdef',
        name: 'iPhone',
        token_hash: 'h'.repeat(64),
        paired_at: pairedAt,
        last_seen_at: pairedAt,
        disconnected_at: null,
      })
      .execute();

    await migrateToLatest(db);
    const table = (await db.introspection.getTables()).find((candidate) => candidate.name === 'camera_calibrations');
    expect(table?.columns.map((column) => [column.name, column.dataType.toLowerCase()])).toEqual([
      ['camera_id', 'text'],
      ['seq', 'integer'],
      ['image_width', 'integer'],
      ['image_height', 'integer'],
      ['p1_x', 'real'],
      ['p1_y', 'real'],
      ['p2_x', 'real'],
      ['p2_y', 'real'],
      ['p3_x', 'real'],
      ['p3_y', 'real'],
      ['p4_x', 'real'],
      ['p4_y', 'real'],
      ['created_at', 'text'],
    ]);
    expect(await db.selectFrom('camera_calibrations').selectAll().execute()).toEqual([]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const cameras = await app.inject({ method: 'GET', url: '/cameras' });
      expect(cameras.statusCode).toBe(200);
      expect(cameras.json()).toEqual([{ id: '0123456789abcdef', name: 'iPhone', pairedAt, lastSeenAt: pairedAt, liveHits: true }]);
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the camera_photos table under 0011_camera_photos and keeps a calibration saved under 0010_camera_calibrations', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0010_camera_calibrations');
    const pairedAt = '2026-12-01T18:00:00.000Z';
    await db
      .insertInto('cameras')
      .values({
        id: '0123456789abcdef',
        name: 'iPhone',
        token_hash: 'h'.repeat(64),
        paired_at: pairedAt,
        last_seen_at: pairedAt,
        disconnected_at: null,
      })
      .execute();
    const points = { p1_x: 640, p1_y: 80, p2_x: 1000, p2_y: 360, p3_x: 640, p3_y: 650, p4_x: 280, p4_y: 360 };
    await db
      .insertInto('camera_calibrations')
      .values({ camera_id: '0123456789abcdef', seq: 1, image_width: 1280, image_height: 720, ...points, created_at: pairedAt })
      .execute();

    await migrateToLatest(db);
    const table = (await db.introspection.getTables()).find((candidate) => candidate.name === 'camera_photos');
    expect(table?.columns.map((column) => [column.name, column.dataType.toLowerCase(), column.isNullable])).toEqual([
      ['id', 'text', false],
      ['camera_id', 'text', false],
      ['match_id', 'text', false],
      ['series', 'integer', false],
      ['dart', 'integer', false],
      ['taken_at', 'text', false],
      ['received_at', 'text', false],
      ['image_width', 'integer', false],
      ['image_height', 'integer', false],
      ['p1_x', 'real', false],
      ['p1_y', 'real', false],
      ['p2_x', 'real', false],
      ['p2_y', 'real', false],
      ['p3_x', 'real', false],
      ['p3_y', 'real', false],
      ['p4_x', 'real', false],
      ['p4_y', 'real', false],
      ['bytes', 'integer', false],
      ['file', 'text', false],
      ['deleted_at', 'text', true],
    ]);
    const indexes = await sql<{
      name: string;
    }>`select name from sqlite_master where type = 'index' and tbl_name = 'camera_photos' and name like '%_idx' order by name`.execute(db);
    expect(indexes.rows.map((row) => row.name)).toEqual(['camera_photos_camera_id_idx', 'camera_photos_match_id_idx']);
    expect(await db.selectFrom('camera_photos').selectAll().execute()).toEqual([]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const calibration = await app.inject({ method: 'GET', url: '/cameras/0123456789abcdef/calibration' });
      expect(calibration.statusCode).toBe(200);
      expect(calibration.json()).toMatchObject({ imageWidth: 1280, imageHeight: 720, points: [{ x: 640, y: 80 }, {}, {}, {}] });
      const summary = await app.inject({ method: 'GET', url: '/cameras/0123456789abcdef/photos' });
      expect(summary.statusCode).toBe(200);
      expect(summary.json()).toEqual({ photos: 0, labelled: 0, bytes: 0 });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the export tables under 0012_camera_photo_exports and keeps a photo saved under 0011_camera_photos', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0011_camera_photos');
    const at = '2026-12-01T18:00:00.000Z';
    await db
      .insertInto('cameras')
      .values({
        id: '0123456789abcdef',
        name: 'iPhone',
        token_hash: 'h'.repeat(64),
        paired_at: at,
        last_seen_at: at,
        disconnected_at: null,
      })
      .execute();
    await db
      .insertInto('matches')
      .values({
        id: 'm1',
        type: 'match',
        practice_mode: null,
        starting_score: 301,
        legs_to_win: 1,
        first_player_index: 0,
        counts_to_stats: 1,
        checkout_range: null,
        checkout_seed: null,
        checkout_rule: null,
        created_at: at,
      })
      .execute();
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: at },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: at },
      ])
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
      ])
      .execute();
    const photo = {
      id: '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69',
      camera_id: '0123456789abcdef',
      match_id: 'm1',
      series: 1,
      dart: 0,
      taken_at: at,
      received_at: at,
      image_width: 400,
      image_height: 300,
      p1_x: 180,
      p1_y: 20,
      p2_x: 370,
      p2_y: 140,
      p3_x: 210,
      p3_y: 280,
      p4_x: 30,
      p4_y: 160,
      bytes: 900,
      file: '0123456789abcdef/0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69.jpg',
      deleted_at: null,
    };
    await db.insertInto('camera_photos').values(photo).execute();

    await migrateToLatest(db);
    const tables = await db.introspection.getTables();
    const columns = (name: string) =>
      tables.find((table) => table.name === name)?.columns.map((column) => [column.name, column.dataType.toLowerCase(), column.isNullable]);
    expect(columns('camera_photo_exports')).toEqual([
      ['id', 'text', false],
      ['camera_id', 'text', false],
      ['created_at', 'text', false],
    ]);
    expect(columns('camera_photo_export_items')).toEqual([
      ['export_id', 'text', false],
      ['photo_id', 'text', false],
    ]);
    expect(await db.selectFrom('camera_photos').selectAll().execute()).toEqual([photo]);
    expect(await db.selectFrom('camera_photo_exports').selectAll().execute()).toEqual([]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const summary = await app.inject({ method: 'GET', url: '/cameras/0123456789abcdef/photos' });
      expect(summary.statusCode).toBe(200);
      expect(summary.json()).toEqual({ photos: 1, labelled: 0, bytes: 900 });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the review columns under 0013_throw_review and still counts a low-confidence throw written under 0012_camera_photo_exports', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0012_camera_photo_exports');
    const at = '2026-12-01T18:00:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: at },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: at },
      ])
      .execute();
    await db
      .insertInto('matches')
      .values({
        id: 'm1',
        type: 'match',
        practice_mode: null,
        starting_score: 301,
        legs_to_win: 1,
        first_player_index: 0,
        counts_to_stats: 1,
        checkout_range: null,
        checkout_seed: null,
        checkout_rule: null,
        created_at: at,
      })
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
      ])
      .execute();
    const dart = { match_id: 'm1', source: 'camera-1', detected_at: at, received_at: at };
    await db
      .insertInto('throws')
      .values([
        { ...dart, id: 't1', event_id: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d', sequence: 0, segment: 20, multiplier: 3, confidence: 0.4 },
        { ...dart, id: 't2', event_id: '5c9f8b72-3d1a-4a6f-8e2b-7d4c3b2a1f0e', sequence: 1, segment: 19, multiplier: 1, confidence: 1 },
      ])
      .execute();
    await db
      .insertInto('match_events')
      .values([
        { match_id: 'm1', seq: 1, type: 'throw', throw_id: 't1', created_at: at },
        { match_id: 'm1', seq: 2, type: 'throw', throw_id: 't2', created_at: at },
        { match_id: 'm1', seq: 3, type: 'match_abandoned', player_id: 'p2', reason: 'koniec', created_at: at },
      ])
      .execute();

    await migrateToLatest(db);
    const tables = await db.introspection.getTables();
    const columns = (name: string, names: readonly string[]) =>
      tables
        .find((table) => table.name === name)
        ?.columns.filter((column) => names.includes(column.name))
        .map((column) => [column.name, column.dataType.toLowerCase(), column.isNullable]);
    expect(columns('throws', ['review'])).toEqual([['review', 'text', true]]);
    expect(columns('match_events', ['segment', 'multiplier', 'actor'])).toEqual([
      ['segment', 'integer', true],
      ['multiplier', 'integer', true],
      ['actor', 'text', true],
    ]);
    expect(await db.selectFrom('throws').select(['id', 'confidence', 'review']).orderBy('id').execute()).toEqual([
      { id: 't1', confidence: 0.4, review: null },
      { id: 't2', confidence: 1, review: null },
    ]);
    expect(await db.selectFrom('match_events').select(['seq', 'segment', 'multiplier', 'actor']).orderBy('seq').execute()).toEqual([
      { seq: 1, segment: null, multiplier: null, actor: null },
      { seq: 2, segment: null, multiplier: null, actor: null },
      { seq: 3, segment: null, multiplier: null, actor: null },
    ]);

    // Status pending wynika tylko z wpisów w logu, więc stara rzutka z niską pewnością dalej się liczy.
    const app = await buildApp({ db, auth: null });
    try {
      const response = await app.inject({ method: 'GET', url: '/matches/m1' });
      expect(response.statusCode).toBe(200);
      const state = response.json<MatchSnapshot>();
      expect(state).toMatchObject({
        eventSeq: 3,
        status: 'abandoned',
        currentDarts: [S20x3, { segment: 19, multiplier: 1 }],
        awaitingReview: false,
      });
      expect(state.players.map((player) => player.remaining)).toEqual([222, 301]);
      expect(state.lastTurnThrows.map(({ id, status, scoring, review }) => ({ id, status, scoring, review }))).toEqual([
        { id: 't1', status: 'confirmed', scoring: 'counted', review: null },
        { id: 't2', status: 'confirmed', scoring: 'counted', review: null },
      ]);
      const queue = await app.inject({ method: 'GET', url: '/matches/m1/review-queue' });
      expect(queue.json()).toEqual({ matchId: 'm1', eventSeq: 3, throws: [] });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('turns live hits on for a camera paired under 0013_throw_review and leaves older throws without a photo', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0013_throw_review');
    const at = '2026-12-02T18:00:00.000Z';
    await db
      .insertInto('cameras')
      .values({
        id: '0123456789abcdef',
        name: 'iPhone',
        token_hash: 'h'.repeat(64),
        paired_at: at,
        last_seen_at: at,
        disconnected_at: null,
      })
      .execute();
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: at },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: at },
      ])
      .execute();
    await db
      .insertInto('matches')
      .values({
        id: 'm1',
        type: 'match',
        practice_mode: null,
        starting_score: 301,
        legs_to_win: 1,
        first_player_index: 0,
        counts_to_stats: 1,
        checkout_range: null,
        checkout_seed: null,
        checkout_rule: null,
        created_at: at,
      })
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
      ])
      .execute();
    await db
      .insertInto('throws')
      .values({
        id: 't1',
        match_id: 'm1',
        event_id: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
        source: 'keypad',
        sequence: 0,
        segment: 20,
        multiplier: 3,
        confidence: 1,
        detected_at: at,
        received_at: at,
        review: null,
      })
      .execute();
    await db.insertInto('match_events').values({ match_id: 'm1', seq: 1, type: 'throw', throw_id: 't1', created_at: at }).execute();

    await migrateToLatest(db);
    const tables = await db.introspection.getTables();
    const column = (table: string, name: string) =>
      tables
        .find((candidate) => candidate.name === table)
        ?.columns.filter((candidate) => candidate.name === name)
        .map((candidate) => [candidate.name, candidate.dataType.toLowerCase(), candidate.isNullable, candidate.hasDefaultValue]);
    expect(column('cameras', 'live_hits')).toEqual([['live_hits', 'integer', false, true]]);
    expect(column('throws', 'photo_id')).toEqual([['photo_id', 'text', true, false]]);
    expect(await db.selectFrom('cameras').select(['id', 'live_hits']).execute()).toEqual([{ id: '0123456789abcdef', live_hits: 1 }]);
    expect(await db.selectFrom('throws').select(['id', 'photo_id']).execute()).toEqual([{ id: 't1', photo_id: null }]);

    const app = await buildApp({ db, auth: null });
    try {
      const cameras = await app.inject({ method: 'GET', url: '/cameras' });
      expect(cameras.json()).toEqual([{ id: '0123456789abcdef', name: 'iPhone', pairedAt: at, lastSeenAt: at, liveHits: true }]);
      const state = (await app.inject({ method: 'GET', url: '/matches/m1' })).json<MatchSnapshot>();
      expect(state.lastTurnThrows).toHaveLength(1);
      expect(state.lastTurnThrows[0]).not.toHaveProperty('photoId');
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds sniper_targets under 0015_sniper, keeps the games written under 0014_live_hits and plays a new Snajper game', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0014_live_hits');
    const at = '2026-12-10T18:00:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: at },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: at },
      ])
      .execute();
    const game = { starting_score: null, legs_to_win: null, first_player_index: null, created_at: at };
    await db
      .insertInto('matches')
      .values([
        {
          ...game,
          id: 'c1',
          type: 'practice',
          practice_mode: 'checkouts',
          counts_to_stats: 0,
          checkout_range: '2-50',
          checkout_seed: 7,
          checkout_rule: 'repeat_on_miss',
        },
        {
          ...game,
          id: 'm1',
          type: 'match',
          practice_mode: null,
          starting_score: 301,
          legs_to_win: 1,
          first_player_index: 0,
          counts_to_stats: 1,
          checkout_range: null,
          checkout_seed: null,
          checkout_rule: null,
        },
      ])
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'c1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
      ])
      .execute();
    await db
      .insertInto('throws')
      .values({
        id: 't1',
        match_id: 'm1',
        event_id: '6d0a9c83-4e2b-4b7a-9f3c-8e5d4c3b2a1f',
        source: 'keypad',
        sequence: 0,
        segment: 20,
        multiplier: 3,
        confidence: 1,
        detected_at: at,
        received_at: at,
        review: null,
        photo_id: null,
      })
      .execute();
    await db
      .insertInto('match_events')
      .values([
        { match_id: 'c1', seq: 1, type: 'checkout_attempt', success: 1, created_at: at },
        { match_id: 'm1', seq: 1, type: 'throw', throw_id: 't1', created_at: at },
      ])
      .execute();

    await migrateToLatest(db);
    const tables = await db.introspection.getTables();
    const column = tables
      .find((table) => table.name === 'matches')
      ?.columns.filter((candidate) => candidate.name === 'sniper_targets')
      .map((candidate) => [candidate.name, candidate.dataType.toLowerCase(), candidate.isNullable, candidate.hasDefaultValue]);
    expect(column).toEqual([['sniper_targets', 'text', true, false]]);
    expect(await db.selectFrom('matches').select(['id', 'sniper_targets']).orderBy('id').execute()).toEqual([
      { id: 'c1', sniper_targets: null },
      { id: 'm1', sniper_targets: null },
    ]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const checkouts = await app.inject({ method: 'GET', url: '/matches/c1' });
      expect(checkouts.statusCode).toBe(200);
      expect(checkouts.json<MatchSnapshot>()).toMatchObject({ sniper: null, checkouts: { attempts: 1, successes: 1 } });
      const match = await app.inject({ method: 'GET', url: '/matches/m1' });
      expect(match.statusCode).toBe(200);
      expect(match.json<MatchSnapshot>()).toMatchObject({ sniper: null, currentDarts: [S20x3] });

      const created = await app.inject({
        method: 'POST',
        url: '/matches',
        payload: {
          type: 'practice',
          practiceMode: 'sniper',
          playerIds: ['p1', 'p2'],
          sniperTargets: [
            { segment: 20, multiplier: 2 },
            { segment: 25, multiplier: 2 },
          ],
        },
      });
      expect(created.statusCode).toBe(201);
      const { id } = created.json<MatchSnapshot>();
      let state = created.json<MatchSnapshot>();
      for (const url of ['darts', 'darts', 'darts', 'skip']) {
        const response = await app.inject({ method: 'POST', url: `/matches/${id}/sniper/${url}`, payload: { hit: true } });
        expect(response.statusCode).toBe(201);
        state = response.json<MatchSnapshot>();
      }
      expect(state).toMatchObject({
        status: 'finished',
        winnerId: 'p1',
        placements: [
          { playerId: 'p1', place: 1 },
          { playerId: 'p2', place: 2 },
        ],
      });
      expect(await db.selectFrom('matches').select('sniper_targets').where('id', '=', id).executeTakeFirstOrThrow()).toEqual({
        sniper_targets: 'D20,Bull',
      });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds sniper_order under 0016_sniper_order and reorders a Snajper game written under 0015_sniper', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0015_sniper');
    const at = '2026-12-12T18:00:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: at },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: at },
        { id: 'p3', name: 'Celina', avatar: null, color: 3, guest: 0, created_at: at },
      ])
      .execute();
    await db
      .insertInto('matches')
      .values({
        id: 's1',
        type: 'practice',
        practice_mode: 'sniper',
        starting_score: null,
        legs_to_win: null,
        first_player_index: null,
        counts_to_stats: 0,
        checkout_range: null,
        checkout_seed: null,
        checkout_rule: null,
        sniper_targets: 'D20,D6,Bull',
        created_at: at,
      })
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 's1', player_id: 'p1', position: 0 },
        { match_id: 's1', player_id: 'p2', position: 1 },
        { match_id: 's1', player_id: 'p3', position: 2 },
      ])
      .execute();
    // Anna pomija pole od razu, a pudło Bartka jest cofnięte, więc Bartek i Celina jeszcze nie rzucali.
    await db
      .insertInto('match_events')
      .values([
        { match_id: 's1', seq: 1, type: 'sniper_skipped', created_at: at },
        { match_id: 's1', seq: 2, type: 'sniper_dart', success: 0, created_at: at },
        { match_id: 's1', seq: 3, type: 'sniper_step_undone', created_at: at },
      ])
      .execute();

    await migrateToLatest(db);
    const tables = await db.introspection.getTables();
    const column = tables
      .find((table) => table.name === 'match_events')
      ?.columns.filter((candidate) => candidate.name === 'sniper_order')
      .map((candidate) => [candidate.name, candidate.dataType.toLowerCase(), candidate.isNullable, candidate.hasDefaultValue]);
    expect(column).toEqual([['sniper_order', 'text', true, false]]);
    expect(await db.selectFrom('match_events').select(['seq', 'sniper_order']).orderBy('seq').execute()).toEqual([
      { seq: 1, sniper_order: null },
      { seq: 2, sniper_order: null },
      { seq: 3, sniper_order: null },
    ]);

    const app = await buildApp({ db, auth: null });
    try {
      const old = await app.inject({ method: 'GET', url: '/matches/s1' });
      expect(old.statusCode).toBe(200);
      expect(old.json<MatchSnapshot>()).toMatchObject({
        eventSeq: 3,
        currentPlayerId: 'p2',
        sniper: { targetIndex: 0, currentDarts: 0, movablePlayers: [false, true, true], movableTargets: [false, true, true] },
      });

      const players = await app.inject({ method: 'POST', url: '/matches/s1/sniper/order', payload: { playerIds: ['p1', 'p3', 'p2'] } });
      expect(players.statusCode).toBe(201);
      expect(players.json<MatchSnapshot>()).toMatchObject({ eventSeq: 4, currentPlayerId: 'p3' });
      const targets = await app.inject({
        method: 'POST',
        url: '/matches/s1/sniper/order',
        payload: {
          targets: [
            { segment: 20, multiplier: 2 },
            { segment: 25, multiplier: 2 },
            { segment: 6, multiplier: 2 },
          ],
        },
      });
      expect(targets.statusCode).toBe(201);
      const state = targets.json<MatchSnapshot>();
      expect(state.players.map((player) => player.id)).toEqual(['p1', 'p3', 'p2']);
      expect(state.sniper?.targets.map(({ segment }) => segment)).toEqual([20, 25, 6]);
      expect(await db.selectFrom('matches').select('sniper_targets').where('id', '=', 's1').executeTakeFirstOrThrow()).toEqual({
        sniper_targets: 'D20,D6,Bull',
      });
    } finally {
      await app.close();
      await db.destroy();
    }
  });

  it('adds the Finisher columns under 0017_finisher, keeps the games written under 0016_sniper_order and plays a new Finisher game', async () => {
    const db = openDatabase(':memory:');
    await migrateTo(db, '0016_sniper_order');
    const at = '2026-12-16T18:00:00.000Z';
    await db
      .insertInto('players')
      .values([
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: 0, created_at: at },
        { id: 'p2', name: 'Bartek', avatar: null, color: 2, guest: 0, created_at: at },
      ])
      .execute();
    const game = {
      practice_mode: null,
      starting_score: null,
      legs_to_win: null,
      first_player_index: null,
      counts_to_stats: 0,
      checkout_range: null,
      checkout_seed: null,
      checkout_rule: null,
      sniper_targets: null,
      created_at: at,
    };
    await db
      .insertInto('matches')
      .values([
        {
          ...game,
          id: 'c1',
          type: 'practice',
          practice_mode: 'checkouts',
          checkout_range: '2-50',
          checkout_seed: 7,
          checkout_rule: 'repeat_on_miss',
        },
        { ...game, id: 'm1', type: 'match', starting_score: 301, legs_to_win: 1, first_player_index: 0, counts_to_stats: 1 },
        { ...game, id: 's1', type: 'practice', practice_mode: 'sniper', sniper_targets: 'D20,D6,Bull' },
      ])
      .execute();
    await db
      .insertInto('match_players')
      .values([
        { match_id: 'c1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p1', position: 0 },
        { match_id: 'm1', player_id: 'p2', position: 1 },
        { match_id: 's1', player_id: 'p1', position: 0 },
        { match_id: 's1', player_id: 'p2', position: 1 },
      ])
      .execute();
    await db
      .insertInto('throws')
      .values({
        id: 't1',
        match_id: 'm1',
        event_id: '7e1b0d94-5f3c-4c8b-8a4d-9f6e5d4c3b2a',
        source: 'keypad',
        sequence: 0,
        segment: 20,
        multiplier: 3,
        confidence: 1,
        detected_at: at,
        received_at: at,
        review: null,
        photo_id: null,
      })
      .execute();
    await db
      .insertInto('match_events')
      .values([
        { match_id: 'c1', seq: 1, type: 'checkout_attempt', success: 1, created_at: at },
        { match_id: 'm1', seq: 1, type: 'throw', throw_id: 't1', created_at: at },
        { match_id: 's1', seq: 1, type: 'sniper_players_reordered', sniper_order: 'p2,p1', created_at: at },
        { match_id: 's1', seq: 2, type: 'sniper_dart', success: 0, created_at: at },
      ])
      .execute();
    const columns = async (): Promise<[string, string, boolean, boolean][]> =>
      (await db.introspection.getTables()).flatMap((table) =>
        table.columns.map(({ name, dataType, isNullable, hasDefaultValue }): [string, string, boolean, boolean] => [
          `${table.name}.${name}`,
          dataType.toLowerCase(),
          isNullable,
          hasDefaultValue,
        ]),
      );
    const before = new Set((await columns()).map(([name]) => name));

    await migrateTo(db, '0017_finisher');
    expect((await columns()).filter(([name]) => !before.has(name)).sort()).toEqual([
      ['match_events.finisher_order', 'text', true, false],
      ['matches.finisher_targets', 'text', true, false],
    ]);

    await migrateToLatest(db);
    expect(await db.selectFrom('matches').select(['id', 'sniper_targets', 'finisher_targets']).orderBy('id').execute()).toEqual([
      { id: 'c1', sniper_targets: null, finisher_targets: null },
      { id: 'm1', sniper_targets: null, finisher_targets: null },
      { id: 's1', sniper_targets: 'D20,D6,Bull', finisher_targets: null },
    ]);
    const rows = await db
      .selectFrom('match_events')
      .select(['match_id', 'seq', 'finisher_order'])
      .orderBy('match_id')
      .orderBy('seq')
      .execute();
    expect(rows).toEqual([
      { match_id: 'c1', seq: 1, finisher_order: null },
      { match_id: 'm1', seq: 1, finisher_order: null },
      { match_id: 's1', seq: 1, finisher_order: null },
      { match_id: 's1', seq: 2, finisher_order: null },
    ]);

    const app = await buildApp({ db, auth: null, random: () => 0 });
    try {
      const get = async (id: string) => {
        const response = await app.inject({ method: 'GET', url: `/matches/${id}` });
        expect(response.statusCode).toBe(200);
        return response.json<MatchSnapshot>();
      };
      expect(await get('c1')).toMatchObject({ finisher: null, checkouts: { attempts: 1, successes: 1 } });
      expect(await get('m1')).toMatchObject({ finisher: null, currentDarts: [S20x3] });
      expect(await get('s1')).toMatchObject({ finisher: null, currentPlayerId: 'p2', sniper: { targetIndex: 0, currentDarts: 1 } });

      const created = await app.inject({
        method: 'POST',
        url: '/matches',
        payload: { type: 'practice', practiceMode: 'finisher', playerIds: ['p1', 'p2'], finisherTargets: [121, 40] },
      });
      expect(created.statusCode).toBe(201);
      const { id } = created.json<MatchSnapshot>();
      const commands = [
        ['order', { targets: [40, 121] }],
        ['attempts', { success: true }],
        ['attempts', { success: true }],
        ['attempts', { success: true }],
        ['skip', {}],
      ] as const;
      for (const [url, payload] of commands) {
        const response = await app.inject({ method: 'POST', url: `/matches/${id}/finisher/${url}`, payload });
        expect(response.statusCode).toBe(201);
      }
      expect(await get(id)).toMatchObject({
        status: 'finished',
        winnerId: 'p1',
        placements: [
          { playerId: 'p1', place: 1 },
          { playerId: 'p2', place: 2 },
        ],
        finisher: { targets: [40, 121] },
      });
      expect(await db.selectFrom('matches').select('finisher_targets').where('id', '=', id).executeTakeFirstOrThrow()).toEqual({
        finisher_targets: '121,40',
      });
    } finally {
      await app.close();
      await db.destroy();
    }
  });
});

const S20x3 = { segment: 20, multiplier: 3 };
