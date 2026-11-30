import { createHash } from 'node:crypto';
import { Camera } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { createCameraId, createCameraToken, hashCameraToken, isCameraToken } from './camera-token.js';
import { createToken } from './credentials.js';

describe('createCameraId', () => {
  it('returns 16 lowercase hex chars, different each time', () => {
    const ids = new Set(Array.from({ length: 50 }, () => createCameraId()));
    expect(ids.size).toBe(50);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{16}$/);
      expect(Camera.shape.id.safeParse(id).success).toBe(true);
    }
  });
});

describe('createCameraToken', () => {
  it('returns cam. with 32 random bytes in base64url', () => {
    const token = createCameraToken();
    expect(token).toMatch(/^cam\.[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token.slice(4), 'base64url')).toHaveLength(32);
    expect(createCameraToken()).not.toBe(token);
  });
});

describe('isCameraToken', () => {
  it('accepts a camera token and rejects an HMAC token', () => {
    expect(isCameraToken(createCameraToken())).toBe(true);
    expect(isCameraToken(createToken({ password: 'tajne', tokenSecret: 's'.repeat(32) }, 1000))).toBe(false);
    expect(isCameraToken('cam')).toBe(false);
    expect(isCameraToken('')).toBe(false);
  });
});

describe('hashCameraToken', () => {
  it('returns the hex SHA-256 of the token', () => {
    const token = createCameraToken();
    const hash = hashCameraToken(token);
    expect(hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token.slice(4));
    expect(hashCameraToken(`${token}x`)).not.toBe(hash);
  });
});
