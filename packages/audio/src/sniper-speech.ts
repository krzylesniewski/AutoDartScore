// Plik ma tylko importy typów, więc skrypt nagrań w spikes/voice wczytuje go wprost.
import type { SniperTarget } from '@autoscore/schema';
import type { AnnouncerTexts } from './pl.js';

export const SNIPER_MISS_CLIPS = ['events/sniper_miss_1.mp3', 'events/sniper_miss_2.mp3'] as const;
export const SNIPER_HIT_CLIP = 'events/sniper_hit.mp3';
export const SNIPER_GAME_OVER_CLIP = 'events/sniper_game_over.mp3';

const MULTIPLIERS = [1, 2, 3] as const;
const PREFIXES = { 1: 's', 2: 'd', 3: 't' } as const;
const SEGMENTS = Array.from({ length: 20 }, (_, index) => index + 1);

// Wszystkie 62 pola Snajpera: S1-S20, D1-D20, T1-T20, 25 i Bull.
export function allSniperTargets(): SniperTarget[] {
  return [
    ...MULTIPLIERS.flatMap((multiplier) => SEGMENTS.map((segment): SniperTarget => ({ segment, multiplier }))),
    { segment: 25, multiplier: 1 },
    { segment: 25, multiplier: 2 },
  ];
}

// Ścieżka nagrania zapowiedzi pola względem folderu głosu, na przykład targets/d20.mp3.
export function sniperTargetClip(target: SniperTarget): string {
  if (target.segment === 25) {
    return target.multiplier === 2 ? 'targets/bull.mp3' : 'targets/25.mp3';
  }
  return `targets/${PREFIXES[target.multiplier]}${target.segment}.mp3`;
}

// Zapowiedź pola słownie, na przykład „Double dwadzieścia”. spoken zamienia numer segmentu na słowo w języku lektora.
export function sniperTargetText(target: SniperTarget, texts: AnnouncerTexts, spoken: (value: number) => string): string {
  if (target.segment === 25) {
    return target.multiplier === 2 ? texts.sniperBull : texts.sniperOuterBull;
  }
  const prefix = { 1: texts.sniperSingle, 2: texts.sniperDouble, 3: texts.sniperTreble }[target.multiplier];
  return `${prefix} ${spoken(target.segment)}`;
}
