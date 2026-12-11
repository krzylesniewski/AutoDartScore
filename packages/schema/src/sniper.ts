import { z } from 'zod';
import { BULL_SEGMENT, type Hit } from './hit.js';
import { Placement } from './match.js';
import { PlayerId } from './player.js';

// Trening Snajper: 1-4 graczy rzuca do 2-6 wybranych pól, każdy do trafienia.
export const MIN_SNIPER_TARGETS = 2;
export const MAX_SNIPER_TARGETS = 6;
export const MAX_SNIPER_PLAYERS = 4;

// Pole celu to segment z mnożnikiem. Miss nie jest celem, a 25 ma tylko Outer Bull (1) i Bull (2).
export const SniperTarget = z
  .object({
    segment: z.union([z.int().min(1).max(20), z.literal(BULL_SEGMENT)]),
    multiplier: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  })
  .refine(({ segment, multiplier }) => segment !== BULL_SEGMENT || multiplier !== 3, {
    message: 'Bull has no treble',
    path: ['multiplier'],
  });
export type SniperTarget = z.infer<typeof SniperTarget>;

const PREFIXES = { 1: 'S', 2: 'D', 3: 'T' } as const;

// Etykieta pola: S6, D20, T19, 25 (Outer Bull) albo Bull.
export function sniperTargetLabel(target: SniperTarget): string {
  if (target.segment === BULL_SEGMENT) {
    return target.multiplier === 2 ? 'Bull' : String(BULL_SEGMENT);
  }
  return `${PREFIXES[target.multiplier]}${target.segment}`;
}

// Trafienie pola wymaga tego samego segmentu i mnożnika, więc S20 nie trafia D20, a Miss nie trafia niczego.
export function hitsSniperTarget(target: SniperTarget, hit: Hit): boolean {
  return target.segment === hit.segment && target.multiplier === hit.multiplier;
}

export const SniperStanding = z.object({
  playerId: PlayerId,
  place: Placement.shape.place,
  targetsHit: z.int().min(0).max(MAX_SNIPER_TARGETS),
  darts: z.int().min(0), // wszystkie rzutki, także w pominiętych polach
});
export type SniperStanding = z.infer<typeof SniperStanding>;

// Wynik zakończonego pola gracza. darts to wynik pola przy trafieniu albo pudła przed pominięciem.
export const SniperFieldResult = z
  .object({
    hit: z.boolean(),
    darts: z.int().min(0),
  })
  .refine(({ hit, darts }) => !hit || darts >= 1, { message: 'A hit takes at least one dart', path: ['darts'] });
export type SniperFieldResult = z.infer<typeof SniperFieldResult>;

export const SniperPlayerProgress = z.object({
  playerId: PlayerId,
  results: z.array(SniperFieldResult).max(MAX_SNIPER_TARGETS), // tylko zakończone pola, w kolejności celów
});
export type SniperPlayerProgress = z.infer<typeof SniperPlayerProgress>;

// Postęp gry Snajper. Po końcu gry targetIndex zostaje na ostatnim polu, a currentDarts wynosi 0.
export const SniperSession = z
  .object({
    targets: z.array(SniperTarget).min(MIN_SNIPER_TARGETS).max(MAX_SNIPER_TARGETS),
    targetIndex: z
      .int()
      .min(0)
      .max(MAX_SNIPER_TARGETS - 1),
    currentDarts: z.int().min(0), // pudła bieżącego gracza w bieżącym polu
    players: z.array(SniperPlayerProgress).min(1).max(MAX_SNIPER_PLAYERS), // w kolejności playerIds
    ranking: z.array(SniperStanding).max(MAX_SNIPER_PLAYERS), // puste do końca gry
  })
  .refine(({ targets, targetIndex }) => targetIndex < targets.length, {
    message: 'Target index must point at a target',
    path: ['targetIndex'],
  });
export type SniperSession = z.infer<typeof SniperSession>;
