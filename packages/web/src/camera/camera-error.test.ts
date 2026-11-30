import { describe, expect, it } from 'vitest';
import { cameraErrorKind } from './camera-error';

function named(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

describe('cameraErrorKind', () => {
  it.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'not_found'],
    ['OverconstrainedError', 'not_found'],
    ['NotReadableError', 'busy'],
    ['AbortError', 'failed'],
    ['TypeError', 'failed'],
  ])('maps %s to %s', (name, kind) => {
    expect(cameraErrorKind(named(name))).toBe(kind);
  });

  it('reads the name of a plain object', () => {
    expect(cameraErrorKind({ name: 'NotAllowedError' })).toBe('denied');
  });

  it('maps values without a string name to failed', () => {
    expect(cameraErrorKind(null)).toBe('failed');
    expect(cameraErrorKind(undefined)).toBe('failed');
    expect(cameraErrorKind('NotAllowedError')).toBe('failed');
    expect(cameraErrorKind({ name: 42 })).toBe('failed');
  });
});
