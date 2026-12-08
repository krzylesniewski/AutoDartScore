import cors from '@fastify/cors';
import { CAMERA_PHOTO_EXPORT_HEADER, type Camera } from '@autoscore/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AuthConfig } from '../config.js';
import { HttpError, unauthorized } from '../errors.js';
import { CAMERA_ROUTES } from '../routes/cameras.js';
import { PUBLIC_LIVE_ROUTES, PUBLIC_TOURNAMENT_ROUTES } from '../routes/public.js';
import type { CameraStore } from '../store/camera-store.js';
import { cameraScopeError } from './camera-scope.js';
import { hashCameraToken, isCameraToken } from './camera-token.js';
import { verifyToken } from './credentials.js';

declare module 'fastify' {
  interface FastifyRequest {
    camera: Camera | null; // kamera z tokenu urządzenia, null dla każdego innego żądania
  }
}

export interface AccessControlOptions {
  readonly auth: AuthConfig | null;
  readonly cameras: CameraStore;
  readonly corsOrigins: readonly string[] | null;
  readonly now: () => number;
  readonly webRoutes: ReadonlySet<string>; // trasy plików frontu, otwarte dla GET i HEAD
}

// Telefon może wysyłać zdjęcia co kilka sekund, więc ostatni kontakt zapisujemy najwyżej raz na minutę.
export const CAMERA_LAST_SEEN_INTERVAL_MS = 60_000;

const PUBLIC_ROUTES = new Set(['/health', '/auth/login', '/cameras/pair']);

// Publiczny link do turnieju i tryb kibica, tylko do odczytu. Zapis pod /public nie trafia w żadną trasę, więc dalej wymaga tokenu.
const PUBLIC_READ_ROUTES = new Set<string>([...Object.values(PUBLIC_TOURNAMENT_ROUTES), ...Object.values(PUBLIC_LIVE_ROUTES)]);

function bearerToken(request: FastifyRequest): string | null {
  const match = /^Bearer +(\S+)$/i.exec(request.headers.authorization ?? '');
  return match?.[1] ?? null;
}

export async function registerAccessControl(
  app: FastifyInstance,
  { auth, cameras, corsOrigins, now, webRoutes }: AccessControlOptions,
): Promise<void> {
  // CORS przed hakiem autoryzacji, żeby odpowiedź 401 też miała nagłówki CORS i front mógł odczytać status.
  if (corsOrigins !== null) {
    await app.register(cors, {
      origin: [...corsOrigins],
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Authorization', 'Content-Type'],
      // Bez tego front nie odczyta id eksportu zdjęć z odpowiedzi z innego originu.
      exposedHeaders: [CAMERA_PHOTO_EXPORT_HEADER],
      maxAge: 7200,
    });
  }

  app.decorateRequest('camera', null);

  // Hak async, bo token kamery sprawdzamy w bazie. Rzucony HttpError trafia do obsługi błędów jak z trasy.
  app.addHook('onRequest', async (request) => {
    const error = await accessError(request);
    if (error !== null) {
      throw error;
    }
  });

  async function accessError(request: FastifyRequest): Promise<HttpError | null> {
    // WebSocket uwierzytelnia się pierwszą wiadomością, bo przeglądarka nie ustawi nagłówka Authorization.
    if (request.ws) {
      const origin = request.headers.origin;
      if (corsOrigins !== null && origin !== undefined && !corsOrigins.includes(origin)) {
        return new HttpError(403, 'forbidden_origin', `Origin ${origin} is not allowed`);
      }
      return null;
    }
    if (request.method === 'OPTIONS') {
      return null;
    }
    const route = request.routeOptions.url ?? '';
    if (PUBLIC_ROUTES.has(route)) {
      return null;
    }
    // Przeglądarka pobiera front bez tokenu, bo ekran logowania jest jego częścią. Decyduje dopasowana trasa, nie surowy adres.
    if ((request.method === 'GET' || request.method === 'HEAD') && (webRoutes.has(route) || PUBLIC_READ_ROUTES.has(route))) {
      return null;
    }
    const token = bearerToken(request);
    // Token kamery sprawdzamy także bez hasła, żeby odłączony telefon dostał 401 i o tym wiedział.
    if (token !== null && isCameraToken(token)) {
      return cameraAccessError(request, token, route);
    }
    if (auth === null) {
      return null;
    }
    if (token === null || !verifyToken(auth, token, now())) {
      return unauthorized();
    }
    return null;
  }

  async function cameraAccessError(request: FastifyRequest, token: string, route: string): Promise<HttpError | null> {
    const camera = await cameras.findActiveByTokenHash(hashCameraToken(token));
    if (camera === null) {
      return unauthorized();
    }
    const at = now();
    if (at - Date.parse(camera.lastSeenAt) >= CAMERA_LAST_SEEN_INTERVAL_MS) {
      const lastSeenAt = new Date(at).toISOString();
      await cameras.touch(camera.id, lastSeenAt);
      request.camera = { ...camera, lastSeenAt };
    } else {
      request.camera = camera;
    }
    return cameraScopeError(CAMERA_ROUTES, { method: request.method, routeUrl: route, params: request.params }, camera.id);
  }
}
