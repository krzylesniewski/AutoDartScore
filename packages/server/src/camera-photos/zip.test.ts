import { describe, expect, it } from 'vitest';
import { unzip } from './test-unzip.js';
import { ZIP_MAX_ENTRIES, zipStream, type ZipEntry } from './zip.js';

async function collect(entries: Iterable<ZipEntry> | AsyncIterable<ZipEntry>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of zipStream(entries)) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const at = new Date('2026-12-01T18:30:13.000Z');

describe('zipStream', () => {
  it('writes an empty archive as a lone end record', async () => {
    const archive = await collect([]);
    expect(archive.byteLength).toBe(22);
    expect(unzip(archive)).toEqual([]);
  });

  it('stores the entries uncompressed with UTF-8 names, CRC and a DOS time', async () => {
    const photo = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const labels = new TextEncoder().encode('{"session":"łódź"}\n');
    async function* entries(): AsyncGenerator<ZipEntry> {
      // Wpisy przychodzą asynchronicznie, jak pliki czytane z dysku.
      await Promise.resolve();
      yield { name: 'phone-m1/t001-d0.jpg', modifiedAt: at, data: photo };
      yield { name: 'phone-m1/łódź.json', modifiedAt: at, data: labels };
    }
    const files = unzip(await collect(entries()));
    expect(files.map((file) => [file.name, Buffer.from(file.data).toString('hex'), file.method, file.flags])).toEqual([
      ['phone-m1/t001-d0.jpg', Buffer.from(photo).toString('hex'), 0, 0x0800],
      ['phone-m1/łódź.json', Buffer.from(labels).toString('hex'), 0, 0x0800],
    ]);
    expect(files[0]?.time).toBe((18 << 11) | (30 << 5) | 6);
    expect(files[0]?.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 1);
  });

  it('clamps a date before 1980 to the first DOS date', async () => {
    const [file] = unzip(await collect([{ name: 'a', modifiedAt: new Date('1970-01-01T00:00:00.000Z'), data: new Uint8Array() }]));
    expect(file?.date).toBe((1 << 5) | 1);
  });

  it(`refuses more than ${ZIP_MAX_ENTRIES} entries`, async () => {
    const empty = new Uint8Array();
    function* entries(): Generator<ZipEntry> {
      for (let i = 0; i <= ZIP_MAX_ENTRIES; i += 1) {
        yield { name: `${i}`, modifiedAt: at, data: empty };
      }
    }
    await expect(collect(entries())).rejects.toThrow(`ZIP cannot hold more than ${ZIP_MAX_ENTRIES} entries`);
  });
});
