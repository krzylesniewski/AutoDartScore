import { z } from 'zod';
import { Hit } from './hit.js';
import { DARTS_PER_TURN, Placement } from './match.js';
import { PlayerId } from './player.js';
import { MAX_SNIPER_PLAYERS, MAX_SNIPER_TARGETS, SniperStanding, SniperTarget } from './sniper.js';

// Zdarzenia domenowe silnika gry. Te same zdarzenia odbierają WebSocket i warstwa audio.
const base = {
  playerId: PlayerId,
  legIndex: z.int().min(0),
};

export const TurnCompleted = z.object({
  type: z.literal('turn_completed'),
  ...base,
  turnIndex: z.int().min(0),
  darts: z.array(Hit).min(1).max(DARTS_PER_TURN),
  total: z.int().min(0).max(180),
  remaining: z.int().min(0),
});
export type TurnCompleted = z.infer<typeof TurnCompleted>;

export const Bust = z.object({
  type: z.literal('bust'),
  ...base,
  turnIndex: z.int().min(0),
  darts: z.array(Hit).min(1).max(DARTS_PER_TURN),
  remaining: z.int().min(2), // wynik sprzed tury, do którego gracz wraca
});
export type Bust = z.infer<typeof Bust>;

// X01: kto teraz rzuca i ile mu zostało. Tylko dla odczytu głosowego, stan i statystyki z tego nie korzystają.
export const TurnStarted = z.object({
  type: z.literal('turn_started'),
  playerId: PlayerId,
  remaining: z.int().min(2),
});
export type TurnStarted = z.infer<typeof TurnStarted>;

export const LegWon = z.object({
  type: z.literal('leg_won'),
  ...base,
  checkout: z.int().min(2).max(170),
  dartsThrown: z.int().min(1), // wszystkie rzutki zwycięzcy w tym legu
});
export type LegWon = z.infer<typeof LegWon>;

export const MatchWon = z.object({
  type: z.literal('match_won'),
  playerId: PlayerId,
  legsWon: z.record(z.string(), z.int().min(0)),
});
export type MatchWon = z.infer<typeof MatchWon>;

// Zabawa: gracz zamknął leg, zajął miejsce i wypada z kolejki. Pozostali grają dalej, dopóki nie zostanie jeden gracz.
// Wtedy ten gracz dostaje ostatnie miejsce i grę kończy casual_finished.
export const PlayerFinished = z.object({
  type: z.literal('player_finished'),
  ...base,
  place: Placement.shape.place,
  checkout: LegWon.shape.checkout,
  dartsThrown: LegWon.shape.dartsThrown,
});
export type PlayerFinished = z.infer<typeof PlayerFinished>;

export const CasualFinished = z.object({
  type: z.literal('casual_finished'),
  placements: z.array(Placement).min(2).max(4), // silnik podaje je w kolejności miejsc
});
export type CasualFinished = z.infer<typeof CasualFinished>;

const SniperTargetIndex = z
  .int()
  .min(0)
  .max(MAX_SNIPER_TARGETS - 1);

// Snajper: gra przechodzi do pola targetIndex z listy celów.
export const SniperTargetStarted = z.object({
  type: z.literal('sniper_target_started'),
  targetIndex: SniperTargetIndex,
  target: SniperTarget,
});
export type SniperTargetStarted = z.infer<typeof SniperTargetStarted>;

export const SniperMissed = z.object({
  type: z.literal('sniper_missed'),
  playerId: PlayerId,
  targetIndex: SniperTargetIndex,
  darts: z.int().min(1), // rzutki gracza w tym polu do tej pory, z tym pudłem
  tripleMiss: z.literal(true).optional(), // trzy pudła zapisane jednym krokiem, darts liczy wszystkie trzy
});
export type SniperMissed = z.infer<typeof SniperMissed>;

export const SniperHit = z.object({
  type: z.literal('sniper_hit'),
  playerId: PlayerId,
  targetIndex: SniperTargetIndex,
  darts: z.int().min(1), // wynik pola: rzutki do trafienia włącznie
});
export type SniperHit = z.infer<typeof SniperHit>;

export const SniperSkipped = z.object({
  type: z.literal('sniper_skipped'),
  playerId: PlayerId,
  targetIndex: SniperTargetIndex,
  darts: z.int().min(0), // pudła przed pominięciem
});
export type SniperSkipped = z.infer<typeof SniperSkipped>;

export const SniperFinished = z.object({
  type: z.literal('sniper_finished'),
  ranking: z.array(SniperStanding).min(1).max(MAX_SNIPER_PLAYERS), // w kolejności miejsc
});
export type SniperFinished = z.infer<typeof SniperFinished>;

// Trening checkoutów: trzy rzutki obok celu. Tylko dla odczytu głosowego, stan liczy to jak zwykłe pudło.
export const CheckoutTripleMiss = z.object({
  type: z.literal('checkout_triple_miss'),
  playerId: PlayerId,
});
export type CheckoutTripleMiss = z.infer<typeof CheckoutTripleMiss>;

export const DomainEvent = z.discriminatedUnion('type', [
  TurnCompleted,
  Bust,
  TurnStarted,
  LegWon,
  MatchWon,
  PlayerFinished,
  CasualFinished,
  SniperTargetStarted,
  SniperMissed,
  SniperHit,
  SniperSkipped,
  SniperFinished,
  CheckoutTripleMiss,
]);
export type DomainEvent = z.infer<typeof DomainEvent>;
