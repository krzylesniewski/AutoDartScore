import { afterEach, describe, expect, it, vi } from 'vitest';
import { CAMERA_ZOOM_STORAGE_KEY, readCameraZoom, writeCameraZoom } from './zoom-setting';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  writeCameraZoom(1);
  localStorage.clear();
});

describe('zoom setting', () => {
  it('defaults to 1', () => {
    expect(CAMERA_ZOOM_STORAGE_KEY).toBe('autoscore.cameraZoom');
    expect(readCameraZoom()).toBe(1);
  });

  it('stores and reads every level', () => {
    for (const level of [1, 1.5, 2, 3, 'fit'] as const) {
      writeCameraZoom(level);
      expect(readCameraZoom()).toBe(level);
    }
    expect(localStorage.getItem('autoscore.cameraZoom')).toBe('fit');
    writeCameraZoom(1.5);
    expect(localStorage.getItem('autoscore.cameraZoom')).toBe('1.5');
  });

  it('reads 1 for an unknown stored value', () => {
    for (const value of ['4', '1,5', '', 'FIT', '2.0']) {
      localStorage.setItem('autoscore.cameraZoom', value);
      expect(readCameraZoom()).toBe(1);
    }
  });

  it('keeps the level in memory when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readCameraZoom()).toBe(1);
    writeCameraZoom(2);
    expect(readCameraZoom()).toBe(2);
  });
});
