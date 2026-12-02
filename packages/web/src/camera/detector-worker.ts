import DetectorWorker from '@autoscore/vision/detector-worker?worker';
import { createDetectorClient, type DetectorClient } from './detector-client';

// Jedyne miejsce z prawdziwym workerem. Vite wydaje go jako osobny plik. Testy podmieniają ten moduł przez vi.mock.
export function createWorkerDetectorClient(): DetectorClient {
  return createDetectorClient(new DetectorWorker());
}
