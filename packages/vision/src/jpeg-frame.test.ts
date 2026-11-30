import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encode } from 'jpeg-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readJpegFrame } from './jpeg-frame.js';

const WIDTH = 64;
const HEIGHT = 48;

let dir: string;
let jpegPath: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'autoscore-'));
  const rgba = Buffer.alloc(WIDTH * HEIGHT * 4);
  for (let pixel = 0; pixel < WIDTH * HEIGHT; pixel += 1) {
    rgba[pixel * 4] = 200;
    rgba[pixel * 4 + 1] = 128;
    rgba[pixel * 4 + 2] = 40;
    // jpeg-js pomija kanał alfa przy kodowaniu, więc ta wartość nie może wrócić po dekodowaniu.
    rgba[pixel * 4 + 3] = 10;
  }
  jpegPath = join(dir, 'frame.jpg');
  await writeFile(jpegPath, encode({ width: WIDTH, height: HEIGHT, data: rgba }, 90).data);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('readJpegFrame', () => {
  it('decodes a JPEG to an RGBA frame', async () => {
    const frame = await readJpegFrame(jpegPath);
    expect(frame.width).toBe(WIDTH);
    expect(frame.height).toBe(HEIGHT);
    expect(frame.data).toBeInstanceOf(Uint8Array);
    expect(frame.data.length).toBe(WIDTH * HEIGHT * 4);
    expect(frame.timestamp).toBe(0);
    expect(frame.data[0]).toBeGreaterThan(180);
    expect(frame.data[1]).toBeGreaterThan(110);
    expect(frame.data[1]).toBeLessThan(146);
    expect(frame.data[2]).toBeLessThan(70);
    for (let i = 3; i < frame.data.length; i += 4) {
      expect(frame.data[i]).toBe(255);
    }
  });

  it('keeps the given timestamp', async () => {
    expect((await readJpegFrame(jpegPath, 5423)).timestamp).toBe(5423);
  });

  it('rejects a file that is not a JPEG with its path', async () => {
    const file = join(dir, 'not-a-jpeg.jpg');
    await writeFile(file, 'not a jpeg');
    await expect(readJpegFrame(file)).rejects.toThrow(`Cannot read JPEG ${file}: `);
  });

  it('rejects a missing file with its path', async () => {
    const file = join(dir, 'missing.jpg');
    await expect(readJpegFrame(file)).rejects.toThrow(`Cannot read JPEG ${file}: `);
  });
});
