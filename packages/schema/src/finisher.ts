import { z } from 'zod';
import { Placement } from './match.js';
import { PlayerId } from './player.js';

// Trening Finisher: 1-6 graczy zamyka 2-6 wybranych checkoutów. Próba to jedno podejście do 3 rzutek.
export const MIN_FINISHER_TARGETS = 2;
export const MAX_FINISHER_TARGETS = 6;
export const MAX_FINISHER_PLAYERS = 6;

export const MIN_CHECKOUT_SCORE = 2;
export const MAX_CHECKOUT_SCORE = 170;
// Tych wyników z przedziału 2-170 nie da się zamknąć trzema rzutkami z double-out.
const IMPOSSIBLE_CHECKOUTS: readonly number[] = [159, 162, 163, 165, 166, 168, 169];

// Czy wynik da się zamknąć w jednym podejściu z double-out.
export function isThreeDartCheckout(score: number): boolean {
  return Number.isInteger(score) && score >= MIN_CHECKOUT_SCORE && score <= MAX_CHECKOUT_SCORE && !IMPOSSIBLE_CHECKOUTS.includes(score);
}

export const FinisherTarget = z
  .int()
  .min(MIN_CHECKOUT_SCORE)
  .max(MAX_CHECKOUT_SCORE)
  .refine(isThreeDartCheckout, { message: 'This score cannot be closed with three darts' });
export type FinisherTarget = z.infer<typeof FinisherTarget>;

export const FinisherStanding = z.object({
  playerId: PlayerId,
  place: Placement.shape.place,
  targetsClosed: z.int().min(0).max(MAX_FINISHER_TARGETS),
  attempts: z.int().min(0), // wszystkie próby, także w pominiętych checkoutach
});
export type FinisherStanding = z.infer<typeof FinisherStanding>;

// Wynik zakończonego checkoutu gracza. attempts liczy próby z udaną włącznie albo nieudane próby przed pominięciem.
export const FinisherResult = z
  .object({
    closed: z.boolean(),
    attempts: z.int().min(0),
  })
  .refine(({ closed, attempts }) => !closed || attempts >= 1, {
    message: 'A closed checkout takes at least one attempt',
    path: ['attempts'],
  });
export type FinisherResult = z.infer<typeof FinisherResult>;

export const FinisherPlayerProgress = z.object({
  playerId: PlayerId,
  results: z.array(FinisherResult).max(MAX_FINISHER_TARGETS), // tylko zakończone checkouty, w kolejności celów
});
export type FinisherPlayerProgress = z.infer<typeof FinisherPlayerProgress>;

// Postęp gry Finisher. Po końcu gry targetIndex zostaje na ostatnim checkoucie, a currentAttempts wynosi 0.
// movablePlayers i movableTargets mówią, co się jeszcze nie zaczęło. Element ruchomy może zamienić się miejscem
// tylko z innym ruchomym, więc pojedynczy ruchomy element nie ma dokąd się przesunąć.
export const FinisherSession = z
  .object({
    targets: z.array(FinisherTarget).min(MIN_FINISHER_TARGETS).max(MAX_FINISHER_TARGETS), // bieżąca kolejność, rozegrane checkouty w kolejności gry
    targetIndex: z
      .int()
      .min(0)
      .max(MAX_FINISHER_TARGETS - 1),
    currentAttempts: z.int().min(0), // nieudane próby bieżącego gracza w bieżącym checkoucie
    players: z.array(FinisherPlayerProgress).min(1).max(MAX_FINISHER_PLAYERS), // w bieżącej kolejności rzutów
    ranking: z.array(FinisherStanding).max(MAX_FINISHER_PLAYERS), // puste do końca gry
    movablePlayers: z.array(z.boolean()), // równolegle do players
    movableTargets: z.array(z.boolean()), // równolegle do targets
  })
  .refine(({ targets, targetIndex }) => targetIndex < targets.length, {
    message: 'Target index must point at a target',
    path: ['targetIndex'],
  })
  .refine(({ players, movablePlayers }) => movablePlayers.length === players.length, {
    message: 'Movable players must match the players',
    path: ['movablePlayers'],
  })
  .refine(({ targets, movableTargets }) => movableTargets.length === targets.length, {
    message: 'Movable targets must match the targets',
    path: ['movableTargets'],
  });
export type FinisherSession = z.infer<typeof FinisherSession>;
