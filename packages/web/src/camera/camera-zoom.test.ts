import { describe, expect, it } from 'vitest';
import { planZoom, zoomRange } from './camera-zoom';

describe('planZoom', () => {
  it('crops the preview by the level without a hardware range', () => {
    expect(planZoom(1, null)).toEqual({ hardware: null, crop: 1, fit: false });
    expect(planZoom(1.5, null)).toEqual({ hardware: null, crop: 1.5, fit: false });
    expect(planZoom(3, null)).toEqual({ hardware: null, crop: 3, fit: false });
  });

  it('zooms in the camera only when the range covers every level', () => {
    const range = { min: 1, max: 10 };
    for (const level of [1, 1.5, 2, 3] as const) {
      expect(planZoom(level, range)).toEqual({ hardware: level, crop: 1, fit: false });
    }
  });

  it('clamps to the maximum and crops the rest', () => {
    expect(planZoom(3, { min: 1, max: 2 })).toEqual({ hardware: 2, crop: 1.5, fit: false });
  });

  it('never crops below 1 when the minimum is above the level', () => {
    expect(planZoom(1, { min: 2, max: 6 })).toEqual({ hardware: 2, crop: 1, fit: false });
    expect(planZoom(1.5, { min: 2, max: 6 })).toEqual({ hardware: 2, crop: 1, fit: false });
  });

  it('scales the level from the minimum for a USB camera in device units', () => {
    const range = { min: 100, max: 500 };
    expect(planZoom(1, range)).toEqual({ hardware: 100, crop: 1, fit: false });
    expect(planZoom(1.5, range)).toEqual({ hardware: 150, crop: 1, fit: false });
    expect(planZoom(3, range)).toEqual({ hardware: 300, crop: 1, fit: false });
    expect(planZoom(3, { min: 100, max: 200 })).toEqual({ hardware: 200, crop: 1.5, fit: false });
    expect(planZoom('fit', range)).toEqual({ hardware: 100, crop: 1, fit: true });
  });

  it('shows the whole frame at the minimum zoom for fit', () => {
    expect(planZoom('fit', { min: 0.5, max: 5 })).toEqual({ hardware: 0.5, crop: 1, fit: true });
    expect(planZoom('fit', null)).toEqual({ hardware: null, crop: 1, fit: true });
  });
});

describe('zoomRange', () => {
  it('reads the zoom capability', () => {
    expect(zoomRange({ getCapabilities: () => ({ zoom: { min: 1, max: 5, step: 0.1 } }) })).toEqual({ min: 1, max: 5 });
  });

  it('returns null without getCapabilities, without zoom or with a broken range', () => {
    expect(zoomRange({})).toBeNull();
    expect(zoomRange({ getCapabilities: () => ({}) })).toBeNull();
    expect(zoomRange({ getCapabilities: () => ({ zoom: { min: 3, max: 1 } }) })).toBeNull();
    expect(zoomRange({ getCapabilities: () => ({ zoom: { min: Number.NaN, max: 1 } }) })).toBeNull();
  });
});
