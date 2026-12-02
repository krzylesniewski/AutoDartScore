import { describe, expect, it } from 'vitest';
import { PAIRING_CODE_TTL_MS, createPairingCodes } from './pairing-codes.js';

function setup() {
  const clock = { now: Date.parse('2026-11-30T18:00:00.000Z') };
  return { clock, codes: createPairingCodes(() => clock.now) };
}

describe('createPairingCodes', () => {
  it('issues a base64url code of 16 bytes that expires after 5 minutes', () => {
    const { clock, codes } = setup();
    const { code, expiresAtMs } = codes.issue();
    expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Buffer.from(code, 'base64url')).toHaveLength(16);
    expect(expiresAtMs).toBe(clock.now + PAIRING_CODE_TTL_MS);
    expect(PAIRING_CODE_TTL_MS).toBe(300_000);
  });

  it('accepts the code until 1 ms before expiry', () => {
    const { clock, codes } = setup();
    const { code, expiresAtMs } = codes.issue();
    clock.now = expiresAtMs - 1;
    expect(codes.consume(code)).toBe(true);
  });

  it('rejects the code exactly at expiry', () => {
    const { clock, codes } = setup();
    const { code, expiresAtMs } = codes.issue();
    clock.now = expiresAtMs;
    expect(codes.consume(code)).toBe(false);
  });

  it('accepts a code only once', () => {
    const { codes } = setup();
    const { code } = codes.issue();
    expect(codes.consume(code)).toBe(true);
    expect(codes.consume(code)).toBe(false);
  });

  it('replaces an earlier unused code with a newer one', () => {
    const { codes } = setup();
    const older = codes.issue().code;
    const newer = codes.issue().code;
    expect(newer).not.toBe(older);
    expect(codes.consume(older)).toBe(false);
    expect(codes.consume(newer)).toBe(true);
  });

  it('rejects an unknown code and keeps the current one', () => {
    const { codes } = setup();
    expect(codes.consume('nieznany')).toBe(false);
    const { code } = codes.issue();
    expect(codes.consume(`${code}x`)).toBe(false);
    expect(codes.consume('')).toBe(false);
    expect(codes.consume(code)).toBe(true);
  });
});
