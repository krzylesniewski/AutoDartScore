import { describe, expect, it } from 'vitest';
import { WATCH_FRAME_HEIGHT, WATCH_FRAME_WIDTH, createDartWatcher } from './dart-watcher.js';
import type { DartWatcher, WatchEvent } from './dart-watcher.js';
import type { Frame } from './frame.js';

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly value: number;
}

const BOARD = 128;
const STEP = 250;

// Lotka 24×8 px na granicy dwóch komórek analizy (co 20 px), więc zmienia dwie komórki.
function dartAt(x: number, y: number): Rect {
  return { x, y, width: 24, height: 8, value: 20 };
}

const DART_1 = dartAt(100, 50);
const DART_2 = dartAt(180, 90);
const DART_3 = dartAt(220, 130);
const DART_4 = dartAt(60, 130);

// Ręka zasłania dużą część kadru i przesuwa się w każdej klatce, więc kolejne klatki się różnią.
function handAt(step: number): Rect {
  return { x: 20 + (step % 5) * 20, y: 10, width: 160, height: 140, value: 230 };
}

function frame(
  timestamp: number,
  rects: readonly Rect[] = [],
  base = BOARD,
  width = WATCH_FRAME_WIDTH,
  height = WATCH_FRAME_HEIGHT,
): Frame {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data.set([base, base, base, 255], i * 4);
  }
  for (const rect of rects) {
    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
      for (let x = rect.x; x < rect.x + rect.width; x += 1) {
        data.set([rect.value, rect.value, rect.value, 255], (y * width + x) * 4);
      }
    }
  }
  return { width, height, data, timestamp };
}

class Scene {
  readonly watcher: DartWatcher;
  time = 0;
  rects: Rect[] = [];
  base = BOARD;
  readonly events: (WatchEvent & { at: number })[] = [];

  constructor(watcher: DartWatcher = createDartWatcher()) {
    this.watcher = watcher;
  }

  // Jedna klatka co 250 ms, jak próbkowanie na telefonie.
  tick(extra: readonly Rect[] = []): WatchEvent | null {
    const event = this.watcher.push(frame(this.time, [...this.rects, ...extra], this.base));
    if (event !== null) {
      this.events.push({ ...event, at: this.time });
    }
    this.time += STEP;
    return event;
  }

  wait(ms: number): void {
    const end = this.time + ms;
    while (this.time < end) {
      this.tick();
    }
  }

  hand(ms: number): void {
    const end = this.time + ms;
    for (let step = 0; this.time < end; step += 1) {
      this.tick([handAt(step)]);
    }
  }

  kinds(): string[] {
    return this.events.map((event) => (event.kind === 'dart' ? `dart ${event.dart}` : event.kind));
  }
}

function started(): Scene {
  const scene = new Scene();
  scene.wait(1000);
  expect(scene.kinds()).toEqual(['start']);
  return scene;
}

describe('createDartWatcher', () => {
  it('uses the analysis size of the baseline', () => {
    expect([WATCH_FRAME_WIDTH, WATCH_FRAME_HEIGHT]).toEqual([320, 180]);
  });

  it('makes the first still frame the reference and emits start after stillMs', () => {
    const scene = new Scene();
    expect(scene.tick()).toBeNull();
    expect(scene.tick()).toBeNull();
    expect(scene.tick()).toBeNull();
    const event = scene.tick();
    expect(event?.kind).toBe('start');
    expect(event?.frame.timestamp).toBe(750);
    scene.wait(2000);
    expect(scene.kinds()).toEqual(['start']);
  });

  it('numbers darts 1, 2 and 3, each once the image is still for stillMs', () => {
    const scene = started();
    for (const dart of [DART_1, DART_2, DART_3]) {
      scene.rects.push(dart);
      const landed = scene.time;
      scene.wait(2000);
      expect(scene.events.at(-1)?.at).toBe(landed + 750);
    }
    expect(scene.kinds()).toEqual(['start', 'dart 1', 'dart 2', 'dart 3']);
  });

  it('emits nothing before stillMs and nothing while the motion continues', () => {
    const scene = started();
    scene.rects.push(DART_1);
    scene.tick();
    scene.tick();
    expect(scene.kinds()).toEqual(['start']);
    // Epizod ruchu od wbicia lotki do odejścia ręki trwa 1000 ms, mniej niż removalMs.
    scene.hand(500);
    expect(scene.kinds()).toEqual(['start']);
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start', 'dart 1']);
  });

  it('reads a quick pull of darts that were in the board at the start as a dart, not as a removal', () => {
    const scene = new Scene();
    scene.rects.push(DART_1, DART_2);
    scene.wait(1000);
    scene.hand(500);
    scene.rects = [];
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start', 'dart 1']);
  });

  it('ignores a short hand pass that leaves the board unchanged', () => {
    const scene = started();
    scene.hand(750);
    scene.wait(2000);
    expect(scene.kinds()).toEqual(['start']);
  });

  it('ignores a 4th dart but still moves the reference', () => {
    const scene = started();
    for (const dart of [DART_1, DART_2, DART_3, DART_4]) {
      scene.rects.push(dart);
      scene.wait(1000);
    }
    expect(scene.kinds()).toEqual(['start', 'dart 1', 'dart 2', 'dart 3']);
    scene.hand(500);
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start', 'dart 1', 'dart 2', 'dart 3']);
  });

  it('treats a hand in front of the board for at least removalMs as a removal and restarts the count', () => {
    const scene = started();
    scene.rects.push(DART_1);
    scene.wait(1000);
    scene.rects.push(DART_2);
    scene.wait(1000);
    scene.hand(1750);
    scene.rects = [];
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start', 'dart 1', 'dart 2', 'cleared']);
    scene.rects.push(DART_3);
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start', 'dart 1', 'dart 2', 'cleared', 'dart 1']);
  });

  it('turns an exposure shift silently into the reference and detects the next dart against it', () => {
    const scene = started();
    scene.base = BOARD + 40;
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start']);
    scene.rects.push(DART_1);
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start', 'dart 1']);
  });

  it('ignores a change too small to cover two analysis cells', () => {
    const scene = started();
    scene.rects.push({ x: 102, y: 42, width: 8, height: 8, value: 20 });
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start']);
  });

  it('takes the thresholds and times from the options', () => {
    const scene = new Scene(createDartWatcher({ stillMs: 250, removalMs: 500 }));
    scene.tick();
    expect(scene.tick()?.kind).toBe('start');
    scene.rects.push(DART_1);
    scene.wait(500);
    scene.hand(750);
    scene.rects = [];
    scene.wait(500);
    expect(scene.kinds()).toEqual(['start', 'dart 1', 'cleared']);
  });

  it('starts over after reset', () => {
    const scene = started();
    scene.rects.push(DART_1);
    scene.wait(1000);
    scene.watcher.reset();
    scene.wait(1000);
    scene.rects.push(DART_2);
    scene.wait(1000);
    expect(scene.kinds()).toEqual(['start', 'dart 1', 'start', 'dart 1']);
  });

  it('throws on a frame size change without reset and accepts it after reset', () => {
    const watcher = createDartWatcher();
    watcher.push(frame(0));
    expect(() => watcher.push(frame(250, [], BOARD, 640, 360))).toThrow('Frame size changed');
    watcher.reset();
    expect(watcher.push(frame(500, [], BOARD, 640, 360))).toBeNull();
  });
});
