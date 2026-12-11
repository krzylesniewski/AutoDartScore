import { z } from 'zod';
import { BULL_SEGMENT } from './hit.js';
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

export const SniperStanding = z.object({
  playerId: PlayerId,
  place: Placement.shape.place,
  targetsHit: z.int().min(0).max(MAX_SNIPER_TARGETS),
  darts: z.int().min(0), // wszystkie rzutki, także w pominiętych polach
});
export type SniperStanding = z.infer<typeof SniperStanding>;
