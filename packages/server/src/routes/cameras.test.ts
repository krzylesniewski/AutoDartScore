import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApiError, Camera, CameraPairingCode, PairCameraResponse, ThrowResult, type MatchSnapshot, type Player } from '@autoscore/schema';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_LAST_SEEN_INTERVAL_MS } from '../auth/access.js';
import { hashCameraToken } from '../auth/camera-token.js';
import { TOKEN_TTL_MS, createToken } from '../auth/credentials.js';
import { MAX_FAILURES_PER_CLIENT } from '../auth/login-limiter.js';
import { PAIRING_CODE_TTL_MS } from '../auth/pairing-codes.js';
import { hitEvent, setup, type TestApp } from '../test-helpers.js';
import { MATCH_NOT_FOUND_CLOSE_CODE, UNAUTHORIZED_CLOSE_CODE } from './live.js';

const auth = { password: 'tajne', tokenSecret: 's'.repeat(32) };
const startMs = Date.parse('2026-11-30T18:00:00.000Z');
const clock = { now: startMs };
const appToken = createToken(auth, startMs + TOKEN_TTL_MS);
const asApp = { authorization: `Bearer ${appToken}` };

type App = TestApp['app'];

// Typy ws nie są zależnością pakietu, więc opisujemy tylko to, czego używa test.
interface TestSocket {
  on(event: 'message', listener: (data: Buffer) => void): void;
  on(event: 'close', listener: (code: number) => void): void;
  send(data: string): void;
  terminate(): void;
}

let t: TestApp | null = null;
const sockets: TestSocket[] = [];
afterEach(async () => {
  for (const socket of sockets.splice(0)) {
    socket.terminate();
  }
  await t?.close();
  t = null;
  vi.useRealTimers();
});

async function start(options: Parameters<typeof setup>[0] = {}): Promise<App> {
  clock.now = startMs;
  t = await setup({ auth, now: () => clock.now, ...options });
  return t.app;
}

function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

function errorCode(response: { json(): unknown }): string {
  return ApiError.parse(response.json()).error;
}

async function issueCode(app: App, headers: Record<string, string> = asApp): Promise<string> {
  const response = await app.inject({ method: 'POST', url: '/cameras/pairing', headers });
  expect(response.statusCode).toBe(201);
  return CameraPairingCode.parse(response.json()).code;
}

function pair(app: App, payload: object, remoteAddress = '127.0.0.1') {
  return app.inject({ method: 'POST', url: '/cameras/pair', payload, remoteAddress });
}

async function pairCamera(app: App, headers: Record<string, string> = asApp, name?: string): Promise<PairCameraResponse> {
  const code = await issueCode(app, headers);
  const response = await pair(app, name === undefined ? { code } : { code, name });
  expect(response.statusCode).toBe(201);
  return PairCameraResponse.parse(response.json());
}

function me(app: App, token: string) {
  return app.inject({ method: 'GET', url: '/cameras/me', headers: bearer(token) });
}

async function listCameras(app: App, headers: Record<string, string> = asApp): Promise<Camera[]> {
  const response = await app.inject({ method: 'GET', url: '/cameras', headers });
  expect(response.statusCode).toBe(200);
  return Camera.array().parse(response.json());
}

function disconnect(app: App, cameraId: string, headers: Record<string, string> = asApp) {
  return app.inject({ method: 'DELETE', url: `/cameras/${cameraId}`, headers });
}

describe('pairing code', () => {
  it('returns 201 with a code valid for 5 minutes', async () => {
    const app = await start();
    const response = await app.inject({ method: 'POST', url: '/cameras/pairing', headers: asApp });
    expect(response.statusCode).toBe(201);
    expect(CameraPairingCode.parse(response.json()).expiresAt).toBe(new Date(startMs + PAIRING_CODE_TTL_MS).toISOString());
  });

  it('pairs a camera once and rejects the same code again', async () => {
    const app = await start();
    const code = await issueCode(app);
    const first = await pair(app, { code, name: '  iPhone  ' });
    expect(first.statusCode).toBe(201);
    const { token, camera } = PairCameraResponse.parse(first.json());
    expect(token.startsWith('cam.')).toBe(true);
    expect(camera).toEqual({
      id: camera.id,
      name: 'iPhone',
      pairedAt: new Date(startMs).toISOString(),
      lastSeenAt: new Date(startMs).toISOString(),
      liveHits: true,
    });

    const second = await pair(app, { code });
    expect(second.statusCode).toBe(401);
    expect(errorCode(second)).toBe('invalid_pairing_code');
  });

  it('stores a camera without a name as null', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    expect(camera.name).toBeNull();
  });

  it('accepts the code 1 ms before expiry and rejects it at 5 minutes', async () => {
    const app = await start();
    const early = await issueCode(app);
    clock.now = startMs + PAIRING_CODE_TTL_MS - 1;
    expect((await pair(app, { code: early })).statusCode).toBe(201);

    clock.now = startMs;
    const late = await issueCode(app);
    clock.now = startMs + PAIRING_CODE_TTL_MS;
    const response = await pair(app, { code: late });
    expect(response.statusCode).toBe(401);
    expect(errorCode(response)).toBe('invalid_pairing_code');
  });

  it('invalidates an older code when a newer one is issued', async () => {
    const app = await start();
    const older = await issueCode(app);
    const newer = await issueCode(app);
    const response = await pair(app, { code: older });
    expect(response.statusCode).toBe(401);
    expect(errorCode(response)).toBe('invalid_pairing_code');
    expect((await pair(app, { code: newer })).statusCode).toBe(201);
  });

  it('rejects an unknown code with 401 invalid_pairing_code', async () => {
    const app = await start();
    const response = await pair(app, { code: 'nieznany' });
    expect(response.statusCode).toBe(401);
    expect(errorCode(response)).toBe('invalid_pairing_code');
  });

  it.each([
    ['an empty code', { code: '' }],
    ['a name over 40 chars', { code: 'abc', name: 'a'.repeat(41) }],
    ['a missing code', {}],
  ])('rejects %s with 400 invalid_request', async (_name, payload) => {
    const app = await start();
    const response = await pair(app, payload);
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('invalid_request');
  });
});

describe('camera token scope', () => {
  it('gets 200 on GET /cameras/me and GET /health', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app, asApp, 'iPhone');
    const response = await me(app, token);
    expect(response.statusCode).toBe(200);
    expect(Camera.parse(response.json())).toEqual(camera);
    expect((await app.inject({ method: 'GET', url: '/health', headers: bearer(token) })).statusCode).toBe(200);
  });

  it.each([
    ['GET /players', 'GET', '/players', undefined],
    ['POST /matches', 'POST', '/matches', { type: 'match', playerIds: ['a', 'b'] }],
    ['GET /cameras', 'GET', '/cameras', undefined],
    ['POST /cameras/pairing', 'POST', '/cameras/pairing', undefined],
    ['DELETE /cameras/:cameraId', 'DELETE', '/cameras/0123456789abcdef', undefined],
    ['PATCH /cameras/:cameraId', 'PATCH', '/cameras/0123456789abcdef', { liveHits: false }],
    ['an unknown route', 'GET', '/nie-ma-takiej-trasy', undefined],
  ] as const)('gets 403 camera_forbidden on %s', async (_name, method, url, payload) => {
    const app = await start();
    const { token } = await pairCamera(app);
    const response = await app.inject({ method, url, headers: bearer(token), ...(payload === undefined ? {} : { payload }) });
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('camera_forbidden');
  });

  it('gets 403 on PATCH of its own camera and keeps the switch', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const response = await app.inject({
      method: 'PATCH',
      url: `/cameras/${camera.id}`,
      headers: bearer(token),
      payload: { liveHits: false },
    });
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('camera_forbidden');
    expect(await listCameras(app)).toEqual([camera]);
  });

  it('gets 403 on DELETE of its own camera', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const response = await disconnect(app, camera.id, bearer(token));
    expect(response.statusCode).toBe(403);
    expect(errorCode(response)).toBe('camera_forbidden');
    expect(await listCameras(app)).toEqual([camera]);
  });

  it('gets 401 on GET /cameras/me with an app token or without a token', async () => {
    const app = await start();
    const withAppToken = await app.inject({ method: 'GET', url: '/cameras/me', headers: asApp });
    expect(withAppToken.statusCode).toBe(401);
    expect(errorCode(withAppToken)).toBe('unauthorized');
    const withoutToken = await app.inject({ method: 'GET', url: '/cameras/me' });
    expect(withoutToken.statusCode).toBe(401);
    expect(errorCode(withoutToken)).toBe('unauthorized');
  });

  it('gets 401 with a camera token that was never issued', async () => {
    const app = await start();
    const response = await me(app, 'cam.nieznany');
    expect(response.statusCode).toBe(401);
    expect(errorCode(response)).toBe('unauthorized');
  });
});

describe('camera token on the WebSocket', () => {
  interface LiveClient {
    readonly messages: { type: string }[];
    closeCode: number | null;
  }

  // Goście, bo imiona gości się nie sprawdzają, a test zakłada kilka gier.
  async function createMatch(app: App): Promise<string> {
    const playerIds: string[] = [];
    for (const name of ['Anna', 'Bartek']) {
      const response = await app.inject({ method: 'POST', url: '/players', headers: asApp, payload: { name, guest: true } });
      expect(response.statusCode).toBe(201);
      playerIds.push(response.json<Player>().id);
    }
    const created = await app.inject({
      method: 'POST',
      url: '/matches',
      headers: asApp,
      payload: { type: 'match', playerIds, startingScore: 301 },
    });
    expect(created.statusCode).toBe(201);
    return created.json<MatchSnapshot>().id;
  }

  async function connect(app: App, url: string, token: string): Promise<LiveClient> {
    const client: LiveClient = { messages: [], closeCode: null };
    const socket: TestSocket = await app.injectWS(
      url,
      {},
      {
        onInit(ws: TestSocket) {
          ws.on('message', (data) => client.messages.push(JSON.parse(data.toString()) as { type: string }));
          ws.on('close', (code) => (client.closeCode = code));
        },
      },
    );
    sockets.push(socket);
    socket.send(JSON.stringify({ type: 'auth', token }));
    return client;
  }

  async function expectRejected(app: App, url: string, token: string): Promise<void> {
    const client = await connect(app, url, token);
    await vi.waitFor(() => expect(client.closeCode).toBe(UNAUTHORIZED_CLOSE_CODE));
    expect(client.messages).toEqual([]);
  }

  it('subscribes to its active match and receives the verify of another device', async () => {
    const app = await start();
    const { token } = await pairCamera(app);
    const matchId = await createMatch(app);
    const posted = await app.inject({
      method: 'POST',
      url: `/matches/${matchId}/throws`,
      headers: asApp,
      payload: hitEvent(matchId, [5, 1], { source: 'camera-1', confidence: 0.5 }),
    });
    expect(posted.statusCode).toBe(201);
    const throwId = ThrowResult.parse(posted.json()).throw.id;

    const client = await connect(app, `/matches/${matchId}/live`, token);
    await vi.waitFor(() => expect(client.messages).toHaveLength(1));
    expect(client.messages[0]?.type).toBe('state_updated');

    const verified = await app.inject({
      method: 'POST',
      url: `/matches/${matchId}/throws/${throwId}/verify`,
      headers: asApp,
      payload: { segment: 12, multiplier: 1 },
    });
    expect(verified.statusCode).toBe(200);
    await vi.waitFor(() =>
      expect(client.messages.map((message) => message.type)).toEqual(['state_updated', 'throw_verified', 'state_updated']),
    );
    expect(client.closeCode).toBeNull();
  });

  it('closes with 4401 for another match and the tournament route', async () => {
    const app = await start();
    const { token } = await pairCamera(app);
    // Baza zapisuje czas z zegara ściennego, a dwie gry z tej samej milisekundy dałyby losową aktywną grę.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T18:00:00.000Z'));
    const older = await createMatch(app);
    vi.setSystemTime(new Date('2026-12-01T18:01:00.000Z'));
    const active = await createMatch(app);
    vi.useRealTimers();
    await expectRejected(app, `/matches/${older}/live`, token);
    // Id aktywnej gry na trasie turnieju, żeby odrzucenie wynikało z trasy, a nie z id.
    await expectRejected(app, `/tournaments/${active}/live`, token);
  });

  it('closes with 4401 for a disconnected camera and a token that was never issued', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    const matchId = await createMatch(app);
    expect((await disconnect(app, camera.id)).statusCode).toBe(204);
    await expectRejected(app, `/matches/${matchId}/live`, token);
    await expectRejected(app, `/matches/${matchId}/live`, 'cam.nieznany');
  });

  it('keeps the app token working on the match and the tournament route', async () => {
    const app = await start();
    await pairCamera(app);
    const matchId = await createMatch(app);
    const client = await connect(app, `/matches/${matchId}/live`, appToken);
    await vi.waitFor(() => expect(client.messages.map((message) => message.type)).toEqual(['state_updated']));
    const tournament = await connect(app, '/tournaments/nie-ma/live', appToken);
    await vi.waitFor(() => expect(tournament.closeCode).toBe(MATCH_NOT_FOUND_CLOSE_CODE));
  });
});

describe('camera list and disconnect', () => {
  it('lists active cameras by pairing time', async () => {
    const app = await start();
    const first = await pairCamera(app, asApp, 'iPhone');
    clock.now = startMs + 1000;
    const second = await pairCamera(app, asApp, 'Android');
    expect(await listCameras(app)).toEqual([first.camera, second.camera]);
  });

  it('disconnects a camera with 204, hides it and revokes its token', async () => {
    const app = await start();
    const kept = await pairCamera(app, asApp, 'iPhone');
    const removed = await pairCamera(app, asApp, 'Android');

    const response = await disconnect(app, removed.camera.id);
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(await listCameras(app)).toEqual([kept.camera]);

    const revoked = await me(app, removed.token);
    expect(revoked.statusCode).toBe(401);
    expect(errorCode(revoked)).toBe('unauthorized');
    expect((await app.inject({ method: 'GET', url: '/players', headers: bearer(removed.token) })).statusCode).toBe(401);
    expect((await me(app, kept.token)).statusCode).toBe(200);

    const again = await disconnect(app, removed.camera.id);
    expect(again.statusCode).toBe(404);
    expect(errorCode(again)).toBe('not_found');
  });

  it.each([
    ['an unknown id', 'fedcba9876543210'],
    ['a malformed id', 'kamera-1'],
  ])('gives 404 not_found for %s', async (_name, cameraId) => {
    const app = await start();
    const response = await disconnect(app, cameraId);
    expect(response.statusCode).toBe(404);
    expect(errorCode(response)).toBe('not_found');
  });
});

describe('PATCH /cameras/:cameraId', () => {
  function update(app: App, cameraId: string, payload: unknown) {
    return app.inject({ method: 'PATCH', url: `/cameras/${cameraId}`, headers: asApp, payload: payload as object });
  }

  it('turns live hits off and on and returns the camera', async () => {
    const app = await start();
    const { camera } = await pairCamera(app, asApp, 'iPhone');
    const off = await update(app, camera.id, { liveHits: false });
    expect(off.statusCode).toBe(200);
    expect(Camera.parse(off.json())).toEqual({ ...camera, liveHits: false });
    expect(await listCameras(app)).toEqual([{ ...camera, liveHits: false }]);
    const on = await update(app, camera.id, { liveHits: true });
    expect(on.json()).toEqual(camera);
    expect(await listCameras(app)).toEqual([camera]);
  });

  it.each([
    ['a missing liveHits', {}],
    ['a string liveHits', { liveHits: 'false' }],
    ['a null liveHits', { liveHits: null }],
  ])('rejects %s with 400 invalid_request and keeps the switch', async (_name, payload) => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const response = await update(app, camera.id, payload);
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('invalid_request');
    expect(await listCameras(app)).toEqual([camera]);
  });

  it('gives 404 not_found for an unknown and a disconnected camera', async () => {
    const app = await start();
    const { camera } = await pairCamera(app);
    const unknown = await update(app, 'fedcba9876543210', { liveHits: false });
    expect(unknown.statusCode).toBe(404);
    expect(errorCode(unknown)).toBe('not_found');
    expect((await disconnect(app, camera.id)).statusCode).toBe(204);
    const disconnected = await update(app, camera.id, { liveHits: false });
    expect(disconnected.statusCode).toBe(404);
    expect(errorCode(disconnected)).toBe('not_found');
  });
});

describe('last contact', () => {
  it('rewrites lastSeenAt at most once a minute', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app);
    expect(CAMERA_LAST_SEEN_INTERVAL_MS).toBe(60_000);

    clock.now = startMs + 30_000;
    expect((await me(app, token)).json()).toMatchObject({ lastSeenAt: camera.pairedAt });
    expect(await listCameras(app)).toMatchObject([{ lastSeenAt: camera.pairedAt }]);

    clock.now = startMs + 61_000;
    const seenAt = new Date(clock.now).toISOString();
    expect((await me(app, token)).json()).toMatchObject({ lastSeenAt: seenAt });
    expect(await listCameras(app)).toEqual([{ ...camera, lastSeenAt: seenAt }]);
  });
});

describe('pairing limit', () => {
  it('blocks a client after too many wrong codes while another address still pairs', async () => {
    const app = await start();
    const code = await issueCode(app);
    for (let i = 0; i < MAX_FAILURES_PER_CLIENT; i++) {
      expect((await pair(app, { code: `zly-${i}` }, '10.0.0.1')).statusCode).toBe(401);
    }
    const blocked = await pair(app, { code }, '10.0.0.1');
    expect(blocked.statusCode).toBe(429);
    expect(errorCode(blocked)).toBe('too_many_attempts');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    expect((await pair(app, { code }, '10.0.0.2')).statusCode).toBe(201);
  });

  it('does not count failed logins or bad bodies against pairing', async () => {
    const app = await start();
    for (let i = 0; i < MAX_FAILURES_PER_CLIENT; i++) {
      const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { password: 'zle' }, remoteAddress: '10.0.0.3' });
      expect(login.statusCode).toBe(401);
      expect((await pair(app, { code: '' }, '10.0.0.3')).statusCode).toBe(400);
    }
    const code = await issueCode(app);
    expect((await pair(app, { code }, '10.0.0.3')).statusCode).toBe(201);
  });
});

describe('token storage', () => {
  it('keeps only the hash of the token in the cameras row', async () => {
    const app = await start();
    const { token, camera } = await pairCamera(app, asApp, 'iPhone');
    const rows = await t!.db.selectFrom('cameras').selectAll().execute();
    expect(rows).toEqual([
      {
        id: camera.id,
        name: 'iPhone',
        token_hash: hashCameraToken(token),
        paired_at: camera.pairedAt,
        last_seen_at: camera.lastSeenAt,
        disconnected_at: null,
        live_hits: 1,
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain(token.slice('cam.'.length));
  });
});

describe('with AUTOSCORE_AUTH=off', () => {
  it('pairs, rejects a missing or disconnected token and limits the camera token scope', async () => {
    const app = await start({ auth: null });
    const { token, camera } = await pairCamera(app, {});
    expect((await me(app, token)).statusCode).toBe(200);

    const withoutToken = await app.inject({ method: 'GET', url: '/cameras/me' });
    expect(withoutToken.statusCode).toBe(401);
    expect(errorCode(withoutToken)).toBe('unauthorized');

    const players = await app.inject({ method: 'GET', url: '/players', headers: bearer(token) });
    expect(players.statusCode).toBe(403);
    expect(errorCode(players)).toBe('camera_forbidden');

    expect((await disconnect(app, camera.id, {})).statusCode).toBe(204);
    const revoked = await me(app, token);
    expect(revoked.statusCode).toBe(401);
    expect(errorCode(revoked)).toBe('unauthorized');
    expect((await app.inject({ method: 'GET', url: '/players', headers: bearer(token) })).statusCode).toBe(401);
  });
});

describe('with a password', () => {
  it('pairs without an app token but needs one for the laptop routes', async () => {
    const app = await start();
    const code = await issueCode(app);
    expect((await pair(app, { code })).statusCode).toBe(201);

    for (const [method, url] of [
      ['POST', '/cameras/pairing'],
      ['GET', '/cameras'],
      ['DELETE', '/cameras/0123456789abcdef'],
      ['PATCH', '/cameras/0123456789abcdef'],
    ] as const) {
      const response = await app.inject({ method, url });
      expect(response.statusCode).toBe(401);
      expect(errorCode(response)).toBe('unauthorized');
    }
  });
});

describe('restart', () => {
  it('keeps a paired camera and its token across a restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'autoscore-'));
    try {
      const path = join(dir, 'games.sqlite');
      const app = await start({ path });
      const { token, camera } = await pairCamera(app, asApp, 'iPhone');
      await t!.close();
      t = null;

      const reopened = await start({ path });
      const response = await me(reopened, token);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(camera);
      expect(await listCameras(reopened)).toEqual([camera]);
      await t!.close();
      t = null;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
