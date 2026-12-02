import {
  handleDetectorRequest,
  type Detection,
  type Detector,
  type DetectorInput,
  type DetectorRequest,
  type DetectorResponse,
  type Frame,
} from '@autoscore/vision';
import type { DetectorWorker } from '../camera/detector-client';

export interface FakeDetectorWorker extends DetectorWorker {
  readonly requests: DetectorRequest[];
  terminated: boolean;
}

// Atrapa workera na prawdziwym protokole: odpowiedź składa handleDetectorRequest z podanym detektorem.
export function fakeDetectorWorker(detector: Detector): FakeDetectorWorker {
  const worker: FakeDetectorWorker = {
    onmessage: null,
    requests: [],
    terminated: false,
    postMessage(message: DetectorRequest) {
      worker.requests.push(message);
      void handleDetectorRequest(message, detector).then((response: DetectorResponse) => {
        worker.onmessage?.({ data: response } as MessageEvent<DetectorResponse>);
      });
    },
    terminate() {
      worker.terminated = true;
    },
  };
  return worker;
}

// Detektor z wynikami po kolei. Funkcja dostaje wejście i może rzucić albo zwrócić wynik.
export function stubDetector(
  results: (Detection | ((input: DetectorInput) => Promise<Detection>))[],
): Detector & { inputs: DetectorInput[] } {
  const inputs: DetectorInput[] = [];
  return {
    name: 'stub',
    inputs,
    detect(input) {
      inputs.push(input);
      const next = results.shift() ?? { kind: 'none' };
      return typeof next === 'function' ? next(input) : Promise.resolve(next);
    },
  };
}

export function rgbaFrame(width: number, height: number, value = 0, timestamp = 0): Frame {
  return { width, height, data: new Uint8Array(width * height * 4).fill(value), timestamp };
}
