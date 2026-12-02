import type { BoardDetection, LightingAssessment } from '@autoscore/vision';
import { analysisSize, handleBoardDetectRequest, type BoardDetectRequest, type BoardDetectResponse } from './board-detect-worker';

// Kalibracja w detection jest w pikselach pełnej klatki kamery (videoWidth × videoHeight).
export interface AutoDetection {
  readonly detection: BoardDetection;
  readonly lighting: LightingAssessment;
}

export interface BoardDetectionRunner {
  // null, gdy wideo nie ma jeszcze klatki.
  detect(video: HTMLVideoElement): Promise<AutoDetection | null>;
  dispose(): void;
}

// worker-bitmap: klatkę zmniejsza worker na OffscreenCanvas. worker-frame: zmniejsza główny wątek, worker tylko liczy.
export type DetectionPath = 'worker-bitmap' | 'worker-frame' | 'main-thread';

export interface DetectionGlobals {
  readonly Worker?: unknown;
  readonly createImageBitmap?: unknown;
  readonly OffscreenCanvas?: unknown;
}

export function chooseDetectionPath(globals: DetectionGlobals): DetectionPath {
  if (typeof globals.Worker !== 'function') {
    return 'main-thread';
  }
  return typeof globals.createImageBitmap === 'function' && typeof globals.OffscreenCanvas === 'function'
    ? 'worker-bitmap'
    : 'worker-frame';
}

interface Pending {
  resolve(result: AutoDetection): void;
  reject(error: Error): void;
}

export function createBoardDetectionRunner(globals: DetectionGlobals = globalThis): BoardDetectionRunner {
  const path = chooseDetectionPath(globals);
  // Vite rozpoznaje new URL(…, import.meta.url) i wydaje worker jako osobny plik.
  const worker = path === 'main-thread' ? null : new Worker(new URL('./board-detect-worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, Pending>();
  let canvas: HTMLCanvasElement | null = null;
  let nextId = 1;
  let disposed = false;

  function rejectAll(error: Error): void {
    for (const call of pending.values()) {
      call.reject(error);
    }
    pending.clear();
  }

  if (worker) {
    worker.onmessage = (event: MessageEvent<BoardDetectResponse>) => {
      const call = pending.get(event.data.id);
      pending.delete(event.data.id);
      settle(call, event.data);
    };
    worker.onerror = () => rejectAll(new Error('Board detection worker failed'));
  }

  // Ta sama kanwa dla każdej próbki, bo nowa co pół sekundy to zbędna praca dla GC.
  function readFrame(video: HTMLVideoElement): { width: number; height: number; data: ArrayBuffer } {
    const { width, height } = analysisSize(video.videoWidth, video.videoHeight);
    canvas ??= document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) {
      throw new Error('No 2D canvas context');
    }
    context.drawImage(video, 0, 0, width, height);
    return { width, height, data: context.getImageData(0, 0, width, height).data.buffer };
  }

  async function detect(video: HTMLVideoElement): Promise<AutoDetection | null> {
    if (disposed) {
      throw new Error('Board detection runner is disposed');
    }
    const imageWidth = video.videoWidth;
    const imageHeight = video.videoHeight;
    if (imageWidth === 0 || imageHeight === 0) {
      return null;
    }
    const id = nextId++;
    if (worker === null) {
      const response = handleBoardDetectRequest({ id, source: { kind: 'frame', ...readFrame(video) }, imageWidth, imageHeight });
      return new Promise((resolve, reject) => settle({ resolve, reject }, response));
    }
    let request: BoardDetectRequest;
    let transfer: Transferable[];
    if (path === 'worker-bitmap') {
      const bitmap = await createImageBitmap(video);
      request = { id, source: { kind: 'bitmap', bitmap }, imageWidth, imageHeight };
      transfer = [bitmap];
    } else {
      const frame = readFrame(video);
      request = { id, source: { kind: 'frame', ...frame }, imageWidth, imageHeight };
      transfer = [frame.data];
    }
    if (disposed) {
      throw new Error('Board detection runner is disposed');
    }
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage(request, transfer);
    });
  }

  return {
    detect,
    dispose() {
      disposed = true;
      worker?.terminate();
      rejectAll(new Error('Board detection runner is disposed'));
    },
  };
}

function settle(call: Pending | undefined, response: BoardDetectResponse): void {
  if (!call) {
    return;
  }
  if ('error' in response) {
    call.reject(new Error(response.error));
    return;
  }
  call.resolve({ detection: response.detection, lighting: response.lighting });
}
