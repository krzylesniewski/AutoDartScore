import { WATCH_FRAME_HEIGHT, WATCH_FRAME_WIDTH, type BoardCrop, type Frame } from '@autoscore/vision';

export const BOARD_PHOTO_QUALITY = 0.9;

// Jedno ujęcie wycinka: klatka RGBA dla detektora i JPEG z tej samej kanwy. null tam, gdzie przeglądarka zawiodła.
export interface BoardShot {
  readonly frame: Frame | null;
  readonly image: string | null; // base64 bez prefiksu data URL, jak UploadCameraPhotoRequest.image
}

// Wycinek tarczy z pełnej klatki kamery (videoWidth × videoHeight), bo w tej przestrzeni jest kalibracja.
// Detektor dostaje dokładnie te piksele, które idą na serwer, więc czubek wypada w pikselach zdjęcia.
export async function captureBoardShot(video: HTMLVideoElement, crop: BoardCrop, timestamp: number): Promise<BoardShot> {
  const canvas = document.createElement('canvas');
  canvas.width = crop.outputWidth;
  canvas.height = crop.outputHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    return { frame: null, image: null };
  }
  context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.outputWidth, crop.outputHeight);
  let frame: Frame | null;
  try {
    const data = context.getImageData(0, 0, crop.outputWidth, crop.outputHeight);
    frame = { width: data.width, height: data.height, data: new Uint8Array(data.data.buffer), timestamp };
  } catch {
    frame = null;
  }
  const image = await encodeJpeg(canvas).catch(() => null);
  return { frame, image };
}

function encodeJpeg(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('The photo could not be encoded'));
          return;
        }
        blob.arrayBuffer().then((buffer) => resolve(toBase64(new Uint8Array(buffer))), reject);
      },
      'image/jpeg',
      BOARD_PHOTO_QUALITY,
    );
  });
}

export function jpegBlob(base64: string): Blob {
  return new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], { type: 'image/jpeg' });
}

// Mała klatka analizy z tego samego wycinka. Canvas podaje wywołujący, żeby nie tworzyć nowego 4 razy na sekundę.
export function sampleWatchFrame(video: HTMLVideoElement, crop: BoardCrop, canvas: HTMLCanvasElement, timestamp: number): Frame {
  canvas.width = WATCH_FRAME_WIDTH;
  canvas.height = WATCH_FRAME_HEIGHT;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) {
    throw new Error('No 2D canvas context');
  }
  context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, WATCH_FRAME_WIDTH, WATCH_FRAME_HEIGHT);
  const image = context.getImageData(0, 0, WATCH_FRAME_WIDTH, WATCH_FRAME_HEIGHT);
  // ImageData.data to Uint8ClampedArray, a Frame.data to Uint8Array na tym samym buforze, bez kopiowania.
  return { width: image.width, height: image.height, data: new Uint8Array(image.data.buffer), timestamp };
}

// btoa przyjmuje tylko tekst binarny. Kawałki po 32 KB, bo String.fromCharCode z całym zdjęciem przekroczyłby limit argumentów.
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}
