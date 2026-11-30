import { vi } from 'vitest';

// jsdom nie ma kamery ani dekodera wideo, więc testy dostają zwykłe obiekty w kształcie strumienia i ścieżki.
export interface FakeTrackOptions {
  deviceId?: string;
  zoom?: { min: number; max: number } | null;
  rejectZoom?: boolean;
}

export function fakeTrack({ deviceId = 'main', zoom = null, rejectZoom = false }: FakeTrackOptions = {}) {
  return {
    kind: 'video',
    stop: vi.fn(),
    getSettings: () => ({ deviceId }),
    applyConstraints: vi.fn(() => (rejectZoom ? Promise.reject(new Error('OverconstrainedError')) : Promise.resolve())),
    ...(zoom ? { getCapabilities: () => ({ zoom: { ...zoom, step: 0.1 } }) } : {}),
  };
}

export type FakeTrack = ReturnType<typeof fakeTrack>;

export function fakeStream(track: FakeTrack): MediaStream {
  return { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
}

export interface FakeDevice {
  kind: string;
  deviceId: string;
  label: string;
}

export function installMediaDevices(
  getUserMedia: (constraints: MediaStreamConstraints) => Promise<MediaStream>,
  devices: FakeDevice[] = [],
) {
  const mediaDevices = {
    getUserMedia: vi.fn(getUserMedia),
    enumerateDevices: vi.fn(() => Promise.resolve(devices)),
  };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: mediaDevices });
  return mediaDevices;
}

export function fakeSentinel() {
  return { released: false, release: vi.fn(() => Promise.resolve()) };
}

export function installWakeLock(request: () => Promise<unknown>) {
  const wakeLock = { request: vi.fn(request) };
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: wakeLock });
  return wakeLock;
}

export function setSecureContext(value: boolean): void {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value });
}

export function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

export function namedError(name: string): Error {
  const error = new Error(name);
  error.name = name;
  return error;
}

export function resetCameraGlobals(): void {
  Reflect.deleteProperty(navigator, 'mediaDevices');
  Reflect.deleteProperty(navigator, 'wakeLock');
  Reflect.deleteProperty(window, 'isSecureContext');
  Reflect.deleteProperty(document, 'visibilityState');
}
