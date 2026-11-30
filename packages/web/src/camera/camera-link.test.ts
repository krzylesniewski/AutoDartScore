import { describe, expect, it } from 'vitest';
import { cameraPairingUrl, readPairingCode } from './camera-link';

describe('cameraPairingUrl', () => {
  it('keeps the build sub-path and puts the code in the fragment', () => {
    expect(cameraPairingUrl({ origin: 'https://dart.example', pathname: '/app/' }, 'ab12')).toBe(
      'https://dart.example/app/#/camera?code=ab12',
    );
  });

  it('encodes the code', () => {
    expect(cameraPairingUrl({ origin: 'https://dart.example', pathname: '/' }, 'a b&c=d/é')).toBe(
      'https://dart.example/#/camera?code=a%20b%26c%3Dd%2F%C3%A9',
    );
  });
});

describe('readPairingCode', () => {
  it('decodes the code from the hash', () => {
    expect(readPairingCode('#/camera?code=ab12')).toBe('ab12');
    expect(readPairingCode('#/camera?code=a%20b%26c%3Dd%2F%C3%A9')).toBe('a b&c=d/é');
  });

  it('reads back a code from a link built by cameraPairingUrl', () => {
    const url = new URL(cameraPairingUrl({ origin: 'https://dart.example', pathname: '/app/' }, 'x+y z'));
    expect(readPairingCode(url.hash)).toBe('x+y z');
  });

  it('returns null without a code or with an empty one', () => {
    expect(readPairingCode('#/camera')).toBeNull();
    expect(readPairingCode('#/camera?')).toBeNull();
    expect(readPairingCode('#/camera?code=')).toBeNull();
    expect(readPairingCode('#/camera?other=1')).toBeNull();
  });
});
