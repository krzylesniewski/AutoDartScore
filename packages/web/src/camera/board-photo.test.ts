import type { BoardCrop } from '@autoscore/vision';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOARD_PHOTO_QUALITY, captureBoardShot, sampleWatchFrame } from './board-photo';

const crop: BoardCrop = {
  x: 586,
  y: 166,
  width: 748,
  height: 748,
  outputWidth: 748,
  outputHeight: 748,
  calibration: {
    imageWidth: 748,
    imageHeight: 748,
    points: [
      { x: 321, y: 38 },
      { x: 710, y: 321 },
      { x: 427, y: 710 },
      { x: 38, y: 427 },
    ],
  },
};

const getContext = HTMLCanvasElement.prototype.getContext;
const toBlob = HTMLCanvasElement.prototype.toBlob;
let drawImage: ReturnType<typeof vi.fn>;
let getImageData: ReturnType<typeof vi.fn>;
let contextOptions: unknown;

beforeEach(() => {
  drawImage = vi.fn();
  getImageData = vi.fn((_x: number, _y: number, width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4).fill(7),
  }));
  HTMLCanvasElement.prototype.getContext = function (_id: string, options?: unknown) {
    contextOptions = options;
    return { drawImage, getImageData } as unknown as CanvasRenderingContext2D;
  } as typeof getContext;
});

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = getContext;
  HTMLCanvasElement.prototype.toBlob = toBlob;
});

describe('captureBoardShot', () => {
  it('draws the crop once and returns its RGBA frame and JPEG base64 without a data URL prefix', async () => {
    let size: number[] = [];
    let type: string | undefined;
    let quality: unknown;
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, callback: BlobCallback, mime?: string, q?: unknown) {
      size = [this.width, this.height];
      type = mime;
      quality = q;
      callback(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }));
    };
    const video = document.createElement('video');

    const shot = await captureBoardShot(video, crop, 900);
    expect(shot.image).toBe('/9j/2Q==');
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(drawImage).toHaveBeenCalledWith(video, 586, 166, 748, 748, 0, 0, 748, 748);
    expect(getImageData).toHaveBeenCalledWith(0, 0, 748, 748);
    expect(shot.frame).toMatchObject({ width: 748, height: 748, timestamp: 900 });
    expect(shot.frame?.data).toBeInstanceOf(Uint8Array);
    expect(shot.frame?.data.length).toBe(748 * 748 * 4);
    expect(size).toEqual([748, 748]);
    expect(type).toBe('image/jpeg');
    expect(quality).toBe(BOARD_PHOTO_QUALITY);
    expect(BOARD_PHOTO_QUALITY).toBe(0.9);
  });

  it('keeps the frame when the browser cannot encode the photo', async () => {
    HTMLCanvasElement.prototype.toBlob = function (callback: BlobCallback) {
      callback(null);
    };
    const shot = await captureBoardShot(document.createElement('video'), crop, 0);
    expect(shot.image).toBeNull();
    expect(shot.frame?.width).toBe(748);
  });

  it('keeps the photo when the pixels cannot be read', async () => {
    getImageData.mockImplementation(() => {
      throw new DOMException('Tainted canvas', 'SecurityError');
    });
    HTMLCanvasElement.prototype.toBlob = function (callback: BlobCallback) {
      callback(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }));
    };
    expect(await captureBoardShot(document.createElement('video'), crop, 0)).toEqual({ frame: null, image: '/9j/2Q==' });
  });

  it('gives neither without a 2D context', async () => {
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof getContext;
    expect(await captureBoardShot(document.createElement('video'), crop, 0)).toEqual({ frame: null, image: null });
  });
});

describe('sampleWatchFrame', () => {
  it('draws the same crop at 320×180 and returns a frame on the image buffer', () => {
    const video = document.createElement('video');
    const canvas = document.createElement('canvas');
    const frame = sampleWatchFrame(video, crop, canvas, 1250);
    expect(drawImage).toHaveBeenCalledWith(video, 586, 166, 748, 748, 0, 0, 320, 180);
    expect(getImageData).toHaveBeenCalledWith(0, 0, 320, 180);
    expect([canvas.width, canvas.height]).toEqual([320, 180]);
    expect(contextOptions).toEqual({ willReadFrequently: true });
    expect(frame.width).toBe(320);
    expect(frame.height).toBe(180);
    expect(frame.timestamp).toBe(1250);
    expect(frame.data).toBeInstanceOf(Uint8Array);
    expect(frame.data).not.toBeInstanceOf(Uint8ClampedArray);
    expect(frame.data.length).toBe(320 * 180 * 4);
    expect(frame.data[0]).toBe(7);
  });

  it('throws without a 2D context', () => {
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof getContext;
    expect(() => sampleWatchFrame(document.createElement('video'), crop, document.createElement('canvas'), 0)).toThrow(
      'No 2D canvas context',
    );
  });
});
