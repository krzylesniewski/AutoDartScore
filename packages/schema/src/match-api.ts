import { z } from 'zod';
import { DomainEvent } from './domain-events.js';
import { FinisherSession, FinisherTarget, MAX_FINISHER_PLAYERS, MAX_FINISHER_TARGETS, MIN_FINISHER_TARGETS } from './finisher.js';
import { Hit, HitReview, HitSource, Multiplier, Segment } from './hit.js';
import {
  BestOf,
  CheckoutAttempt,
  CheckoutRange,
  CheckoutTarget,
  DARTS_PER_TURN,
  LegsToWin,
  MatchStatus,
  MatchType,
  Placement,
  PracticeMode,
  StartingScore,
} from './match.js';
import { PlayerColor, PlayerId } from './player.js';
import { ReviewedThrow } from './review.js';
import { MAX_SNIPER_PLAYERS, MAX_SNIPER_TARGETS, MIN_SNIPER_TARGETS, SniperSession, SniperTarget } from './sniper.js';
import { MatchTournament, TournamentId } from './tournament.js';

function distinct(values: readonly (string | number)[]): boolean {
  return new Set(values).size === values.length;
}

const distinctPlayers = { message: 'Player ids must be distinct', path: ['playerIds'] };

function distinctTargets(targets: readonly SniperTarget[]): boolean {
  return distinct(targets.map(({ segment, multiplier }) => `${segment}x${multiplier}`));
}

const MAX_PRACTICE_PLAYERS = Math.max(MAX_SNIPER_PLAYERS, MAX_FINISHER_PLAYERS);

export const CreateMatchRequest = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('match'),
      playerIds: z.tuple([PlayerId, PlayerId]).refine(distinct, distinctPlayers),
      startingScore: StartingScore.default(301),
      bestOf: BestOf.optional(),
      legsToWin: LegsToWin.optional(),
    })
    .superRefine((request, ctx) => {
      if (request.bestOf !== undefined && request.legsToWin !== undefined) {
        ctx.addIssue({ code: 'custom', message: 'Give either bestOf or legsToWin, not both', path: ['legsToWin'] });
      }
    }),
  z.object({
    type: z.literal('casual'),
    playerIds: z.array(PlayerId).min(2).max(4).refine(distinct, distinctPlayers),
    startingScore: StartingScore.default(301),
  }),
  z
    .object({
      type: z.literal('practice'),
      practiceMode: PracticeMode,
      playerIds: z.array(PlayerId).min(1).max(MAX_PRACTICE_PLAYERS).refine(distinct, distinctPlayers),
      checkoutRange: CheckoutRange.optional(),
      sniperTargets: z
        .array(SniperTarget)
        .min(MIN_SNIPER_TARGETS)
        .max(MAX_SNIPER_TARGETS)
        .refine(distinctTargets, { message: 'Sniper targets must be distinct' })
        .optional(),
      finisherTargets: z
        .array(FinisherTarget)
        .min(MIN_FINISHER_TARGETS)
        .max(MAX_FINISHER_TARGETS)
        .refine(distinct, { message: 'Finisher targets must be distinct' })
        .optional(),
    })
    .superRefine((request, ctx) => {
      const manyPlayers = request.practiceMode === 'sniper' || request.practiceMode === 'finisher';
      if (!manyPlayers && request.playerIds.length !== 1) {
        ctx.addIssue({ code: 'custom', message: 'This practice mode takes exactly one player', path: ['playerIds'] });
      }
      if (request.practiceMode === 'sniper' && request.sniperTargets === undefined) {
        ctx.addIssue({ code: 'custom', message: 'Sniper practice needs targets', path: ['sniperTargets'] });
      }
      if (request.practiceMode !== 'sniper' && request.sniperTargets !== undefined) {
        ctx.addIssue({ code: 'custom', message: 'Only sniper practice takes targets', path: ['sniperTargets'] });
      }
      if (request.practiceMode === 'finisher' && request.finisherTargets === undefined) {
        ctx.addIssue({ code: 'custom', message: 'Finisher practice needs targets', path: ['finisherTargets'] });
      }
      if (request.practiceMode !== 'finisher' && request.finisherTargets !== undefined) {
        ctx.addIssue({ code: 'custom', message: 'Only finisher practice takes checkout targets', path: ['finisherTargets'] });
      }
      if (request.practiceMode === 'checkouts' && request.checkoutRange === undefined) {
        ctx.addIssue({ code: 'custom', message: 'Checkout practice needs a checkout range', path: ['checkoutRange'] });
      }
      if (request.practiceMode !== 'checkouts' && request.checkoutRange !== undefined) {
        ctx.addIssue({ code: 'custom', message: 'Only checkout practice takes a checkout range', path: ['checkoutRange'] });
      }
    }),
]);
export type CreateMatchRequest = z.infer<typeof CreateMatchRequest>;

// Trafienie w takiej postaci, w jakiej przyszło, plus identyfikator nadany przez serwer i czas odbioru.
// segment i multiplier to zawsze pierwotny odczyt. Wynik weryfikacji jest w logu, nie tutaj.
export const ThrowRecord = z
  .object({
    id: z.string().min(1),
    matchId: z.string().min(1),
    eventId: z.uuid(),
    source: HitSource,
    sequence: z.int().min(0),
    segment: Segment,
    multiplier: Multiplier,
    confidence: z.number().min(0).max(1),
    detectedAt: z.iso.datetime(),
    receivedAt: z.iso.datetime(),
    review: HitReview.optional(), // tylko gdy trafienie je miało
    photoId: z.uuid().optional(), // tylko gdy trafienie je miało
  })
  .refine((record) => Hit.safeParse(record).success, {
    message: 'Invalid segment and multiplier combination',
    path: ['multiplier'],
  });
export type ThrowRecord = z.infer<typeof ThrowRecord>;

export const MatchSnapshotPlayer = z.object({
  id: PlayerId,
  name: z.string().min(1),
  avatar: z.string().nullable(),
  color: PlayerColor,
  guest: z.boolean(),
  remaining: z.int().min(0).nullable(), // null w Free run
  legsWon: z.int().min(0).nullable(), // tylko w meczu 1v1
  place: Placement.shape.place.nullable(), // w zabawie po zajęciu miejsca, w Snajperze i Finisherze po końcu gry
  dartsThrownInLeg: z.int().min(0),
});
export type MatchSnapshotPlayer = z.infer<typeof MatchSnapshotPlayer>;

// Postęp treningu checkoutów. Ziarno losowania zostaje na serwerze.
export const CheckoutSession = z
  .object({
    range: CheckoutRange,
    target: CheckoutTarget, // bieżący cel, jeszcze bez próby
    attempts: z.int().min(0),
    successes: z.int().min(0),
    skips: z.int().min(0), // pominięte cele, nie wliczają się do prób ani historii
    history: z.array(CheckoutAttempt), // zakończone próby w kolejności
  })
  .refine((session) => session.attempts === session.history.length, {
    message: 'Attempts must match the history length',
    path: ['attempts'],
  })
  .refine((session) => session.successes === session.history.filter((attempt) => attempt.success).length, {
    message: 'Successes must match the successful attempts in the history',
    path: ['successes'],
  });
export type CheckoutSession = z.infer<typeof CheckoutSession>;

export const Abandonment = z.object({
  playerId: PlayerId,
  reason: z.string().nullable(),
  at: z.iso.datetime(),
});
export type Abandonment = z.infer<typeof Abandonment>;

// Zamknięta tura bieżącego lega.
export const LegTurn = z
  .object({
    playerId: PlayerId,
    turnIndex: z.int().min(0), // turnIndex ze zdarzenia silnika. W Free run numer podejścia od 0
    darts: z.array(Hit).min(1).max(DARTS_PER_TURN),
    points: z.int().min(0).max(180), // 0 przy buście
    remainingAfter: z.int().min(0).nullable(), // null tylko w Free run. Przy buście wynik sprzed tury
    bust: z.boolean(),
  })
  .refine((turn) => !turn.bust || (turn.points === 0 && turn.remainingAfter !== null), {
    message: 'A bust scores 0 points and keeps the score before the turn',
    path: ['bust'],
  });
export type LegTurn = z.infer<typeof LegTurn>;

// Stan gry wysyłany przez REST i WebSocket. Serwer buduje go od nowa z logu zdarzeń.
export const MatchSnapshot = z.object({
  id: z.string().min(1),
  type: MatchType,
  practiceMode: PracticeMode.nullable(),
  startingScore: z.int().min(1).nullable(), // null w Free run
  legsToWin: LegsToWin.nullable(), // tylko w meczu 1v1
  countsToStats: z.boolean(),
  createdAt: z.iso.datetime(),
  finished: z.boolean(),
  status: MatchStatus,
  abandonment: Abandonment.nullable(), // tylko gdy gra jest porzucona. Historię trzyma log
  endedAt: z.iso.datetime().nullable(), // tylko w zakończonym treningu
  finishedAt: z.iso.datetime().nullable(), // czas wpisu w logu, który zakończył grę: rzutki, weryfikacji albo kroku Snajpera lub Finishera
  editableUntil: z.iso.datetime().nullable(), // do tej chwili da się cofnąć rzutkę w zakończonej grze
  round: z.int().min(1).nullable(), // kolejka rzucającego w bieżącym legu. null po końcu gry i w Free run
  startedAt: z.iso.datetime().nullable(), // receivedAt pierwszej liczonej rzutki gry. W Snajperze i Finisherze createdAt pierwszego kroku, który się liczy i nie jest zmianą kolejności
  legStartedAt: z.iso.datetime().nullable(), // receivedAt pierwszej liczonej rzutki bieżącego lega. W Free run, Snajperze i Finisherze równe startedAt
  pausedMs: z.int().min(0), // zamknięte przerwy (porzucenie do wznowienia) od startedAt
  legPausedMs: z.int().min(0), // zamknięte przerwy od legStartedAt
  eventSeq: z.int().min(0), // seq ostatniego wpisu w logu, 0 dla pustego logu
  currentPlayerId: PlayerId.nullable(),
  legIndex: z.int().min(0),
  turnIndex: z.int().min(0),
  currentDarts: z.array(Hit).max(DARTS_PER_TURN - 1),
  legTurns: z.array(LegTurn), // zamknięte tury bieżącego lega w kolejności rzutów. Otwarta tura jest w currentDarts
  players: z.array(MatchSnapshotPlayer).min(1).max(6), // w kolejności playerIds z żądania utworzenia, w Snajperze i Finisherze w bieżącej kolejności rzutów
  winnerId: PlayerId.nullable(),
  placements: z.array(Placement),
  freeRun: z
    .object({
      dartsThrown: z.int().min(0),
      totalPoints: z.int().min(0),
      average: z.number().min(0),
    })
    .nullable(),
  checkouts: CheckoutSession.nullable(), // tylko w treningu checkoutów
  sniper: SniperSession.nullable(), // tylko w Snajperze
  finisher: FinisherSession.nullable(), // tylko w Finisherze
  tournament: MatchTournament.nullable(), // null poza meczem turniejowym
  lastTurnThrows: z.array(ReviewedThrow).max(DARTS_PER_TURN), // rzutki ostatniej tury, która ma choć jedną rzutkę
  awaitingReview: z.boolean(), // któraś rzutka czeka (scoring waiting) na weryfikację
});
export type MatchSnapshot = z.infer<typeof MatchSnapshot>;

// Lista gier bez szczegółów tury. updatedAt to czas ostatniego wpisu w logu albo utworzenia gry.
export const MatchListItem = MatchSnapshot.pick({
  id: true,
  type: true,
  practiceMode: true,
  startingScore: true,
  legsToWin: true,
  createdAt: true,
  status: true,
  abandonment: true,
  currentPlayerId: true,
  legIndex: true,
  players: true,
  freeRun: true,
  checkouts: true,
  sniper: true,
  finisher: true,
  winnerId: true,
  placements: true,
  endedAt: true,
  tournament: true,
}).extend({ updatedAt: z.iso.datetime() });
export type MatchListItem = z.infer<typeof MatchListItem>;

// Filtry łączą się ze sobą. playerId to gracz na dowolnym miejscu.
export const MatchListQuery = z.object({
  status: z.literal('unfinished').optional(),
  playerId: PlayerId.optional(),
  type: MatchType.optional(),
  tournamentId: TournamentId.optional(),
});
export type MatchListQuery = z.infer<typeof MatchListQuery>;

// Ostatni eventSeq, który widział klient. Komenda z innym seq niczego nie zapisuje i dostaje 409 stale_state.
export const ExpectedSeq = z.int().min(0);
export type ExpectedSeq = z.infer<typeof ExpectedSeq>;

// Body cofnięcia, wznowienia, końca treningu, pominięcia checkoutu (także w Finisherze) i pominięcia pola w Snajperze.
// Nieznane klucze są pomijane.
export const CommandRequest = z.object({
  expectedSeq: ExpectedSeq.optional(),
});
export type CommandRequest = z.infer<typeof CommandRequest>;

export const AbandonMatchRequest = z.object({
  playerId: PlayerId,
  reason: z.string().trim().min(1).max(200).optional(),
  expectedSeq: ExpectedSeq.optional(),
});
export type AbandonMatchRequest = z.infer<typeof AbandonMatchRequest>;

// tripleMiss: trzy rzutki obok celu. Liczy się jak zwykła nieudana próba, różni się tylko odczytem głosowym.
export const CheckoutAttemptRequest = z
  .object({
    success: z.boolean(),
    tripleMiss: z.literal(true).optional(),
    expectedSeq: ExpectedSeq.optional(),
  })
  .refine(({ success, tripleMiss }) => !(success && tripleMiss), {
    message: 'A triple miss cannot be a success',
    path: ['tripleMiss'],
  });
export type CheckoutAttemptRequest = z.infer<typeof CheckoutAttemptRequest>;

// tripleMiss: trzy pudła bieżącego gracza jednym krokiem, więc jedno cofnięcie zdejmuje wszystkie trzy.
export const SniperDartRequest = z
  .object({
    hit: z.boolean(),
    tripleMiss: z.literal(true).optional(),
    expectedSeq: ExpectedSeq.optional(),
  })
  .refine(({ hit, tripleMiss }) => !(hit && tripleMiss), {
    message: 'A triple miss cannot be a hit',
    path: ['tripleMiss'],
  });
export type SniperDartRequest = z.infer<typeof SniperDartRequest>;

// Nowa kolejność graczy albo pól Snajpera, dokładnie jedno z dwóch.
export const SniperOrderRequest = z
  .object({
    playerIds: z.array(PlayerId).min(1).max(MAX_SNIPER_PLAYERS).refine(distinct, distinctPlayers).optional(),
    targets: z
      .array(SniperTarget)
      .min(MIN_SNIPER_TARGETS)
      .max(MAX_SNIPER_TARGETS)
      .refine(distinctTargets, { message: 'Sniper targets must be distinct' })
      .optional(),
    expectedSeq: ExpectedSeq.optional(),
  })
  .refine(({ playerIds, targets }) => (playerIds === undefined) !== (targets === undefined), {
    message: 'Give either playerIds or targets',
  });
export type SniperOrderRequest = z.infer<typeof SniperOrderRequest>;

// Jedno podejście bieżącego gracza do bieżącego checkoutu.
export const FinisherAttemptRequest = z.object({
  success: z.boolean(),
  expectedSeq: ExpectedSeq.optional(),
});
export type FinisherAttemptRequest = z.infer<typeof FinisherAttemptRequest>;

// Nowa kolejność graczy albo checkoutów Finishera, dokładnie jedno z dwóch.
export const FinisherOrderRequest = z
  .object({
    playerIds: z.array(PlayerId).min(1).max(MAX_FINISHER_PLAYERS).refine(distinct, distinctPlayers).optional(),
    targets: z
      .array(FinisherTarget)
      .min(MIN_FINISHER_TARGETS)
      .max(MAX_FINISHER_TARGETS)
      .refine(distinct, { message: 'Finisher targets must be distinct' })
      .optional(),
    expectedSeq: ExpectedSeq.optional(),
  })
  .refine(({ playerIds, targets }) => (playerIds === undefined) !== (targets === undefined), {
    message: 'Give either playerIds or targets',
  });
export type FinisherOrderRequest = z.infer<typeof FinisherOrderRequest>;

export const ThrowResult = z.object({
  throw: ThrowRecord,
  events: z.array(DomainEvent), // tylko zdarzenia wywołane tą rzutką
  state: MatchSnapshot,
});
export type ThrowResult = z.infer<typeof ThrowResult>;

// source rzutek zapisanych przez POST /matches/:id/rest-miss.
export const REST_MISS_SOURCE = 'rest-miss';

// eventId trafia do pierwszego Missa i zapewnia idempotencję całej komendy.
export const RestMissRequest = z.object({
  eventId: z.uuid(),
  expectedSeq: ExpectedSeq.optional(),
});
export type RestMissRequest = z.infer<typeof RestMissRequest>;

export const RestMissResult = z.object({
  throws: z.array(ThrowRecord).max(DARTS_PER_TURN), // pusta lista przy ponownym wysłaniu
  events: z.array(DomainEvent), // tylko zdarzenia wywołane tymi rzutkami
  state: MatchSnapshot,
});
export type RestMissResult = z.infer<typeof RestMissResult>;

export const UndoResult = z.object({
  undoneThrowId: z.string().min(1).nullable(), // null, gdy cofnięto krok checkoutu (próbę albo pominięcie), krok Snajpera albo krok Finishera
  state: MatchSnapshot,
});
export type UndoResult = z.infer<typeof UndoResult>;

export const ReviewResult = z.object({
  throw: ReviewedThrow,
  events: z.array(DomainEvent), // tylko zdarzenia wywołane tą komendą
  state: MatchSnapshot,
});
export type ReviewResult = z.infer<typeof ReviewResult>;

// Rzutki do weryfikacji (status pending) w kolejności z logu.
export const ReviewQueue = z.object({
  matchId: z.string().min(1),
  eventSeq: z.int().min(0),
  throws: z.array(ReviewedThrow),
});
export type ReviewQueue = z.infer<typeof ReviewQueue>;

export const ApiError = z.object({
  error: z.string().min(1),
  message: z.string(),
});
export type ApiError = z.infer<typeof ApiError>;

export const STALE_STATE = 'stale_state';

// Odpowiedź 409 na komendę z nieaktualnym expectedSeq. Jest też poprawnym ApiError.
export const StaleStateError = z.object({
  error: z.literal(STALE_STATE),
  message: z.string(),
  state: MatchSnapshot,
});
export type StaleStateError = z.infer<typeof StaleStateError>;

export const HealthResponse = z.object({
  status: z.literal('ok'),
});
export type HealthResponse = z.infer<typeof HealthResponse>;
