import type { Detection, DetectorInput, DetectorRequest, DetectorResponse } from '@autoscore/vision';

// Detektor na zdjęciu do 1024 px liczy się w workerze ułamek sekundy. Dłużej znaczy zawieszony worker.
export const DETECT_TIMEOUT_MS = 10_000;

// Tyle z Workera, ile używa klient. Atrapa w testach spełnia ten sam typ.
export interface DetectorWorker {
  onmessage: ((event: MessageEvent<DetectorResponse>) => void) | null;
  postMessage(message: DetectorRequest): void;
  terminate(): void;
}

export interface DetectorClient {
  detect(input: DetectorInput): Promise<Detection>;
  dispose(): void;
}

interface Pending {
  resolve(detection: Detection): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export function createDetectorClient(worker: DetectorWorker, timeoutMs = DETECT_TIMEOUT_MS): DetectorClient {
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let disposed = false;

  worker.onmessage = (event) => {
    const response = event.data;
    const call = pending.get(response.id);
    if (call === undefined) {
      return;
    }
    pending.delete(response.id);
    clearTimeout(call.timer);
    if ('error' in response) {
      call.reject(new Error(response.error));
    } else {
      call.resolve(response.detection);
    }
  };

  return {
    detect({ before, after, calibration }) {
      if (disposed) {
        return Promise.reject(new Error('Detector client is disposed'));
      }
      const id = nextId;
      nextId += 1;
      return new Promise<Detection>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Detection ${id} timed out after ${timeoutMs} ms`));
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage({ id, before, after, calibration });
      });
    },
    dispose() {
      disposed = true;
      worker.terminate();
      for (const call of pending.values()) {
        clearTimeout(call.timer);
        call.reject(new Error('Detector client is disposed'));
      }
      pending.clear();
    },
  };
}
