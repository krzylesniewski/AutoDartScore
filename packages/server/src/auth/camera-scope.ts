import { HttpError } from '../errors.js';

export interface ScopedRequest {
  readonly method: string;
  readonly routeUrl: string;
  readonly params: unknown;
}

export function cameraForbidden(): HttpError {
  return new HttpError(403, 'camera_forbidden', 'Camera token is not allowed here');
}

// Nieznana trasa ma pusty routeUrl, którego nie ma na liście, więc też dostaje 403.
export function cameraScopeError(allowed: ReadonlySet<string>, request: ScopedRequest, cameraId: string): HttpError | null {
  if (!allowed.has(`${request.method} ${request.routeUrl}`)) {
    return cameraForbidden();
  }
  const { params } = request;
  if (typeof params === 'object' && params !== null && 'cameraId' in params && params.cameraId !== cameraId) {
    return cameraForbidden();
  }
  return null;
}
