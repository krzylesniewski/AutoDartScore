import { describe, expect, it } from 'vitest';
import { cameraScopeError } from './camera-scope.js';

// Lista z trasą :cameraId, bo prawdziwa lista jeszcze takiej nie ma.
const allowed: ReadonlySet<string> = new Set(['GET /cameras/me', 'PUT /cameras/:cameraId/calibration']);
const cameraId = '0123456789abcdef';

describe('cameraScopeError', () => {
  it('allows an allowlisted route', () => {
    expect(cameraScopeError(allowed, { method: 'GET', routeUrl: '/cameras/me', params: {} }, cameraId)).toBeNull();
  });

  it('allows a :cameraId route with the camera own id', () => {
    const request = { method: 'PUT', routeUrl: '/cameras/:cameraId/calibration', params: { cameraId } };
    expect(cameraScopeError(allowed, request, cameraId)).toBeNull();
  });

  it.each([
    ['a route not on the list', { method: 'GET', routeUrl: '/players', params: {} }],
    ['an allowlisted route with another method', { method: 'POST', routeUrl: '/cameras/me', params: {} }],
    ['an unknown route', { method: 'GET', routeUrl: '', params: {} }],
    [
      'a :cameraId route with another camera id',
      { method: 'PUT', routeUrl: '/cameras/:cameraId/calibration', params: { cameraId: 'fedcba9876543210' } },
    ],
  ])('returns 403 camera_forbidden for %s', (_name, request) => {
    const error = cameraScopeError(allowed, request, cameraId);
    expect(error).toMatchObject({ statusCode: 403, code: 'camera_forbidden' });
  });

  it('ignores params that are not an object', () => {
    expect(cameraScopeError(allowed, { method: 'GET', routeUrl: '/cameras/me', params: null }, cameraId)).toBeNull();
    expect(cameraScopeError(allowed, { method: 'GET', routeUrl: '/cameras/me', params: 'x' }, cameraId)).toBeNull();
  });
});
