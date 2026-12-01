import {
  ANALYSIS_HEIGHT,
  ANALYSIS_WIDTH,
  GLOBAL_SPREAD,
  LARGE_CHANGE,
  MIN_ACTIVE_CELLS,
  MIN_EVENT_CHANGE,
  measureChange,
} from './baseline-detector.js';
import type { Frame } from './frame.js';

// Klatki analizy to wycinek tarczy przeskalowany do rozmiaru analizy baseline, więc measureChange nie skaluje ich drugi raz.
export const WATCH_FRAME_WIDTH = ANALYSIS_WIDTH;
export const WATCH_FRAME_HEIGHT = ANALYSIS_HEIGHT;

export interface DartWatcherOptions {
  readonly minEventChange?: number;
  readonly largeChange?: number;
  readonly globalSpread?: number;
  readonly minActiveCells?: number;
  readonly stillMs?: number; // tyle ms bez ruchu, żeby obraz uznać za stały
  readonly removalMs?: number; // tyle ms ruchu (ręka przed tarczą) oznacza wyjmowanie lotek
}

// frame to stała klatka, po której przyszło zdarzenie. landedAfter to czas ostatniej klatki przed ruchem,
// czyli lotka wbiła się później.
export type WatchEvent =
  | { readonly kind: 'cleared'; readonly frame: Frame }
  | { readonly kind: 'dart'; readonly dart: 1 | 2 | 3; readonly frame: Frame; readonly landedAfter: number };

export interface DartWatcher {
  push(frame: Frame): WatchEvent | null;
  reset(): void;
}

interface Episode {
  readonly quietAt: number; // ostatnia klatka bez ruchu przed epizodem
  readonly start: number;
  end: number;
}

// Czysta logika: czas płynie tylko z frame.timestamp, więc testy nie potrzebują zegara.
export function createDartWatcher(options: DartWatcherOptions = {}): DartWatcher {
  const minEventChange = options.minEventChange ?? MIN_EVENT_CHANGE;
  const largeChange = options.largeChange ?? LARGE_CHANGE;
  const globalSpread = options.globalSpread ?? GLOBAL_SPREAD;
  const minActiveCells = options.minActiveCells ?? MIN_ACTIVE_CELLS;
  const stillMs = options.stillMs ?? 600;
  const removalMs = options.removalMs ?? 1500;

  let reference: Frame | null = null;
  let previous: Frame | null = null;
  let darts = 0;
  let stillSince = 0;
  let settled = false;
  let episode: Episode | null = null;

  function reset(): void {
    reference = null;
    previous = null;
    darts = 0;
    stillSince = 0;
    settled = false;
    episode = null;
  }

  function settle(frame: Frame): WatchEvent | null {
    settled = true;
    const lastEpisode = episode;
    episode = null;
    if (reference === null || (lastEpisode !== null && lastEpisode.end - lastEpisode.start >= removalMs)) {
      reference = frame;
      darts = 0;
      return { kind: 'cleared', frame };
    }
    const { changedFraction, activeCells, spread } = measureChange(reference, frame);
    if (changedFraction < minEventChange) {
      return null;
    }
    // Ekspozycja i autofocus zmieniają cały kadr. Taki obraz staje się nowym odniesieniem bez zdarzenia.
    if (spread > globalSpread || changedFraction > largeChange) {
      reference = frame;
      return null;
    }
    if (activeCells < minActiveCells) {
      return null;
    }
    reference = frame;
    darts += 1;
    // Czwarta i dalsze lotki przed wyjęciem nie mają numeru w turze, ale odniesienie i tak się przesuwa.
    return darts <= 3 ? { kind: 'dart', dart: darts as 1 | 2 | 3, frame, landedAfter: lastEpisode?.quietAt ?? frame.timestamp } : null;
  }

  return {
    push(frame) {
      if (previous !== null && (previous.width !== frame.width || previous.height !== frame.height)) {
        throw new Error(`Frame size changed from ${previous.width}x${previous.height} to ${frame.width}x${frame.height} without reset`);
      }
      const last = previous;
      previous = frame;
      if (last === null) {
        stillSince = frame.timestamp;
        settled = false;
        return null;
      }
      if (measureChange(last, frame).changedFraction >= minEventChange) {
        if (episode === null) {
          episode = { quietAt: last.timestamp, start: frame.timestamp, end: frame.timestamp };
        } else {
          episode.end = frame.timestamp;
        }
        stillSince = frame.timestamp;
        settled = false;
        return null;
      }
      if (settled || frame.timestamp - stillSince < stillMs) {
        return null;
      }
      return settle(frame);
    },
    reset,
  };
}
