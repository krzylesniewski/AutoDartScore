import {
  assessLighting,
  BOARD_DETECT_MAX_SIDE,
  detectBoard,
  scaleCalibration,
  type BoardDetection,
  type Frame,
  type LightingAssessment,
} from '@autoscore/vision';

// Klatka z kamery: ImageBitmap, gdy worker ma OffscreenCanvas, albo zmniejszony bufor RGBA z kanwy w głównym wątku.
export type BoardDetectSource =
  | { readonly kind: 'bitmap'; readonly bitmap: ImageBitmap }
  | { readonly kind: 'frame'; readonly width: number; readonly height: number; readonly data: ArrayBuffer };

export interface BoardDetectRequest {
  readonly id: number;
  readonly source: BoardDetectSource;
  // Pełna klatka kamery (videoWidth × videoHeight). W tym rozmiarze wraca kalibracja.
  readonly imageWidth: number;
  readonly imageHeight: number;
}

export type BoardDetectResponse =
  | { readonly id: number; readonly detection: BoardDetection; readonly lighting: LightingAssessment }
  | { readonly id: number; readonly error: string };

// Rozmiar analizy: dłuższy bok najwyżej BOARD_DETECT_MAX_SIDE, bez powiększania.
export function analysisSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, BOARD_DETECT_MAX_SIDE / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function handleBoardDetectRequest(request: BoardDetectRequest): BoardDetectResponse {
  try {
    const frame = frameOf(request.source);
    const detection = detectBoard(frame);
    const lighting = assessLighting(frame, detection.status === 'found' ? detection.calibration : null);
    if (detection.status !== 'found') {
      return { id: request.id, detection, lighting };
    }
    const calibration = scaleCalibration(detection.calibration, request.imageWidth, request.imageHeight);
    return { id: request.id, detection: { ...detection, calibration }, lighting };
  } catch (error) {
    return { id: request.id, error: error instanceof Error ? error.message : String(error) };
  }
}

function frameOf(source: BoardDetectSource): Frame {
  if (source.kind === 'frame') {
    return { width: source.width, height: source.height, data: new Uint8Array(source.data), timestamp: 0 };
  }
  const { bitmap } = source;
  const { width, height } = analysisSize(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('No 2D context on OffscreenCanvas');
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const image = context.getImageData(0, 0, width, height);
  return { width, height, data: new Uint8Array(image.data.buffer), timestamp: 0 };
}

// tsconfig ma tylko bibliotekę DOM, a WebWorker się z nią gryzie. Wystarczą te dwa pola zasięgu workera.
interface WorkerScope {
  onmessage: ((event: MessageEvent<BoardDetectRequest>) => void) | null;
  postMessage(message: BoardDetectResponse): void;
}

// Ten moduł importuje też główny wątek (ścieżka bez Workera), więc nasłuch rusza tylko w workerze.
if ('WorkerGlobalScope' in globalThis) {
  const scope = globalThis as unknown as WorkerScope;
  scope.onmessage = (event: MessageEvent<BoardDetectRequest>) => {
    scope.postMessage(handleBoardDetectRequest(event.data));
  };
}
