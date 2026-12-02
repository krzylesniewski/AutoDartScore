import {
  AbandonMatchRequest,
  CheckoutAttemptRequest,
  CreateMatchRequest,
  MatchListQuery,
  RestMissRequest,
  VerifyThrowRequest,
} from '@autoscore/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { cameraForbidden } from '../auth/camera-scope.js';
import { invalidRequest } from '../errors.js';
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

export async function matchRoutes(app: FastifyInstance, service: MatchService, { cameraMatchId }: MatchRouteOptions): Promise<void> {
  // Token kamery widzi tylko grę, którą telefon fotografuje.
  async function ownCameraMatch(request: FastifyRequest<{ Params: { id: string } }>): Promise<void> {
    if (request.camera !== null && (await cameraMatchId(request.camera.id)) !== request.params.id) {
      throw cameraForbidden();
    }
  }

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

  app.post<MatchParams>('/matches/:id/throws', async (request, reply) => {
    const { statusCode, result } = await service.registerThrow(request.params.id, request.body);
    return reply.code(statusCode).send(result);
  });

  app.post<MatchParams>('/matches/:id/checkout-attempts', async (request, reply) => {
    const parsed = CheckoutAttemptRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    return reply.code(201).send(await service.registerCheckoutAttempt(request.params.id, parsed.data.success, parsed.data.expectedSeq));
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

  // Undo, wznowienie, koniec treningu, pominięcie checkoutu i oznaczenie rzutki czytają z body tylko expectedSeq.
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
  });
}
