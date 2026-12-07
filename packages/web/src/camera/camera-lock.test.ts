import { describe, expect, it, vi } from 'vitest';
import { lockCameraSettings, unlockCameraSettings, type LockableTrack } from './camera-lock';

type Settings = ReturnType<LockableTrack['getSettings']>;

// Ścieżka, która przyjmuje tylko zestawy z trybami z capabilities, jak advanced w przeglądarce.
function track(capabilities: ReturnType<NonNullable<LockableTrack['getCapabilities']>> | null, initial: Settings) {
  let settings: Settings = { ...initial };
  const applyConstraints = vi.fn(({ advanced }: { advanced: Record<string, string | number>[] }) => {
    for (const set of advanced) {
      const fits = Object.entries(set).every(([key, value]) => {
        const modes = (capabilities as Record<string, readonly string[]> | null)?.[key];
        return typeof value !== 'string' || (modes?.includes(value) ?? false);
      });
      if (fits) {
        settings = { ...settings, ...set };
      }
    }
    return Promise.resolve();
  });
  const fake: LockableTrack = {
    getSettings: () => settings,
    applyConstraints,
    ...(capabilities ? { getCapabilities: () => capabilities } : {}),
  };
  return { fake, applyConstraints };
}

const ALL = { focusMode: ['manual', 'continuous'], exposureMode: ['manual', 'continuous'], whiteBalanceMode: ['manual', 'continuous'] };

describe('lockCameraSettings', () => {
  it('locks focus, exposure and white balance at their current values and keeps the zoom', async () => {
    const { fake, applyConstraints } = track(ALL, {
      focusMode: 'continuous',
      focusDistance: 0.8,
      exposureMode: 'continuous',
      exposureTime: 156,
      whiteBalanceMode: 'continuous',
      colorTemperature: 4500,
      zoom: 200,
    });
    expect(await lockCameraSettings(fake)).toEqual({ locked: ['focus', 'exposure', 'whiteBalance'], missing: [] });
    expect(applyConstraints).toHaveBeenCalledWith({
      advanced: [
        { focusMode: 'manual', focusDistance: 0.8 },
        { exposureMode: 'manual', exposureTime: 156 },
        { whiteBalanceMode: 'manual', colorTemperature: 4500 },
        { zoom: 200 },
      ],
    });
  });

  it('locks what the camera allows and names the rest', async () => {
    const { fake } = track({ focusMode: ['continuous'], exposureMode: ['manual', 'continuous'] }, { exposureMode: 'continuous' });
    expect(await lockCameraSettings(fake)).toEqual({ locked: ['exposure'], missing: ['focus', 'whiteBalance'] });
  });

  it('reports everything missing without getCapabilities and does not touch the camera', async () => {
    const { fake, applyConstraints } = track(null, {});
    expect(await lockCameraSettings(fake)).toEqual({ locked: [], missing: ['focus', 'exposure', 'whiteBalance'] });
    expect(applyConstraints).not.toHaveBeenCalled();
  });

  it('survives a rejected change', async () => {
    const fake: LockableTrack = {
      getCapabilities: () => ALL,
      getSettings: () => ({ focusMode: 'continuous' }),
      applyConstraints: () => Promise.reject(new Error('OverconstrainedError')),
    };
    expect(await lockCameraSettings(fake)).toEqual({ locked: [], missing: ['focus', 'exposure', 'whiteBalance'] });
  });
});

describe('unlockCameraSettings', () => {
  it('gives the supported settings back to the camera and keeps the zoom', async () => {
    const { fake, applyConstraints } = track(
      { focusMode: ['manual', 'continuous'], exposureMode: ['manual'] },
      { focusMode: 'manual', exposureMode: 'manual', zoom: 2 },
    );
    await unlockCameraSettings(fake);
    expect(applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: 'continuous' }, { zoom: 2 }] });
    expect(fake.getSettings().focusMode).toBe('continuous');
  });
});
