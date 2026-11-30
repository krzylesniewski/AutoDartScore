import { describe, expect, it } from 'vitest';
import { cameraSupport } from './camera-support';

describe('cameraSupport', () => {
  it('is ok in a secure context with getUserMedia', () => {
    expect(cameraSupport({ isSecureContext: true, hasGetUserMedia: true })).toBe('ok');
  });

  it('reports a missing secure context first, with or without getUserMedia', () => {
    expect(cameraSupport({ isSecureContext: false, hasGetUserMedia: false })).toBe('insecure');
    expect(cameraSupport({ isSecureContext: false, hasGetUserMedia: true })).toBe('insecure');
  });

  it('reports an unsupported browser in a secure context without getUserMedia', () => {
    expect(cameraSupport({ isSecureContext: true, hasGetUserMedia: false })).toBe('unsupported');
  });
});
