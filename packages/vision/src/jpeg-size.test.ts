import { encode } from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { jpegSize } from './jpeg-size.js';

function jpeg(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4).fill(128);
  return new Uint8Array(encode({ data, width, height }, 80).data);
}

describe('jpegSize', () => {
  it('reads the size of a landscape JPEG', () => {
    expect(jpegSize(jpeg(30, 20))).toEqual({ width: 30, height: 20 });
  });

  it('reads the size of a portrait JPEG', () => {
    expect(jpegSize(jpeg(20, 30))).toEqual({ width: 20, height: 30 });
  });

  it('reads a minimal SOI plus SOF0 header', () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x04, 0x38, 0x07, 0x80, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(jpegSize(bytes)).toEqual({ width: 1920, height: 1080 });
  });

  it('rejects a PNG', () => {
    expect(() => jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toThrow(Error);
  });

  it('rejects a truncated JPEG', () => {
    const bytes = jpeg(30, 20);
    const sof = bytes.findIndex((value, index) => value === 0xff && bytes[index + 1] === 0xc0);
    expect(sof).toBeGreaterThan(0);
    expect(() => jpegSize(bytes.slice(0, sof + 6))).toThrow(Error);
    expect(() => jpegSize(bytes.slice(0, 3))).toThrow(Error);
  });
});
