import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const PAIRING_CODE_TTL_MS = 5 * 60_000;

export interface PairingCodes {
  issue(): { code: string; expiresAtMs: number };
  consume(code: string): boolean;
}

// Skróty mają stałą długość, więc porównanie nie rzuca błędu dla kodów różnej długości i nie zdradza jej czasem.
function codesMatch(expected: string, given: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(expected), digest(given));
}

// Kod jest tylko w pamięci, restart go kasuje. Przy 5 minutach ważności laptop po prostu poprosi o nowy.
// Otwarte jest jedno parowanie naraz: nowy kod zastępuje poprzedni.
export function createPairingCodes(now: () => number): PairingCodes {
  let current: { code: string; expiresAtMs: number } | null = null;

  return {
    issue() {
      current = { code: randomBytes(16).toString('base64url'), expiresAtMs: now() + PAIRING_CODE_TTL_MS };
      return { ...current };
    },

    consume(code) {
      if (current === null || now() >= current.expiresAtMs || !codesMatch(current.code, code)) {
        return false;
      }
      current = null;
      return true;
    },
  };
}
