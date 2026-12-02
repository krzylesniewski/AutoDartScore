import type { CameraCalibration } from '@autoscore/schema';
import type { Detection, Detector } from './detector.js';
import { FRAME_BYTES_PER_PIXEL, type Frame } from './frame.js';
import { tipDetector } from './tip-detector.js';

// Wiadomość do workera detekcji. id wraca w odpowiedzi, żeby dopasować ją do żądania.
export interface DetectorRequest {
  readonly id: number;
  readonly before: Frame;
  readonly after: Frame;
  readonly calibration: CameraCalibration | null;
}

export type DetectorResponse = { readonly id: number; readonly detection: Detection } | { readonly id: number; readonly error: string };

// Tyle z globalnego self workera, ile potrzebuje protokół. Fałszywy zakres w testach spełnia ten sam typ.
export interface DetectorWorkerScope {
  addEventListener(type: 'message', listener: (event: { readonly data: DetectorRequest }) => void): void;
  postMessage(message: DetectorResponse): void;
}

// Nigdy nie odrzuca: błąd detektora albo zła klatka wraca jako { id, error }.
export async function handleDetectorRequest(request: DetectorRequest, detector: Detector = tipDetector): Promise<DetectorResponse> {
  const { id } = request;
  try {
    assertFrameData(request.before, 'before');
    assertFrameData(request.after, 'after');
    const detection = await detector.detect({ before: request.before, after: request.after, calibration: request.calibration });
    return { id, detection };
  } catch (error) {
    return { id, error: errorMessage(error) };
  }
}

export function attachDetectorWorker(scope: DetectorWorkerScope, detector: Detector = tipDetector): void {
  scope.addEventListener('message', (event) => {
    void handleDetectorRequest(event.data, detector).then((response) => {
      try {
        scope.postMessage(response);
      } catch (error) {
        // Np. wynik, którego nie da się sklonować. Wywołujący i tak dostaje odpowiedź z tym samym id.
        scope.postMessage({ id: response.id, error: errorMessage(error) });
      }
    });
  });
}

function assertFrameData(frame: Frame, label: string): void {
  const expected = frame.width * frame.height * FRAME_BYTES_PER_PIXEL;
  if (!(frame.data instanceof Uint8Array) || frame.data.length !== expected) {
    throw new Error(`Frame ${label} ${frame.width}x${frame.height} needs ${expected} bytes of RGBA data`);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
