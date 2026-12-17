import {
  AbandonMatchRequest,
  CheckoutAttemptRequest,
  CreateMatchRequest,
  FinisherAttemptRequest,
  FinisherOrderRequest,
  HitEvent,
  MatchListQuery,
  phoneHitSource,
  RestMissRequest,
  SniperDartRequest,
  SniperOrderRequest,
  VerifyThrowRequest,
} from '@autoscore/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { cameraForbidden } from '../auth/camera-scope.js';
import { HttpError, invalidRequest } from '../errors.js';
import type { MatchService } from '../match-service.js';
import { commandSeq, lenientCommands } from './command-body.js';

interface MatchParams {
  Params: { id: string };
}

interface ThrowParams {
  Params: { id: string; throwId: string };
}

export interface MatchRouteOptions {
  // Id aktywnej gry kamery albo null, gdy kamera nie ma gry albo jest odłączona.
  cameraMatchId(cameraId: string): Promise<string | null>;
}

// Token kamery widzi tylko grę, którą telefon fotografuje.
export function ownCameraMatchCheck({
  cameraMatchId,
}: MatchRouteOptions): (request: FastifyRequest<{ Params: { id: string } }>) => Promise<void> {
  return async (request) => {
    if (request.camera !== null && (await cameraMatchId(request.camera.id)) !== request.params.id) {
      throw cameraForbidden();
    }
  };
}

// Telefon wysyła trafienia tylko z własnym źródłem i tylko przy włączonym przełączniku. Kamerę z bazy czyta hak dostępu
// przy każdym żądaniu, więc wyłączenie działa od razu. Żaden z tych błędów niczego nie zapisuje.
function checkCameraHit(request: FastifyRequest): void {
  const { camera } = request;
  if (camera === null) {
    return;
  }
  const parsed = HitEvent.safeParse(request.body);
  if (!parsed.success) {
    throw invalidRequest(parsed.error.issues);
  }
  if (parsed.data.source !== phoneHitSource(camera.id)) {
    throw new HttpError(400, 'source_mismatch', `Camera ${camera.id} sends hits only as ${phoneHitSource(camera.id)}`);
  }
  if (!camera.liveHits) {
    throw new HttpError(409, 'camera_hits_off', `Hits from camera ${camera.id} are turned off`);
  }
}

export async function matchRoutes(app: FastifyInstance, service: MatchService, options: MatchRouteOptions): Promise<void> {
  const ownCameraMatch = ownCameraMatchCheck(options);

  app.post('/matches', async (request, reply) => {
    const parsed = CreateMatchRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    return reply.code(201).send(await service.create(parsed.data));
  });

  app.get('/matches', async (request) => {
    const parsed = MatchListQuery.safeParse(request.query);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    return service.list(parsed.data);
  });

  app.get<MatchParams>('/matches/:id', { preHandler: ownCameraMatch }, async (request) => service.get(request.params.id));

  app.post<MatchParams>('/matches/:id/throws', { preHandler: ownCameraMatch }, async (request, reply) => {
    checkCameraHit(request);
    const { statusCode, result } = await service.registerThrow(request.params.id, request.body);
    return reply.code(statusCode).send(result);
  });

  app.post<MatchParams>('/matches/:id/checkout-attempts', async (request, reply) => {
    const parsed = CheckoutAttemptRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const { success, tripleMiss, expectedSeq } = parsed.data;
    return reply.code(201).send(await service.registerCheckoutAttempt(request.params.id, success, tripleMiss === true, expectedSeq));
  });

  app.post<MatchParams>('/matches/:id/sniper/darts', async (request, reply) => {
    const parsed = SniperDartRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const { hit, tripleMiss, expectedSeq } = parsed.data;
    return reply.code(201).send(await service.registerSniperDart(request.params.id, hit, tripleMiss === true, expectedSeq));
  });

  app.post<MatchParams>('/matches/:id/sniper/order', async (request, reply) => {
    const parsed = SniperOrderRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const { playerIds, targets, expectedSeq } = parsed.data;
    // Schemat przepuszcza dokładnie jedno z dwóch, więc pusta lista pól nigdy tu nie trafia.
    const order = playerIds ? { playerIds } : { targets: targets ?? [] };
    return reply.code(201).send(await service.reorderSniper(request.params.id, order, expectedSeq));
  });

  app.post<MatchParams>('/matches/:id/finisher/attempts', async (request, reply) => {
    const parsed = FinisherAttemptRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const { success, expectedSeq } = parsed.data;
    return reply.code(201).send(await service.registerFinisherAttempt(request.params.id, success, expectedSeq));
  });

  app.post<MatchParams>('/matches/:id/finisher/order', async (request, reply) => {
    const parsed = FinisherOrderRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const { playerIds, targets, expectedSeq } = parsed.data;
    // Schemat przepuszcza dokładnie jedno z dwóch, więc pusta lista celów nigdy tu nie trafia.
    const order = playerIds ? { playerIds } : { targets: targets ?? [] };
    return reply.code(201).send(await service.reorderFinisher(request.params.id, order, expectedSeq));
  });

  app.post<MatchParams>('/matches/:id/abandon', async (request) => {
    const parsed = AbandonMatchRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    return service.abandon(request.params.id, parsed.data);
  });

  app.post<MatchParams>('/matches/:id/rest-miss', async (request, reply) => {
    const parsed = RestMissRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const { statusCode, result } = await service.restMiss(request.params.id, parsed.data);
    return reply.code(statusCode).send(result);
  });

  app.post<ThrowParams>('/matches/:id/throws/:throwId/verify', { preHandler: ownCameraMatch }, async (request) => {
    const parsed = VerifyThrowRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    return service.verify(request.params.id, request.params.throwId, parsed.data);
  });

  app.get<MatchParams>('/matches/:id/review-queue', async (request) => service.reviewQueue(request.params.id));

  // Undo, wznowienie, koniec treningu, pominięcie checkoutu (także w Finisherze), pominięcie pola w Snajperze i oznaczenie
  // rzutki czytają z body tylko expectedSeq.
  await app.register((undoScope) => {
    lenientCommands(undoScope);
    undoScope.post<ThrowParams>('/matches/:id/throws/:throwId/flag', async (request) =>
      service.flag(request.params.id, request.params.throwId, commandSeq(request.body)),
    );
    undoScope.post<MatchParams>('/matches/:id/undo', async (request) => service.undo(request.params.id, commandSeq(request.body)));
    undoScope.post<MatchParams>('/matches/:id/resume', async (request) => service.resume(request.params.id, commandSeq(request.body)));
    undoScope.post<MatchParams>('/matches/:id/end', async (request) => service.endPractice(request.params.id, commandSeq(request.body)));
    undoScope.post<MatchParams>('/matches/:id/checkout-skips', async (request, reply) =>
      reply.code(201).send(await service.registerCheckoutSkip(request.params.id, commandSeq(request.body))),
    );
    undoScope.post<MatchParams>('/matches/:id/sniper/skip', async (request, reply) =>
      reply.code(201).send(await service.registerSniperSkip(request.params.id, commandSeq(request.body))),
    );
    undoScope.post<MatchParams>('/matches/:id/finisher/skip', async (request, reply) =>
      reply.code(201).send(await service.registerFinisherSkip(request.params.id, commandSeq(request.body))),
    );
  });
}
