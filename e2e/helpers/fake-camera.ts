import type { BrowserContext, Page } from '@playwright/test';
import type { BoardFrame } from './board-frames';

declare global {
  interface Window {
    autoscoreShowFrame?: (frame: BoardFrame) => void;
  }
}

interface FakeCameraOptions {
  readonly width: number;
  readonly height: number;
  readonly redrawMs: number;
}

const OPTIONS: FakeCameraOptions = { width: 960, height: 540, redrawMs: 100 };

// Działa w przeglądarce telefonu, więc korzysta tylko z argumentu i API strony.
function installFakeCamera({ width, height, redrawMs }: FakeCameraOptions): void {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('No 2d context for the fake camera');
  }
  let image = context.createImageData(width, height);

  // Wideo podpięte później też dostaje klatki. Te same piksele nie są dla obserwatora zmianą.
  setInterval(() => context.putImageData(image, 0, 0), redrawMs);

  window.autoscoreShowFrame = (frame) => {
    const bytes = Uint8ClampedArray.from(atob(frame.base64), (char) => char.charCodeAt(0));
    image = new ImageData(bytes, frame.width, frame.height);
    context.putImageData(image, 0, 0);
  };

  // Aplikacja zatrzymuje strumień przy powrocie do pierwszego kroku i przy zmianie aparatu, więc każde wywołanie dostaje nowy.
  const mediaDevices = {
    getUserMedia: () => Promise.resolve(canvas.captureStream()),
    enumerateDevices: () => Promise.resolve([]),
  };
  // mediaDevices to getter na prototypie Navigator, więc zwykłe przypisanie nic nie zmienia.
  Object.defineProperty(navigator, 'mediaDevices', { value: mediaDevices, configurable: true });
}

export async function useFakeCamera(context: BrowserContext): Promise<void> {
  await context.addInitScript(installFakeCamera, OPTIONS);
}

export async function showFrame(page: Page, frame: BoardFrame): Promise<void> {
  await page.evaluate((shown) => {
    if (window.autoscoreShowFrame === undefined) {
      throw new Error('Fake camera is not installed');
    }
    window.autoscoreShowFrame(shown);
  }, frame);
}
