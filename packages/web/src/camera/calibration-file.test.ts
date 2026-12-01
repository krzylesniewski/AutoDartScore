import { CameraCalibration } from '@autoscore/schema';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calibrationJson, downloadCalibration, readJpegImage } from './calibration-file';

// SOI i segment SOF0 dla obrazu 1920×1080.
const JPEG_HEADER = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x04, 0x38, 0x07, 0x80, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

const calibration: CameraCalibration = {
  imageWidth: 1920,
  imageHeight: 1080,
  points: [
    { x: 960.04, y: 200.06 },
    { x: 1500, y: 540.123 },
    { x: 960, y: 899.99 },
    { x: 420.55, y: 540 },
  ],
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('readJpegImage', () => {
  it('reads the size from the SOF header and gives an object URL', async () => {
    const image = await readJpegImage(new File([new Uint8Array(JPEG_HEADER)], 'board.jpg', { type: 'image/jpeg' }));
    expect(image.width).toBe(1920);
    expect(image.height).toBe(1080);
    expect(image.url).toMatch(/^blob:/);
    URL.revokeObjectURL(image.url);
  });

  it('rejects a file that is not a JPEG, without an object URL', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');
    const png = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'board.png', { type: 'image/png' });
    await expect(readJpegImage(png)).rejects.toThrow(Error);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('calibrationJson', () => {
  it('writes the calibration with 2-space indent, a trailing newline and points at 0.1 px', () => {
    const text = calibrationJson(calibration);
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).toContain('\n  "imageWidth": 1920,');
    expect(CameraCalibration.parse(JSON.parse(text))).toEqual({
      imageWidth: 1920,
      imageHeight: 1080,
      points: [
        { x: 960, y: 200.1 },
        { x: 1500, y: 540.1 },
        { x: 960, y: 900 },
        { x: 420.6, y: 540 },
      ],
    });
  });
});

describe('downloadCalibration', () => {
  it('clicks a temporary calibration.json link and revokes the URL on the next tick', async () => {
    vi.useFakeTimers();
    const blobs: Blob[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      blobs.push(blob as Blob);
      return 'blob:test/1';
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
    const append = vi.fn();
    vi.stubGlobal('document', { createElement: vi.fn(() => link), body: { append } });

    downloadCalibration(calibration);
    expect(create).toHaveBeenCalledTimes(1);
    expect(blobs[0]?.type).toBe('application/json');
    expect(await blobs[0]?.text()).toBe(calibrationJson(calibration));
    expect(link).toMatchObject({ href: 'blob:test/1', download: 'calibration.json' });
    expect(append).toHaveBeenCalledWith(link);
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(link.remove).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:test/1');
  });
});
