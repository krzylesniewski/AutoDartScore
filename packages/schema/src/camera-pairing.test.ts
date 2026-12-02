import { describe, expect, it } from 'vitest';
import { Camera, CameraPairingCode, PairCameraRequest, PairCameraResponse, UpdateCameraRequest } from './index.js';

const camera = {
  id: '0123456789abcdef',
  name: 'iPhone',
  pairedAt: '2026-11-30T18:00:00.000Z',
  lastSeenAt: '2026-11-30T18:05:00.000Z',
  liveHits: true,
};

describe('Camera', () => {
  it('accepts a camera with a name', () => {
    expect(Camera.parse(camera)).toEqual(camera);
  });

  it('accepts a camera without a name', () => {
    expect(Camera.parse({ ...camera, name: null })).toEqual({ ...camera, name: null });
  });

  it.each([
    ['an id with uppercase hex', { ...camera, id: '0123456789ABCDEF' }],
    ['an id with 15 chars', { ...camera, id: '0123456789abcde' }],
    ['an id with 17 chars', { ...camera, id: '0123456789abcdef0' }],
    ['an id with a non-hex char', { ...camera, id: '0123456789abcdeg' }],
    ['a UUID id', { ...camera, id: '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b' }],
    ['an empty name', { ...camera, name: '' }],
    ['a missing name', { id: camera.id, pairedAt: camera.pairedAt, lastSeenAt: camera.lastSeenAt, liveHits: true }],
    ['a missing liveHits', { id: camera.id, name: camera.name, pairedAt: camera.pairedAt, lastSeenAt: camera.lastSeenAt }],
    ['a non-boolean liveHits', { ...camera, liveHits: 1 }],
    ['a non-ISO pairedAt', { ...camera, pairedAt: '30.11.2026' }],
    ['a non-ISO lastSeenAt', { ...camera, lastSeenAt: 'wczoraj' }],
  ])('rejects %s', (_name, value) => {
    expect(Camera.safeParse(value).success).toBe(false);
  });
});

describe('UpdateCameraRequest', () => {
  it.each([true, false])('accepts liveHits %s', (liveHits) => {
    expect(UpdateCameraRequest.parse({ liveHits })).toEqual({ liveHits });
  });

  it.each([
    ['a missing liveHits', {}],
    ['a string liveHits', { liveHits: 'true' }],
    ['a null liveHits', { liveHits: null }],
  ])('rejects %s', (_name, value) => {
    expect(UpdateCameraRequest.safeParse(value).success).toBe(false);
  });
});

describe('CameraPairingCode', () => {
  it('accepts a code with an ISO expiry', () => {
    const code = { code: 'abc', expiresAt: '2026-11-30T18:05:00.000Z' };
    expect(CameraPairingCode.parse(code)).toEqual(code);
  });

  it.each([
    ['an empty code', { code: '', expiresAt: '2026-11-30T18:05:00.000Z' }],
    ['a non-ISO expiry', { code: 'abc', expiresAt: '18:05' }],
    ['a missing expiry', { code: 'abc' }],
  ])('rejects %s', (_name, value) => {
    expect(CameraPairingCode.safeParse(value).success).toBe(false);
  });
});

describe('PairCameraRequest', () => {
  it('accepts a code without a name', () => {
    expect(PairCameraRequest.parse({ code: 'abc' })).toEqual({ code: 'abc' });
  });

  it('trims the name', () => {
    expect(PairCameraRequest.parse({ code: 'abc', name: '  iPhone  ' })).toEqual({ code: 'abc', name: 'iPhone' });
  });

  it('accepts a name of 40 chars', () => {
    const name = 'a'.repeat(40);
    expect(PairCameraRequest.parse({ code: 'abc', name })).toEqual({ code: 'abc', name });
  });

  it.each([
    ['an empty code', { code: '' }],
    ['a code over 200 chars', { code: 'a'.repeat(201) }],
    ['a missing code', { name: 'iPhone' }],
    ['a name over 40 chars', { code: 'abc', name: 'a'.repeat(41) }],
    ['a name of only spaces', { code: 'abc', name: '   ' }],
    ['a null name', { code: 'abc', name: null }],
  ])('rejects %s', (_name, value) => {
    expect(PairCameraRequest.safeParse(value).success).toBe(false);
  });
});

describe('PairCameraResponse', () => {
  it('accepts a token with a camera', () => {
    const response = { token: 'cam.abc', camera };
    expect(PairCameraResponse.parse(response)).toEqual(response);
  });

  it.each([
    ['an empty token', { token: '', camera }],
    ['a missing camera', { token: 'cam.abc' }],
    ['a camera with a bad id', { token: 'cam.abc', camera: { ...camera, id: 'kamera-1' } }],
  ])('rejects %s', (_name, value) => {
    expect(PairCameraResponse.safeParse(value).success).toBe(false);
  });
});
