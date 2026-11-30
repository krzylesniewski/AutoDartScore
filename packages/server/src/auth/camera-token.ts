import { createHash, randomBytes } from 'node:crypto';

const PREFIX = 'cam.';

// 16 znaków szesnastkowych mieści się w CameraId, a UUID (36 znaków) już nie.
export function createCameraId(): string {
  return randomBytes(8).toString('hex');
}

export function createCameraToken(): string {
  return `${PREFIX}${randomBytes(32).toString('base64url')}`;
}

// Tokeny HMAC zaczynają się od v2., więc prefiks wystarcza, żeby je rozróżnić bez zaglądania do bazy.
export function isCameraToken(token: string): boolean {
  return token.startsWith(PREFIX);
}

// Baza trzyma tylko skrót, więc wyciek bazy nie daje działającego tokenu.
export function hashCameraToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
