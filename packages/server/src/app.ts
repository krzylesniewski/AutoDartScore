import websocket from '@fastify/websocket';
import type { TournamentLiveMessage } from '@autoscore/schema';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Kysely } from 'kysely';
import { registerAccessControl } from './auth/access.js';
import { hashCameraToken } from './auth/camera-token.js';
import { createLoginLimiter } from './auth/login-limiter.js';
import { createCameraPhotoService, type PhotoOptions } from './camera-photo-service.js';
import { createPairingCodes } from './auth/pairing-codes.js';
import { DEFAULT_PENDING_CONFIDENCE, type AuthConfig } from './config.js';
import type { Database } from './db/database.js';
import { HttpError, toApiError } from './errors.js';
import { createLiveHub } from './live-hub.js';
import { createMatchService } from './match-service.js';
import { createPublicRateLimiter } from './public/rate-limiter.js';
import { createPublicResponseCache } from './public/response-cache.js';
import { createPublicTournamentService } from './public-tournament-service.js';
import { createReplayCache, REPLAY_CACHE_MAX_MATCHES } from './replay-cache.js';
import { authRoutes } from './routes/auth.js';
import { cameraPhotoRoutes } from './routes/camera-photos.js';
import { cameraRoutes } from './routes/cameras.js';
import { healthRoutes } from './routes/health.js';
import { LIVE_MAX_PAYLOAD_BYTES, LIVE_MAX_PENDING_CONNECTIONS, liveRoutes } from './routes/live.js';
import { matchRoutes } from './routes/matches.js';
import { playerRoutes } from './routes/players.js';
import { publicRoutes } from './routes/public.js';
import { statsRoutes } from './routes/stats.js';
import { tournamentRoutes } from './routes/tournaments.js';
import { firstSegment, webAppRoutes } from './routes/web-app.js';
import { createSerialQueue } from './serial-queue.js';
import { createSpectatorService } from './spectator-service.js';
import { createStatsService } from './stats-service.js';
import { createCameraPhotoStore } from './store/camera-photo-store.js';
import { createCameraStore } from './store/camera-store.js';
import { createStore } from './store/store.js';
import { createTournamentService } from './tournament-service.js';

export interface AppOptions {
  readonly db: Kysely<Database>;
  readonly random?: () => number; // losowanie, kto zaczyna, ziarna celów treningu checkoutów i kolejności w turnieju. Domyślnie Math.random
  readonly logger?: boolean;
  readonly trustProxy?: boolean; // adres klienta z X-Forwarded-For, tylko za reverse proxy. Domyślnie false
  readonly auth: AuthConfig | null;
  readonly corsOrigins?: readonly string[] | null;
  readonly now?: () => number; // zegar dla tokenów, limitów żądań, blokady zakończonej gry, okresu statystyk i publicznych odpowiedzi. Domyślnie Date.now
  readonly liveAuthTimeoutMs?: number;
  readonly liveMaxPendingConnections?: number;
  readonly livePingIntervalMs?: number;
  readonly webDir?: string | null; // katalog zbudowanego frontu. null wyłącza serwowanie plików
  readonly matchLockMinutes?: number; // ile minut po wpisie kończącym grę da się cofać i oznaczać rzutki. Domyślnie 5
  readonly pendingConfidence?: number; // trafienie z niższym confidence czeka na weryfikację. Domyślnie DEFAULT_PENDING_CONFIDENCE
  readonly replayCacheSize?: number; // najwięcej gier w pamięci podręcznej odtworzeń. 0 ją wyłącza. Domyślnie REPLAY_CACHE_MAX_MATCHES
  readonly photos?: PhotoOptions | null; // katalog i limit zdjęć z telefonu. null wyłącza zapis i eksport zdjęć. Domyślnie null
}

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false, trustProxy: options.trustProxy ?? false });
  const webDir = options.webDir ?? null;
  const webRoutes = new Set<string>();
  const apiSegments = new Set<string>();
  if (webDir !== null) {
    // Hak przed pierwszą trasą, żeby plik frontu nie przesłonił żadnej trasy API, także parametrycznej.
    app.addHook('onRoute', (route) => {
      apiSegments.add(firstSegment(route.url));
    });
  }
  await app.register(websocket, { options: { maxPayload: LIVE_MAX_PAYLOAD_BYTES } });
  const auth = options.auth;
  const now = options.now ?? Date.now;
  const cameras = createCameraStore(options.db);
  await registerAccessControl(app, { auth, cameras, corsOrigins: options.corsOrigins ?? null, now, webRoutes });

  app.setErrorHandler((error, request, reply) => {
    const { statusCode, body } = toApiError(error);
    if (statusCode >= 500) {
      request.log.error(error);
    }
    return reply.code(statusCode).send(body);
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({ error: 'not_found', message: `Route ${request.method} ${request.url} not found` }),
  );

  const store = createStore(options.db);
  const cache = createReplayCache({ store, log: app.log, maxEntries: options.replayCacheSize ?? REPLAY_CACHE_MAX_MATCHES });
  const random = options.random ?? Math.random;
  const matchLockMs = (options.matchLockMinutes ?? 5) * 60_000;
  // Jedna kolejka dla gier i turniejów, bez wielowejściowości. Zadanie trzymające klucze gier może czekać na klucz
  // turnieju, nigdy odwrotnie. Kilka kluczy gier bierzemy w kolejności posortowanych id. Inaczej dwa zadania
  // mogłyby czekać na siebie nawzajem.
  const queue = createSerialQueue();
  const publicCache = createPublicResponseCache(now);
  const tournaments = createTournamentService({
    store,
    cache,
    hub: createLiveHub<TournamentLiveMessage>(),
    queue,
    random,
    publishMatchState: (matchId) => service.publishState(matchId),
    onPublished: (tournamentId) => publicCache.invalidate(tournamentId),
  });
  const service = createMatchService({
    store,
    hub: createLiveHub(),
    queue,
    random,
    now,
    matchLockMs,
    pendingConfidence: options.pendingConfidence ?? DEFAULT_PENDING_CONFIDENCE,
    cache,
    logger: app.log,
    onLegsChanged: (match) => tournaments.matchLegsChanged(match),
    guardTournamentUndo: (match, write) => tournaments.guardUndo(match, write),
  });
  healthRoutes(app);
  if (auth !== null) {
    authRoutes(app, { auth, limiter: createLoginLimiter(now), now });
  }
  playerRoutes(app, store);
  // Osobny limiter, żeby nieudane logowania nie blokowały parowania i odwrotnie.
  cameraRoutes(app, { store: cameras, codes: createPairingCodes(now), limiter: createLoginLimiter(now), now });
  const cameraPhotos = createCameraPhotoService({
    photos: createCameraPhotoStore(options.db),
    cameras,
    matches: service,
    store,
    cache,
    options: options.photos ?? null,
    matchLockMs,
    now,
  });
  async function cameraMatchId(cameraId: string): Promise<string | null> {
    try {
      return (await cameraPhotos.activeMatch(cameraId)).match?.id ?? null;
    } catch (error) {
      if (error instanceof HttpError && error.statusCode === 404) {
        return null;
      }
      throw error;
    }
  }
  async function cameraMatchIdForToken(token: string): Promise<string | null> {
    const camera = await cameras.findActiveByTokenHash(hashCameraToken(token));
    return camera === null ? null : cameraMatchId(camera.id);
  }
  cameraPhotoRoutes(app, cameraPhotos, { cameraMatchId });
  await matchRoutes(app, service, { cameraMatchId });
  await tournamentRoutes(app, tournaments);
  liveRoutes(
    app,
    { matches: service, tournaments },
    {
      auth,
      now,
      authTimeoutMs: options.liveAuthTimeoutMs ?? 5000,
      pingIntervalMs: options.livePingIntervalMs ?? 30_000,
      maxPendingConnections: options.liveMaxPendingConnections ?? LIVE_MAX_PENDING_CONNECTIONS,
      cameraMatchIdForToken,
    },
  );
  const stats = createStatsService({ store, cache, now });
  statsRoutes(app, stats);
  // Przed plikami frontu, żeby public było zarezerwowanym pierwszym segmentem.
  await publicRoutes(app, {
    service: createPublicTournamentService({ tournaments, matches: service, stats, cache: publicCache }),
    spectator: createSpectatorService({ matches: service, stats, now }),
    limiter: createPublicRateLimiter(now),
  });
  if (webDir !== null) {
    await webAppRoutes(app, { webDir, webRoutes, apiSegments });
  }
  return app;
}
