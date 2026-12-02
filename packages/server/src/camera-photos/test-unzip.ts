import { crc32 } from 'node:zlib';

export interface UnzippedEntry {
  readonly name: string;
  readonly data: Uint8Array;
  readonly flags: number;
  readonly method: number;
  readonly time: number;
  readonly date: number;
}

// Czytnik tylko dla testów: idzie od katalogu centralnego, jak prawdziwe programy, i sprawdza CRC każdego wpisu.
export function unzip(archive: Uint8Array): UnzippedEntry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const end = archive.byteLength - 22;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) {
    throw new Error('No end of central directory record');
  }
  const count = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true);
  let at = view.getUint32(end + 16, true);
  if (at + centralSize !== end) {
    throw new Error('Central directory does not end at the end record');
  }
  const entries: UnzippedEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) {
      throw new Error(`Bad central header ${i}`);
    }
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const time = view.getUint16(at + 12, true);
    const date = view.getUint16(at + 14, true);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(archive.subarray(at + 46, at + 46 + nameLength));
    if (view.getUint32(local, true) !== 0x04034b50) {
      throw new Error(`Bad local header for ${name}`);
    }
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = archive.slice(start, start + size);
    if (crc32(data) !== crc) {
      throw new Error(`CRC mismatch for ${name}`);
    }
    entries.push({ name, data, flags, method, time, date });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
