import { crc32 } from 'node:zlib';

export interface ZipEntry {
  readonly name: string;
  readonly modifiedAt: Date;
  readonly data: Uint8Array;
}

// Klasyczny ZIP bez ZIP64, więc liczba wpisów i przesunięcia mają limity formatu.
export const ZIP_MAX_ENTRIES = 0xffff;
export const ZIP_MAX_BYTES = 0xffffffff;

const STORED = 0;
const UTF8_NAMES = 1 << 11;
const VERSION = 20;

// Metoda stored (bez kompresji), bo JPEG się nie kurczy. Wpisy przychodzą po jednym, więc w pamięci jest naraz jeden plik.
export async function* zipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): AsyncGenerator<Uint8Array> {
  const central: Uint8Array[] = [];
  let offset = 0;
  let count = 0;
  for await (const entry of entries) {
    if (count >= ZIP_MAX_ENTRIES) {
      throw new Error(`ZIP cannot hold more than ${ZIP_MAX_ENTRIES} entries`);
    }
    const name = new TextEncoder().encode(entry.name);
    const crc = crc32(entry.data);
    const { time, date } = dosDateTime(entry.modifiedAt);
    if (offset + 30 + name.length + entry.data.length > ZIP_MAX_BYTES) {
      throw new Error('ZIP cannot be larger than 4 GiB');
    }

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, VERSION, true);
    local.setUint16(6, UTF8_NAMES, true);
    local.setUint16(8, STORED, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);

    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true);
    header.setUint16(4, VERSION, true);
    header.setUint16(6, VERSION, true);
    header.setUint16(8, UTF8_NAMES, true);
    header.setUint16(10, STORED, true);
    header.setUint16(12, time, true);
    header.setUint16(14, date, true);
    header.setUint32(16, crc, true);
    header.setUint32(20, entry.data.length, true);
    header.setUint32(24, entry.data.length, true);
    header.setUint16(28, name.length, true);
    header.setUint32(42, offset, true);
    central.push(new Uint8Array(header.buffer), name);

    yield new Uint8Array(local.buffer);
    yield name;
    yield entry.data;
    offset += 30 + name.length + entry.data.length;
    count += 1;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  if (offset + centralSize + 22 > ZIP_MAX_BYTES) {
    throw new Error('ZIP cannot be larger than 4 GiB');
  }
  yield* central;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, count, true);
  end.setUint16(10, count, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  yield new Uint8Array(end.buffer);
}

// Czas DOS w UTC, żeby archiwum wyglądało tak samo na każdym serwerze. Format nie zna dat przed 1980.
function dosDateTime(at: Date): { time: number; date: number } {
  const year = Math.min(Math.max(at.getUTCFullYear(), 1980), 2107);
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}
