// Rozmiar z pierwszego znacznika SOF. Orientację z EXIF celowo pomijamy, tak jak jpeg-js w narzędziach zestawu testowego.
export function jpegSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('Not a JPEG file');
  }
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      throw new Error('Invalid JPEG marker');
    }
    // Przed znacznikiem może stać dowolnie wiele bajtów wypełnienia 0xFF.
    while (bytes[offset] === 0xff) {
      offset += 1;
    }
    const marker = bytes[offset];
    if (marker === undefined) {
      break;
    }
    offset += 1;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) {
      throw new Error('JPEG has no frame header');
    }
    const length = readUint16(bytes, offset);
    if (length < 2 || offset + length > bytes.length) {
      break;
    }
    if (isStartOfFrame(marker)) {
      if (length < 7) {
        break;
      }
      const height = readUint16(bytes, offset + 3);
      const width = readUint16(bytes, offset + 5);
      if (width === 0 || height === 0) {
        throw new Error('JPEG has no image size');
      }
      return { width, height };
    }
    offset += length;
  }
  throw new Error('JPEG is truncated');
}

// SOF0–SOF15 bez DHT (C4), JPG (C8) i DAC (CC), które mają numery z tego samego zakresu.
function isStartOfFrame(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

function readUint16(bytes: Uint8Array, offset: number): number {
  const high = bytes[offset];
  const low = bytes[offset + 1];
  if (high === undefined || low === undefined) {
    throw new Error('JPEG is truncated');
  }
  return (high << 8) | low;
}
