import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_TOKEN_STORAGE_KEY, clearCameraToken, readCameraToken, saveCameraToken } from './camera-session';
import { readToken } from './session';

afterEach(() => {
  clearCameraToken();
  vi.restoreAllMocks();
  localStorage.clear();
});

function blockStorage(): void {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('blocked');
  });
}

describe('camera session', () => {
  it('saves, reads and clears the token under autoscore.cameraToken', () => {
    expect(CAMERA_TOKEN_STORAGE_KEY).toBe('autoscore.cameraToken');
    expect(readCameraToken()).toBeNull();
    saveCameraToken('c1');
    expect(localStorage.getItem('autoscore.cameraToken')).toBe('c1');
    expect(readCameraToken()).toBe('c1');
    clearCameraToken();
    expect(localStorage.getItem('autoscore.cameraToken')).toBeNull();
    expect(readCameraToken()).toBeNull();
  });

  it('never writes the app token', () => {
    localStorage.setItem('autoscore.token', 'app');
    saveCameraToken('c1');
    clearCameraToken();
    expect(localStorage.getItem('autoscore.token')).toBe('app');
    expect(readToken()).toBe('app');
  });

  it('keeps the token in memory when localStorage throws', () => {
    blockStorage();
    saveCameraToken('c1');
    expect(readCameraToken()).toBe('c1');
    clearCameraToken();
    expect(readCameraToken()).toBeNull();
  });
});
