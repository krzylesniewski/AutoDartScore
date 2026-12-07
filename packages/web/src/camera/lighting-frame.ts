import type { Frame } from '@autoscore/vision';
import { analysisSize } from './board-detect-worker';

// Zmniejszona klatka do oceny światła w trybie ręcznym, w tym samym rozmiarze co próbki automatu.
// null bez klatki albo bez kanwy: wtedy pozycja „Światło” się nie pokazuje.
export function readLightingFrame(video: HTMLVideoElement): Frame | null {
  if (video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }
  try {
    const { width, height } = analysisSize(video.videoWidth, video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      return null;
    }
    context.drawImage(video, 0, 0, width, height);
    return { width, height, data: new Uint8Array(context.getImageData(0, 0, width, height).data.buffer), timestamp: 0 };
  } catch {
    return null;
  }
}
