import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BoardDetectRequest, BoardDetectResponse } from './board-detect-worker';
import { chooseDetectionPath, createBoardDetectionRunner } from './board-detection-runner';

describe('chooseDetectionPath', () => {
  const fn = () => undefined;

  it('lets the worker draw an ImageBitmap when it has OffscreenCanvas', () => {
    expect(chooseDetectionPath({ Worker: fn, createImageBitmap: fn, OffscreenCanvas: fn })).toBe('worker-bitmap');
  });

  it('downscales on the main thread when createImageBitmap or OffscreenCanvas is missing', () => {
    expect(chooseDetectionPath({ Worker: fn, OffscreenCanvas: fn })).toBe('worker-frame');
    expect(chooseDetectionPath({ Worker: fn, createImageBitmap: fn })).toBe('worker-frame');
  });

  it('runs on the main thread without Worker', () => {
    expect(chooseDetectionPath({ createImageBitmap: fn, OffscreenCanvas: fn })).toBe('main-thread');
    expect(chooseDetectionPath({})).toBe('main-thread');
  });
});

class FakeWorker {
  static last: FakeWorker | null = null;
  readonly url: URL;
  readonly options: WorkerOptions;
  readonly posted: { message: BoardDetectRequest; transfer: Transferable[] }[] = [];
  readonly terminate = vi.fn();
  onmessage: ((event: { data: BoardDetectResponse }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: URL, options: WorkerOptions) {
    this.url = url;
    this.options = options;
    FakeWorker.last = this;
  }

  postMessage(message: BoardDetectRequest, transfer: Transferable[]): void {
    this.posted.push({ message, transfer });
  }

  reply(response: BoardDetectResponse): void {
    this.onmessage?.({ data: response });
  }
}

const LIGHTING = { status: 'ok', meanLuminance: 120, clippedFraction: 0 } as const;

function video(width: number, height: number): HTMLVideoElement {
  return { videoWidth: width, videoHeight: height } as HTMLVideoElement;
}

function workerOf(): FakeWorker {
  if (FakeWorker.last === null) {
    throw new Error('No worker');
  }
  return FakeWorker.last;
}

describe('createBoardDetectionRunner on the bitmap path', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    FakeWorker.last = null;
  });

  function install() {
    const bitmap = { width: 1920, height: 1080, close: vi.fn() };
    const createImageBitmap = vi.fn(() => Promise.resolve(bitmap));
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    vi.stubGlobal('OffscreenCanvas', class {});
    return { bitmap, createImageBitmap };
  }

  it('starts a module worker from board-detect-worker.ts', () => {
    install();
    createBoardDetectionRunner();
    expect(workerOf().url.pathname).toMatch(/board-detect-worker\.ts$/);
    expect(workerOf().options).toEqual({ type: 'module' });
  });

  it('transfers the bitmap with the full frame size and resolves with the reply', async () => {
    const { bitmap } = install();
    const runner = createBoardDetectionRunner();
    const pending = runner.detect(video(1920, 1080));
    await vi.waitFor(() => expect(workerOf().posted).toHaveLength(1));
    const [{ message, transfer }] = workerOf().posted as [{ message: BoardDetectRequest; transfer: Transferable[] }];
    expect(message).toEqual({ id: 1, source: { kind: 'bitmap', bitmap }, imageWidth: 1920, imageHeight: 1080 });
    expect(transfer).toEqual([bitmap]);
    workerOf().reply({ id: 1, detection: { status: 'not_found', reason: 'no_board' }, lighting: LIGHTING });
    await expect(pending).resolves.toEqual({ detection: { status: 'not_found', reason: 'no_board' }, lighting: LIGHTING });
  });

  it('rejects on an error reply', async () => {
    install();
    const runner = createBoardDetectionRunner();
    const pending = runner.detect(video(1920, 1080));
    await vi.waitFor(() => expect(workerOf().posted).toHaveLength(1));
    workerOf().reply({ id: 1, error: 'Boom' });
    await expect(pending).rejects.toThrow('Boom');
  });

  it('resolves null without a frame and does not post anything', async () => {
    const { createImageBitmap } = install();
    const runner = createBoardDetectionRunner();
    await expect(runner.detect(video(0, 0))).resolves.toBeNull();
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(workerOf().posted).toHaveLength(0);
  });

  it('terminates the worker and rejects pending calls on dispose', async () => {
    install();
    const runner = createBoardDetectionRunner();
    const pending = runner.detect(video(1920, 1080));
    await vi.waitFor(() => expect(workerOf().posted).toHaveLength(1));
    runner.dispose();
    expect(workerOf().terminate).toHaveBeenCalled();
    await expect(pending).rejects.toThrow('disposed');
    await expect(runner.detect(video(1920, 1080))).rejects.toThrow('disposed');
  });
});
