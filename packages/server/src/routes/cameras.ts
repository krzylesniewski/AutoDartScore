import {
  CameraCalibration,
  PairCameraRequest,
  UpdateCameraRequest,
  type Camera,
  type CameraPairingCode,
  type PairCameraResponse,
} from '@autoscore/schema';
import type { FastifyInstance } from 'fastify';
import { createCameraId, createCameraToken, hashCameraToken } from '../auth/camera-token.js';
import type { LoginLimiter } from '../auth/login-limiter.js';
import type { PairingCodes } from '../auth/pairing-codes.js';
import { HttpError, invalidRequest, notFound, unauthorized } from '../errors.js';
import type { CameraStore } from '../store/camera-store.js';

export interface CameraRouteOptions {
  readonly store: CameraStore;
  readonly codes: PairingCodes;
  readonly limiter: LoginLimiter;
  readonly now: () => number;
}

// Trasy, na których działa token kamery, jako "<METODA> <trasa>". Każda inna trasa daje mu 403 camera_forbidden.
// Trasy gier działają tylko dla aktywnej gry kamery, co sprawdzają same trasy. Przełącznik trafień zmienia tylko laptop.
export const CAMERA_ROUTES: ReadonlySet<string> = new Set([
  'GET /cameras/me',
  'GET /cameras/:cameraId/calibration',
  'PUT /cameras/:cameraId/calibration',
  'GET /cameras/:cameraId/active-match',
  'POST /cameras/:cameraId/photos',
  'GET /matches/:id',
  'POST /matches/:id/throws',
  'POST /matches/:id/throws/:throwId/verify',
  'GET /matches/:id/throws/:throwId/photo',
]);

interface CameraIdParams {
  Params: { cameraId: string };
}

export function cameraRoutes(app: FastifyInstance, { store, codes, limiter, now }: CameraRouteOptions): void {
  app.post('/cameras/pairing', async (_request, reply) => {
    const { code, expiresAtMs } = codes.issue();
    const body: CameraPairingCode = { code, expiresAt: new Date(expiresAtMs).toISOString() };
    return reply.code(201).send(body);
  });

  app.post('/cameras/pair', async (request, reply) => {
    // Blokada przed sprawdzeniem kodu, jak przy logowaniu, żeby w trakcie blokady nie dało się zgadywać dalej.
    const retryAfterMs = limiter.retryAfterMs(request.ip);
    if (retryAfterMs !== null) {
      reply.header('retry-after', String(Math.max(1, Math.ceil(retryAfterMs / 1000))));
      throw new HttpError(429, 'too_many_attempts', 'Too many failed pairings, try again later');
    }
    const parsed = PairCameraRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    // Jeden komunikat dla nieznanego, przeterminowanego i zużytego kodu, żeby odpowiedź nie mówiła, który to przypadek.
    if (!codes.consume(parsed.data.code)) {
      limiter.recordFailure(request.ip);
      throw new HttpError(401, 'invalid_pairing_code', 'Invalid or expired pairing code');
    }
    const token = createCameraToken();
    const camera = await store.create({
      id: createCameraId(),
      name: parsed.data.name ?? null,
      tokenHash: hashCameraToken(token),
      pairedAt: new Date(now()).toISOString(),
    });
    const body: PairCameraResponse = { token, camera };
    return reply.code(201).send(body);
  });

  app.get('/cameras', (): Promise<Camera[]> => store.list());

  // Kamerę ustawia hak dostępu tylko dla tokenu kamery, więc token aplikacji i brak tokenu kończą się tu 401.
  app.get('/cameras/me', (request): Camera => {
    if (request.camera === null) {
      throw unauthorized();
    }
    return request.camera;
  });

  app.patch<CameraIdParams>('/cameras/:cameraId', async (request): Promise<Camera> => {
    const { cameraId } = request.params;
    const parsed = UpdateCameraRequest.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const camera = await store.setLiveHits(cameraId, parsed.data.liveHits);
    if (camera === null) {
      throw notFound(`Camera ${cameraId}`);
    }
    return camera;
  });

  app.delete<CameraIdParams>('/cameras/:cameraId', async (request, reply) => {
    const { cameraId } = request.params;
    if (!(await store.disconnect(cameraId, new Date(now()).toISOString()))) {
      throw notFound(`Camera ${cameraId}`);
    }
    return reply.code(204).send();
  });

  app.get<CameraIdParams>('/cameras/:cameraId/calibration', async (request): Promise<CameraCalibration> => {
    const { cameraId } = request.params;
    const calibration = await store.findCalibration(cameraId);
    if (calibration === null) {
      throw notFound(`Calibration of camera ${cameraId}`);
    }
    return calibration;
  });

  // Serwer sprawdza tylko schemat. Odrzucenie zdegenerowanych punktów (np. współliniowych) to zadanie frontu.
  app.put<CameraIdParams>('/cameras/:cameraId/calibration', async (request): Promise<CameraCalibration> => {
    const { cameraId } = request.params;
    const parsed = CameraCalibration.safeParse(request.body);
    if (!parsed.success) {
      throw invalidRequest(parsed.error.issues);
    }
    const saved = await store.saveCalibration(cameraId, parsed.data, new Date(now()).toISOString());
    if (saved === null) {
      throw notFound(`Camera ${cameraId}`);
    }
    return saved;
  });
}
