import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  applyGameCheckoutAttempt,
  applyGameFinisherAttempt,
  applyGameFinisherReorderPlayers,
  applyGameFinisherReorderTargets,
  applyGameFinisherSkip,
  applyGameSniperDart,
  applyGameSniperReorderPlayers,
  applyGameSniperReorderTargets,
  applyGameSniperSkip,
  applyGameThrow,
  countsToStats,
  createGame,
  isGameFinished,
  MAX_CHECKOUT_SEED,
  type ApplyResult,
  type GameState,
  type ThrowLogStep,
} from '@autoscore/engine';
import {
  DARTS_PER_TURN,
  HitEvent,
  hitsSniperTarget,
  MISS_SEGMENT,
  REST_MISS_SOURCE,
  type AbandonMatchRequest,
  type CreateMatchRequest,
  type DomainEvent,
  type Hit,
  type LiveMessage,
  type MatchListItem,
  type MatchListQuery,
  type MatchSnapshot,
  type RestMissRequest,
  type RestMissResult,
  type ReviewedThrow,
  type ReviewQueue,
  type ReviewResult,
  type SniperTarget,
  type ThrowRecord,
  type ThrowResult,
  type UndoResult,
  type VerifyThrowRequest,
} from '@autoscore/schema';
import type { FastifyBaseLogger } from 'fastify';
import { createAchievementReference } from './achievement-reference.js';
import { HttpError, invalidRequest, notFound, StaleStateHttpError } from './errors.js';
import { formatFinisherTargets } from './finisher-targets.js';
import { sendTo, type LiveHub, type LiveSocket } from './live-hub.js';
import type { ReplayCache } from './replay-cache.js';
import { effectiveFinisherSteps, effectiveSniperSteps, gameConfig, pendingSniperThrowId, replayLog, type ReplayedMatch } from './replay.js';
import type { SerialQueue } from './serial-queue.js';
import { formatSniperTargets } from './sniper-targets.js';
import { toSnapshot } from './snapshot.js';
import { detectAchievements, type DetectedAchievement, type PlayerRecords } from './stats/achievements.js';
import type { FinisherOrder, NewMatch, NewThrow, SniperHitOutcome, SniperOrder, Store, StoredMatch, ThrowFlag } from './store/store.js';

// expectedSeq w komendach jest opcjonalne. Bez niego komenda działa na bieżącym stanie, z nim tylko na stanie o tym seq.
export interface MatchService {
  create(request: CreateMatchRequest): Promise<MatchSnapshot>;
  get(id: string): Promise<MatchSnapshot>;
  registerThrow(id: string, body: unknown): Promise<{ statusCode: 200 | 201; result: ThrowResult }>;
  registerCheckoutAttempt(id: string, success: boolean, tripleMiss: boolean, expectedSeq?: number): Promise<MatchSnapshot>;
  registerCheckoutSkip(id: string, expectedSeq?: number): Promise<MatchSnapshot>;
  registerSniperDart(id: string, hit: boolean, tripleMiss: boolean, expectedSeq?: number): Promise<MatchSnapshot>;
  registerSniperSkip(id: string, expectedSeq?: number): Promise<MatchSnapshot>;
  // Zmiana kolejności graczy albo pól w Snajperze, tylko tego, co się jeszcze nie zaczęło.
  reorderSniper(id: string, order: SniperOrder, expectedSeq?: number): Promise<MatchSnapshot>;
  registerFinisherAttempt(id: string, success: boolean, expectedSeq?: number): Promise<MatchSnapshot>;
  registerFinisherSkip(id: string, expectedSeq?: number): Promise<MatchSnapshot>;
  // Jak reorderSniper, dla graczy albo checkoutów w Finisherze.
  reorderFinisher(id: string, order: FinisherOrder, expectedSeq?: number): Promise<MatchSnapshot>;
  undo(id: string, expectedSeq?: number): Promise<UndoResult>;
  abandon(id: string, request: AbandonMatchRequest): Promise<MatchSnapshot>;
  resume(id: string, expectedSeq?: number): Promise<MatchSnapshot>;
  endPractice(id: string, expectedSeq?: number): Promise<MatchSnapshot>;
  restMiss(id: string, request: RestMissRequest): Promise<{ statusCode: 200 | 201; result: RestMissResult }>;
  // Oznaczenie przez gracza (manual) i weryfikacja przez gracza.
  flag(id: string, throwId: string, expectedSeq?: number): Promise<ReviewResult>;
  verify(id: string, throwId: string, request: VerifyThrowRequest): Promise<ReviewResult>;
  reviewQueue(id: string): Promise<ReviewQueue>;
  list(query: MatchListQuery): Promise<MatchListItem[]>;
  // null, gdy gry nie ma. Inaczej funkcja do wypisania gniazda.
  subscribe(id: string, socket: LiveSocket): Promise<(() => void) | null>;
  // Rozsyła state_updated ze świeżą migawką bez brania kolejki. Wołający musi trzymać klucz gry.
  publishState(id: string): Promise<void>;
}

interface Dependencies {
  readonly store: Store;
  readonly hub: LiveHub;
  readonly queue: SerialQueue;
  readonly random: () => number;
  readonly now: () => number;
  readonly matchLockMs: number; // tyle po wpisie kończącym grę (rzutce, weryfikacji albo kroku Snajpera lub Finishera) da się jeszcze cofać i oznaczać
  readonly pendingConfidence: number; // trafienie z niższym confidence czeka na weryfikację
  readonly cache: ReplayCache; // tylko dla listy gier i rekordów do osiągnięć
  readonly logger: Pick<FastifyBaseLogger, 'error'>;
  // Po zmianie legów w meczu turnieju, gdy wiadomości samej gry są już wysłane.
  readonly onLegsChanged?: (match: StoredMatch) => Promise<void>;
  // Obejmuje zapis cofnięcia albo oznaczenia rzutki w zakończonym meczu turnieju. Może go odrzucić błędem.
  readonly guardTournamentUndo?: <T>(match: StoredMatch, write: () => Promise<T>) => Promise<T>;
}

function legsWon(game: GameState): string {
  return game.type === 'match' ? game.state.legsWon.join(':') : '';
}

export function createMatchService({
  store,
  hub,
  queue,
  random,
  now,
  matchLockMs,
  pendingConfidence,
  cache,
  logger,
  onLegsChanged,
  guardTournamentUndo,
}: Dependencies): MatchService {
  const references = createAchievementReference({ store, cache });

  // Błąd turnieju nie może zmienić odpowiedzi gry, bo rzutka jest już zapisana.
  async function legsChanged(match: StoredMatch, before: GameState, after: GameState): Promise<void> {
    if (match.tournament === null || onLegsChanged === undefined || legsWon(before) === legsWon(after)) {
      return;
    }
    try {
      await onLegsChanged(match);
    } catch (error) {
      logger.error({ matchId: match.id, tournamentId: match.tournament.id, err: error }, 'Tournament update after a leg change failed');
    }
  }

  async function requireMatch(id: string): Promise<StoredMatch> {
    const match = await store.findMatch(id);
    if (!match) {
      throw notFound(`Match ${id}`);
    }
    return match;
  }

  // Komendy, GET /matches/:id i subskrypcja zawsze odtwarzają świeżo wczytany log, bez pamięci podręcznej.
  async function load(match: StoredMatch): Promise<ReplayedMatch> {
    return replayLog(match, await store.loadLog(match.id));
  }

  // Profile graczy zawsze z przekazanej gry, nawet gdy odtworzenie pochodzi z pamięci podręcznej.
  function toState(
    match: StoredMatch,
    { game, events, reviewed, lastTurnThrows, awaitingReview, seq, abandonment, endedAt, finishedAt, times }: ReplayedMatch,
  ): MatchSnapshot {
    // Liczone rzutki idą w kolejności z logu, więc ich wartości w reviewed mają kolejność liczenia.
    const counted = reviewed.filter((entry) => entry.scoring === 'counted').map((entry) => entry.value);
    return toSnapshot(match, game, seq, {
      abandonment,
      endedAt,
      finishedAt,
      lockMs: matchLockMs,
      events,
      counted,
      lastTurnThrows,
      awaitingReview,
      ...times,
    });
  }

  async function snapshot(match: StoredMatch): Promise<MatchSnapshot> {
    return toState(match, await load(match));
  }

  function abandoned(id: string): HttpError {
    return new HttpError(409, 'match_abandoned', `Match ${id} is abandoned`);
  }

  function finished(id: string): HttpError {
    return new HttpError(409, 'match_finished', `Match ${id} is finished`);
  }

  function ended(id: string): HttpError {
    return new HttpError(409, 'practice_ended', `Match ${id} is ended`);
  }

  function locked(id: string): HttpError {
    return new HttpError(409, 'match_locked', `Match ${id} is locked`);
  }

  function throwsNotAllowed(id: string): HttpError {
    return new HttpError(409, 'throws_not_allowed', `Match ${id} is a practice mode that takes no throws`);
  }

  function turnPending(id: string): HttpError {
    return new HttpError(409, 'turn_pending', `Match ${id} has a throw waiting for review`);
  }

  // >=, żeby blokada 0 minut działała od razu, także w tej samej milisekundzie co wpis kończący grę.
  function requireUnlocked(id: string, { finishedAt }: ReplayedMatch): void {
    if (finishedAt !== null && now() >= Date.parse(finishedAt) + matchLockMs) {
      throw locked(id);
    }
  }

  function reviewedThrow(replayed: ReplayedMatch, throwId: string): ReviewedThrow {
    const found = replayed.reviewed.find((entry) => entry.id === throwId);
    if (!found) {
      throw new Error(`Throw ${throwId} is missing from the replay`);
    }
    return found;
  }

  // Zmiana końca gry zmienia ukończone mecze, z których powstają rekordy do osiągnięć.
  function finishChanged(match: StoredMatch, before: GameState, after: GameState): void {
    if (match.type === 'match' && isGameFinished(before) !== isGameFinished(after)) {
      references.invalidate();
    }
  }

  // Cofnięcie i oznaczenie mogą otworzyć zakończony mecz turnieju, więc ich zapis idzie pod kluczem turnieju.
  // Tylko sam zapis, bo legsChanged bierze ten klucz później, a kolejka nie jest wielowejściowa.
  function guardedWrite<T>(match: StoredMatch, before: GameState, write: () => Promise<T>): Promise<T> {
    return match.tournament !== null && isGameFinished(before) && guardTournamentUndo !== undefined
      ? guardTournamentUndo(match, write)
      : write();
  }

  // Wspólne warunki oznaczenia i weryfikacji, w kolejności kodów błędów. Na koniec silnik sprawdza niezapisany krok.
  async function reviewCommand(match: StoredMatch, throwId: string, expectedSeq: number | undefined, step: ThrowLogStep) {
    const { id } = match;
    if (takesNoThrows(match)) {
      throw throwsNotAllowed(id);
    }
    const before = await load(match);
    if (!before.log.throws.has(throwId)) {
      throw notFound(`Throw ${throwId} in match ${id}`);
    }
    requireSeq(match, before, expectedSeq);
    if (before.endedAt) {
      throw ended(id);
    }
    if (before.abandonment) {
      throw abandoned(id);
    }
    requireUnlocked(id, before);
    const checked = replayLog(match, before.log, [step]);
    return { match, before, checked };
  }

  async function publishReview(
    match: StoredMatch,
    before: ReplayedMatch,
    type: 'throw_flagged' | 'throw_verified',
    throwId: string,
    seq: number,
    newEvents: readonly DomainEvent[],
    detected: readonly DetectedAchievement[],
  ): Promise<ReviewResult> {
    const after = await load(match);
    finishChanged(match, before.game, after.game);
    const state = toState(match, after);
    const reviewed = reviewedThrow(after, throwId);
    const meta = { matchId: match.id, eventSeq: seq };
    hub.publish(match.id, [
      { type, ...meta, throw: reviewed },
      ...newEvents.map((event): LiveMessage => ({ ...event, ...meta })),
      ...detected.map((achievement): LiveMessage => ({ ...achievement, ...meta })),
      { type: 'state_updated', ...meta, state },
    ]);
    await legsChanged(match, before.game, after.game);
    return { throw: reviewed, events: [...newEvents], state };
  }

  // Sprawdzane po warunkach z wiersza gry, a przed warunkami z logu, żeby kody błędów były przewidywalne.
  function requireSeq(match: StoredMatch, replayed: ReplayedMatch, expectedSeq: number | undefined): void {
    if (expectedSeq !== undefined && expectedSeq !== replayed.seq) {
      throw new StaleStateHttpError(match.id, expectedSeq, toState(match, replayed));
    }
  }

  function isCheckouts(match: StoredMatch): boolean {
    return match.type === 'practice' && match.practiceMode === 'checkouts';
  }

  function isSniper(match: StoredMatch): boolean {
    return match.type === 'practice' && match.practiceMode === 'sniper';
  }

  function isFinisher(match: StoredMatch): boolean {
    return match.type === 'practice' && match.practiceMode === 'finisher';
  }

  // Trening checkoutów, Snajper i Finisher mają własne komendy zamiast rzutek.
  function takesNoThrows(match: StoredMatch): boolean {
    return isCheckouts(match) || isSniper(match) || isFinisher(match);
  }

  function throwNotPending(id: string, throwId: string): HttpError {
    return new HttpError(409, 'throw_not_pending', `Throw ${throwId} in match ${id} is not waiting for review`);
  }

  function sniperTarget(game: GameState): SniperTarget {
    const target = game.type === 'practice' && game.practiceMode === 'sniper' ? game.state.targets[game.state.targetIndex] : undefined;
    if (target === undefined) {
      throw new Error('Sniper game has no current target');
    }
    return target;
  }

  function publishState(id: string, state: MatchSnapshot): void {
    hub.publish(id, [{ type: 'state_updated', matchId: id, eventSeq: state.eventSeq, state }]);
  }

  function draw(playerCount: number): number {
    return Math.min(Math.floor(random() * playerCount), playerCount - 1);
  }

  function newMatch(request: CreateMatchRequest): Omit<NewMatch, 'countsToStats'> {
    switch (request.type) {
      case 'match':
        return {
          type: request.type,
          practiceMode: null,
          startingScore: request.startingScore,
          legsToWin: request.legsToWin ?? ((request.bestOf ?? 1) + 1) / 2,
          firstPlayerIndex: draw(request.playerIds.length),
          checkoutRange: null,
          checkoutSeed: null,
          checkoutRule: null,
          sniperTargets: null,
          finisherTargets: null,
          playerIds: request.playerIds,
        };
      case 'casual':
        return {
          type: request.type,
          practiceMode: null,
          startingScore: request.startingScore,
          legsToWin: null,
          firstPlayerIndex: draw(request.playerIds.length),
          checkoutRange: null,
          checkoutSeed: null,
          checkoutRule: null,
          sniperTargets: null,
          finisherTargets: null,
          playerIds: request.playerIds,
        };
      case 'practice': {
        // Jedno losowanie na sesję. Kolejne cele silnik wylicza z ziarna, więc odtworzenie logu daje te same cele.
        const checkouts = request.practiceMode === 'checkouts';
        return {
          type: request.type,
          practiceMode: request.practiceMode,
          startingScore: null,
          legsToWin: null,
          firstPlayerIndex: null,
          checkoutRange: checkouts ? (request.checkoutRange ?? null) : null,
          checkoutSeed: checkouts ? Math.min(Math.floor(random() * (MAX_CHECKOUT_SEED + 1)), MAX_CHECKOUT_SEED) : null,
          checkoutRule: checkouts ? 'repeat_on_miss' : null,
          sniperTargets: request.practiceMode === 'sniper' && request.sniperTargets ? formatSniperTargets(request.sniperTargets) : null,
          finisherTargets:
            request.practiceMode === 'finisher' && request.finisherTargets ? formatFinisherTargets(request.finisherTargets) : null,
          playerIds: request.playerIds,
        };
      }
    }
  }

  // Próba i pominięcie mają te same warunki: tylko trwający, nieporzucony trening checkoutów. Próbę silnik sprawdza przed
  // zapisem. Jej zdarzenia (tylko checkout_triple_miss) idą przed state_updated z tym samym eventSeq, a bez zdarzeń
  // idzie samo state_updated.
  function checkoutCommand(
    id: string,
    expectedSeq: number | undefined,
    append: () => Promise<number>,
    apply?: (game: GameState) => ApplyResult<GameState>,
  ): Promise<MatchSnapshot> {
    return queue(id, async () => {
      const match = await requireMatch(id);
      if (!isCheckouts(match)) {
        throw new HttpError(409, 'not_checkouts', `Match ${id} is not a checkout practice`);
      }
      const replayed = await load(match);
      requireSeq(match, replayed, expectedSeq);
      const { abandonment, endedAt } = replayed;
      if (endedAt) {
        throw ended(id);
      }
      if (abandonment) {
        throw abandoned(id);
      }
      const newEvents = apply ? apply(replayed.game).events : [];
      const seq = await append();
      const state = await snapshot(match);
      const meta = { matchId: id, eventSeq: seq };
      hub.publish(id, [...newEvents.map((event): LiveMessage => ({ ...event, ...meta })), { type: 'state_updated', ...meta, state }]);
      return state;
    });
  }

  // Rzutka, pominięcie pola i zmiana kolejności w Snajperze. Silnik sprawdza krok przed zapisem, więc po końcu gry
  // nic się nie zapisuje. Zdarzenia domenowe idą przed state_updated, bo z nich głos czyta pole i wynik.
  // Czekające trafienie kamery należy do bieżącego gracza i pola. Rzutka i pominięcie je odrzucają (pending 'discard'),
  // a zmiana kolejności nie może ich ruszyć, więc wtedy komenda kończy się błędem turn_pending (pending 'reject').
  function sniperCommand(
    id: string,
    expectedSeq: number | undefined,
    pending: 'discard' | 'reject',
    apply: (game: GameState) => ApplyResult<GameState>,
    append: () => Promise<number>,
  ): Promise<MatchSnapshot> {
    return queue(id, async () => {
      const match = await requireMatch(id);
      if (!isSniper(match)) {
        throw new HttpError(409, 'not_sniper', `Match ${id} is not a sniper practice`);
      }
      const before = await load(match);
      requireSeq(match, before, expectedSeq);
      if (before.abandonment) {
        throw abandoned(id);
      }
      const pendingId = pendingSniperThrowId(before);
      if (pending === 'reject' && pendingId !== null) {
        throw turnPending(id);
      }
      const { events: newEvents } = apply(before.game);
      // Wpis ręczny wygrywa z kamerą: czekające trafienie odpada, zanim zapisze się krok. Przerwa między zapisami
      // zostawia tylko odrzucone trafienie, a to poprawny stan.
      const discarded: LiveMessage[] = [];
      if (pendingId !== null) {
        discarded.push({ type: 'throw_undone', matchId: id, eventSeq: await store.appendUndo(id, pendingId), throwId: pendingId });
      }
      const seq = await append();
      const state = await snapshot(match);
      const meta = { matchId: id, eventSeq: seq };
      hub.publish(id, [
        ...discarded,
        ...newEvents.map((event): LiveMessage => ({ ...event, ...meta })),
        { type: 'state_updated', ...meta, state },
      ]);
      return state;
    });
  }

  // Próba, pominięcie i zmiana kolejności w Finisherze. Silnik sprawdza krok przed zapisem, więc błąd niczego nie zapisuje.
  // Zdarzenia domenowe idą przed state_updated, jak w Snajperze.
  function finisherCommand(
    id: string,
    expectedSeq: number | undefined,
    apply: (game: GameState) => ApplyResult<GameState>,
    append: () => Promise<number>,
  ): Promise<MatchSnapshot> {
    return queue(id, async () => {
      const match = await requireMatch(id);
      if (!isFinisher(match)) {
        throw new HttpError(409, 'not_finisher', `Match ${id} is not a finisher practice`);
      }
      const before = await load(match);
      requireSeq(match, before, expectedSeq);
      if (before.abandonment) {
        throw abandoned(id);
      }
      const { events: newEvents } = apply(before.game);
      const seq = await append();
      const state = await snapshot(match);
      const meta = { matchId: id, eventSeq: seq };
      hub.publish(id, [...newEvents.map((event): LiveMessage => ({ ...event, ...meta })), { type: 'state_updated', ...meta, state }]);
      return state;
    });
  }

  // Trafienie kamery w Snajperze. Serwer porównuje je z bieżącym polem raz, przy zapisie, a log trzyma tylko decyzję.
  // Niepewne trafienie czeka na weryfikację i do tego czasu nie powstaje żaden krok.
  async function registerSniperHit(match: StoredMatch, hit: HitEvent): Promise<{ statusCode: 200 | 201; result: ThrowResult }> {
    const { id } = match;
    const before = await load(match);
    if (before.abandonment) {
      throw abandoned(id);
    }
    if (isGameFinished(before.game)) {
      throw finished(id);
    }
    if (pendingSniperThrowId(before) !== null) {
      throw turnPending(id);
    }
    let outcome: SniperHitOutcome;
    let newEvents: DomainEvent[] = [];
    if (hit.confidence < pendingConfidence) {
      outcome = { flag: { reason: hit.review?.reason ?? 'low_confidence', actor: 'system' } };
    } else {
      const success = hitsSniperTarget(sniperTarget(before.game), hit);
      newEvents = [...applyGameSniperDart(before.game, success).events];
      outcome = { success };
    }
    let appended;
    try {
      appended = await store.appendSniperHit(hit, outcome);
    } catch (error) {
      const raced = await repeatedThrow(id, hit);
      if (raced) {
        return raced;
      }
      throw error;
    }

    const { throw: record, seq } = appended;
    const after = await load(match);
    const state = toState(match, after);
    const meta = { matchId: id, eventSeq: seq };
    hub.publish(id, [
      { type: 'throw_registered', ...meta, throw: record },
      ...('flag' in outcome ? [{ type: 'throw_flagged' as const, ...meta, throw: reviewedThrow(after, record.id) }] : []),
      ...newEvents.map((event): LiveMessage => ({ ...event, ...meta })),
      { type: 'state_updated', ...meta, state },
    ]);
    return { statusCode: 201, result: { throw: record, events: newEvents, state } };
  }

  // Weryfikacja albo poprawka czekającego trafienia kamery w Snajperze. Póki trafienie czeka, żaden krok się nie
  // zapisuje, więc bieżące pole jest tym, w które rzucono.
  async function verifySniperHit(match: StoredMatch, throwId: string, hit: Hit, expectedSeq: number | undefined): Promise<ReviewResult> {
    const { id } = match;
    const before = await load(match);
    if (!before.log.throws.has(throwId)) {
      throw notFound(`Throw ${throwId} in match ${id}`);
    }
    requireSeq(match, before, expectedSeq);
    if (before.abandonment) {
      throw abandoned(id);
    }
    if (pendingSniperThrowId(before) !== throwId) {
      throw throwNotPending(id, throwId);
    }
    const success = hitsSniperTarget(sniperTarget(before.game), hit);
    const { events: newEvents } = applyGameSniperDart(before.game, success);
    const seq = await store.appendSniperVerify(id, throwId, hit, success);
    return publishReview(match, before, 'throw_verified', throwId, seq, newEvents, []);
  }

  // Tylko mecz 1v1 i tylko zapisane profile, które mają już za sobą inny ukończony mecz 1v1.
  async function achievements(
    match: StoredMatch,
    earlierEvents: readonly DomainEvent[],
    newEvents: readonly DomainEvent[],
  ): Promise<DetectedAchievement[]> {
    if (match.type !== 'match' || !newEvents.some((event) => event.type === 'turn_completed')) {
      return [];
    }
    const reference = new Map<string, PlayerRecords>();
    const eligible = new Set<string>();
    for (const player of match.players) {
      if (player.guest) {
        continue;
      }
      const { finishedMatches, records } = await references.forPlayer(player.id, match.id);
      reference.set(player.id, records);
      if (finishedMatches > 0) {
        eligible.add(player.id);
      }
    }
    if (eligible.size === 0) {
      return [];
    }
    const playerIds = match.players.map((player) => player.id);
    return detectAchievements({ reference, earlierEvents, newEvents, playerIds, eligible });
  }

  // null, gdy eventId jest wolny. Rzutka z innej gry albo taka, której same nie uznaje za powtórzenie, to konflikt.
  // Ponowne wysłanie niczego nie zapisuje i niczego nie rozgłasza, nawet gdy rzutkę cofnięto albo gra już się skończyła.
  async function idempotentReply(id: string, eventId: string, same: (stored: ThrowRecord) => boolean) {
    const stored = await store.findThrowByEventId(eventId);
    if (!stored) {
      return null;
    }
    if (stored.matchId !== id) {
      throw new HttpError(409, 'event_id_conflict', `Event ${eventId} is already stored for another match`);
    }
    if (!same(stored)) {
      throw new HttpError(409, 'event_id_conflict', `Event ${eventId} is already stored with a different hit`);
    }
    return { stored, state: await snapshot(await requireMatch(id)) };
  }

  async function repeatedThrow(id: string, hit: HitEvent) {
    const same = (stored: ThrowRecord) =>
      stored.source === hit.source &&
      stored.sequence === hit.sequence &&
      stored.segment === hit.segment &&
      stored.multiplier === hit.multiplier &&
      stored.confidence === hit.confidence &&
      stored.detectedAt === hit.detectedAt &&
      stored.photoId === hit.photoId &&
      isDeepStrictEqual(stored.review, hit.review);
    const repeated = await idempotentReply(id, hit.eventId, same);
    return repeated ? { statusCode: 200 as const, result: { throw: repeated.stored, events: [], state: repeated.state } } : null;
  }

  // eventId reszty Missów niesie pierwsza z nich.
  async function repeatedRestMiss(id: string, eventId: string) {
    const same = (stored: ThrowRecord) => stored.source === REST_MISS_SOURCE && stored.segment === MISS_SEGMENT && stored.multiplier === 0;
    const repeated = await idempotentReply(id, eventId, same);
    return repeated ? { statusCode: 200 as const, result: { throws: [], events: [], state: repeated.state } } : null;
  }

  return {
    async create(request) {
      const found = await store.findPlayers(request.playerIds);
      const players = request.playerIds.flatMap((id) => found.filter((player) => player.id === id));
      const unknown = request.playerIds.filter((id) => !found.some((player) => player.id === id));
      if (unknown.length > 0) {
        throw new HttpError(400, 'unknown_player', `Unknown player: ${unknown.join(', ')}`);
      }
      const match = newMatch(request);
      const config = gameConfig({ ...match, id: 'new', players });
      createGame(config); // odrzuca złą konfigurację, zanim cokolwiek zapiszemy
      const id = await store.createMatch({ ...match, countsToStats: countsToStats(config) });
      return snapshot(await requireMatch(id));
    },

    async get(id) {
      return snapshot(await requireMatch(id));
    },

    registerThrow(id, body) {
      return queue(id, async () => {
        const match = await requireMatch(id);
        if (isCheckouts(match) || isFinisher(match)) {
          throw throwsNotAllowed(id);
        }
        const parsed = HitEvent.safeParse(body);
        if (!parsed.success) {
          throw invalidRequest(parsed.error.issues);
        }
        const hit = parsed.data;
        if (hit.matchId !== id) {
          throw new HttpError(400, 'match_mismatch', `Hit matchId ${hit.matchId} does not match the URL match ${id}`);
        }
        const repeated = await repeatedThrow(id, hit);
        if (repeated) {
          return repeated;
        }
        if (isSniper(match)) {
          return registerSniperHit(match, hit);
        }

        const before = await load(match);
        if (before.endedAt) {
          throw ended(id);
        }
        if (before.abandonment) {
          throw abandoned(id);
        }
        const flag: ThrowFlag | null =
          hit.confidence < pendingConfidence ? { reason: hit.review?.reason ?? 'low_confidence', actor: 'system' } : null;
        // Rzutka nie ma jeszcze id, więc silnik sprawdza ją pod zastępczym. Błąd silnika niczego nie zapisuje.
        const unsaved = 'unsaved';
        const steps: ThrowLogStep[] = [{ type: 'throw', throwId: unsaved, hit: { segment: hit.segment, multiplier: hit.multiplier } }];
        if (flag) {
          steps.push({ type: 'flag', throwId: unsaved });
        }
        // Zdarzenia rzutki dochodzą na końcu. Oznaczona nie daje żadnych, bo oznaczenie zdejmuje tylko ją samą.
        const newEvents = replayLog(match, before.log, steps).events.slice(before.events.length);
        const detected = await achievements(match, before.events, newEvents);
        let appended;
        try {
          appended = await store.appendThrow(hit, flag);
        } catch (error) {
          // Ten sam eventId mógł równolegle trafić do innej gry. Wtedy decyduje zapisana rzutka.
          const raced = await repeatedThrow(id, hit);
          if (raced) {
            return raced;
          }
          throw error;
        }

        const { throw: record, seq } = appended;
        const after = await load(match);
        finishChanged(match, before.game, after.game);
        const state = toState(match, after);
        const meta = { matchId: id, eventSeq: seq };
        hub.publish(id, [
          { type: 'throw_registered', ...meta, throw: record },
          ...(flag ? [{ type: 'throw_flagged' as const, ...meta, throw: reviewedThrow(after, record.id) }] : []),
          ...newEvents.map((event): LiveMessage => ({ ...event, ...meta })),
          ...detected.map((achievement): LiveMessage => ({ ...achievement, ...meta })),
          { type: 'state_updated', ...meta, state },
        ]);
        await legsChanged(match, before.game, after.game);
        return { statusCode: 201 as const, result: { throw: record, events: newEvents, state } };
      });
    },

    registerCheckoutAttempt(id, success, tripleMiss, expectedSeq) {
      return checkoutCommand(
        id,
        expectedSeq,
        () => store.appendCheckoutAttempt(id, success, tripleMiss),
        (game) => applyGameCheckoutAttempt(game, success, tripleMiss),
      );
    },

    registerCheckoutSkip(id, expectedSeq) {
      return checkoutCommand(id, expectedSeq, () => store.appendCheckoutSkip(id));
    },

    registerSniperDart(id, hit, tripleMiss, expectedSeq) {
      return sniperCommand(
        id,
        expectedSeq,
        'discard',
        (game) => applyGameSniperDart(game, hit, tripleMiss),
        () => store.appendSniperDart(id, hit, tripleMiss),
      );
    },

    registerSniperSkip(id, expectedSeq) {
      return sniperCommand(id, expectedSeq, 'discard', applyGameSniperSkip, () => store.appendSniperSkip(id));
    },

    reorderSniper(id, order, expectedSeq) {
      return sniperCommand(
        id,
        expectedSeq,
        'reject',
        (game) =>
          'playerIds' in order ? applyGameSniperReorderPlayers(game, order.playerIds) : applyGameSniperReorderTargets(game, order.targets),
        () => store.appendSniperOrder(id, order),
      );
    },

    registerFinisherAttempt(id, success, expectedSeq) {
      return finisherCommand(
        id,
        expectedSeq,
        (game) => applyGameFinisherAttempt(game, success),
        () => store.appendFinisherAttempt(id, success),
      );
    },

    registerFinisherSkip(id, expectedSeq) {
      return finisherCommand(id, expectedSeq, applyGameFinisherSkip, () => store.appendFinisherSkip(id));
    },

    reorderFinisher(id, order, expectedSeq) {
      return finisherCommand(
        id,
        expectedSeq,
        (game) =>
          'playerIds' in order
            ? applyGameFinisherReorderPlayers(game, order.playerIds)
            : applyGameFinisherReorderTargets(game, order.targets),
        () => store.appendFinisherOrder(id, order),
      );
    },

    restMiss(id, request) {
      return queue(id, async () => {
        const match = await requireMatch(id);
        if (takesNoThrows(match)) {
          throw throwsNotAllowed(id);
        }
        // Przed expectedSeq, bo powtórzona komenda widzi już seq po własnym zapisie.
        const repeated = await repeatedRestMiss(id, request.eventId);
        if (repeated) {
          return repeated;
        }

        const replayed = await load(match);
        requireSeq(match, replayed, request.expectedSeq);
        const { game, events, abandonment, endedAt } = replayed;
        if (endedAt) {
          throw ended(id);
        }
        if (abandonment) {
          throw abandoned(id);
        }
        if (isGameFinished(game)) {
          throw finished(id);
        }
        // Reszta Missów dopełnia turę dopiero po weryfikacji, bo zweryfikowana rzutka może ją zamknąć.
        if (replayed.awaitingReview) {
          throw turnPending(id);
        }
        // Miss nie daje busta ani końca gry, więc tylko ostatni zamyka turę i tylko on może dać zdarzenia.
        const count = DARTS_PER_TURN - toState(match, replayed).currentDarts.length;
        let after = game;
        const newEvents: DomainEvent[] = [];
        for (let index = 0; index < count; index++) {
          const applied = applyGameThrow(after, { segment: MISS_SEGMENT, multiplier: 0 });
          after = applied.state;
          newEvents.push(...applied.events);
        }
        const detected = await achievements(match, events, newEvents);
        const detectedAt = new Date(now()).toISOString();
        const hits = Array.from({ length: count }, (_, sequence): NewThrow => ({
          eventId: sequence === 0 ? request.eventId : randomUUID(),
          matchId: id,
          source: REST_MISS_SOURCE,
          sequence,
          segment: MISS_SEGMENT,
          multiplier: 0,
          confidence: 1,
          detectedAt,
        }));
        let appended;
        try {
          appended = await store.appendThrows(hits);
        } catch (error) {
          const raced = await repeatedRestMiss(id, request.eventId);
          if (raced) {
            return raced;
          }
          throw error;
        }

        const state = await snapshot(match);
        // Zdarzenia domenowe mają eventSeq ostatniego state_updated, bo na nim głos czyta wynik, a panel pokazuje ostatnią turę.
        const meta = { matchId: id, eventSeq: state.eventSeq };
        hub.publish(id, [
          ...appended.throws.map((record, index): LiveMessage => ({
            type: 'throw_registered',
            matchId: id,
            eventSeq: appended.seqs[index] ?? state.eventSeq,
            throw: record,
          })),
          ...newEvents.map((event): LiveMessage => ({ ...event, ...meta })),
          ...detected.map((achievement): LiveMessage => ({ ...achievement, ...meta })),
          { type: 'state_updated', ...meta, state },
        ]);
        await legsChanged(match, game, after);
        return { statusCode: 201 as const, result: { throws: appended.throws, events: newEvents, state } };
      });
    },

    undo(id, expectedSeq) {
      return queue(id, async () => {
        const match = await requireMatch(id);
        const replayed = await load(match);
        requireSeq(match, replayed, expectedSeq);
        const { reviewed, checkoutSteps, game: before, abandonment, endedAt } = replayed;
        if (endedAt) {
          throw ended(id);
        }
        if (abandonment) {
          throw abandoned(id);
        }
        // Cofnięcie próby albo pominięcia przywraca poprzedni cel, bo cel zależy tylko od ziarna i liczby losowań.
        if (isCheckouts(match)) {
          const last = checkoutSteps.at(-1);
          if (!last) {
            throw new HttpError(409, 'nothing_to_undo', `Match ${id} has no checkout attempt or skip to undo`);
          }
          await (last.type === 'attempt' ? store.appendCheckoutUndo(id) : store.appendCheckoutSkipUndo(id));
          const state = await snapshot(match);
          publishState(id, state);
          return { undoneThrowId: null, state };
        }
        // Cofnięcie w blokadzie otwiera zakończoną grę z powrotem, jak w X01.
        if (isSniper(match)) {
          requireUnlocked(id, replayed);
          // Czekające trafienie kamery odpada jako pierwsze, a kroki zostają bez zmian.
          const pendingId = pendingSniperThrowId(replayed);
          if (pendingId !== null) {
            const seq = await store.appendUndo(id, pendingId);
            const state = await snapshot(match);
            const meta = { matchId: id, eventSeq: seq };
            hub.publish(id, [
              { type: 'throw_undone', ...meta, throwId: pendingId },
              { type: 'state_updated', ...meta, state },
            ]);
            return { undoneThrowId: pendingId, state };
          }
          const last = effectiveSniperSteps(replayed.log).at(-1);
          if (last === undefined) {
            throw new HttpError(409, 'nothing_to_undo', `Match ${id} has no sniper dart, skip or reorder to undo`);
          }
          await store.appendSniperUndo(id);
          const state = await snapshot(match);
          publishState(id, state);
          return { undoneThrowId: last.entry.type === 'sniper_dart' ? last.entry.throwId : null, state };
        }
        requireUnlocked(id, replayed);
        if (isFinisher(match)) {
          if (effectiveFinisherSteps(replayed.log).length === 0) {
            throw new HttpError(409, 'nothing_to_undo', `Match ${id} has no finisher attempt, skip or reorder to undo`);
          }
          await store.appendFinisherUndo(id);
          const state = await snapshot(match);
          publishState(id, state);
          return { undoneThrowId: null, state };
        }
        // Ostatnia rzutka z logu, także czekająca na weryfikację albo nieliczona.
        const last = reviewed.at(-1);
        if (!last) {
          throw new HttpError(409, 'nothing_to_undo', `Match ${id} has no throw to undo`);
        }
        const seq = await guardedWrite(match, before, () => store.appendUndo(id, last.id));
        const after = await load(match);
        finishChanged(match, before, after.game);
        const state = toState(match, after);
        const meta = { matchId: id, eventSeq: seq };
        hub.publish(id, [
          { type: 'throw_undone', ...meta, throwId: last.id },
          { type: 'state_updated', ...meta, state },
        ]);
        await legsChanged(match, before, after.game);
        return { undoneThrowId: last.id, state };
      });
    },

    abandon(id, request) {
      return queue(id, async () => {
        const match = await requireMatch(id);
        if (!match.players.some((player) => player.id === request.playerId)) {
          throw new HttpError(400, 'not_a_participant', `Player ${request.playerId} does not play in match ${id}`);
        }
        const replayed = await load(match);
        requireSeq(match, replayed, request.expectedSeq);
        const { game, abandonment, endedAt } = replayed;
        if (isGameFinished(game)) {
          throw finished(id);
        }
        if (endedAt) {
          throw ended(id);
        }
        if (abandonment) {
          throw abandoned(id);
        }
        await store.appendAbandon(id, request.playerId, request.reason ?? null);
        const state = await snapshot(match);
        publishState(id, state);
        return state;
      });
    },

    resume(id, expectedSeq) {
      return queue(id, async () => {
        const match = await requireMatch(id);
        const replayed = await load(match);
        requireSeq(match, replayed, expectedSeq);
        const { abandonment } = replayed;
        if (!abandonment) {
          throw new HttpError(409, 'match_not_abandoned', `Match ${id} is not abandoned`);
        }
        // Wznowienie zamieniłoby walkower z powrotem w rozgrywany mecz. Wycofanie zapisuje pod kluczem tego meczu,
        // więc nie wejdzie między to sprawdzenie a zapis.
        if (match.tournament !== null) {
          const players = new Set(match.players.map((player) => player.id));
          const log = await store.loadTournamentLog(match.tournament.id);
          if (log.some((entry) => entry.type === 'player_withdrawn' && players.has(entry.playerId))) {
            throw new HttpError(409, 'player_withdrawn', `A player of match ${id} has withdrawn from the tournament`);
          }
        }
        await store.appendResume(id);
        const state = await snapshot(match);
        publishState(id, state);
        return state;
      });
    },

    endPractice(id, expectedSeq) {
      return queue(id, async () => {
        const match = await requireMatch(id);
        if (match.type !== 'practice') {
          throw new HttpError(409, 'not_practice', `Match ${id} is not a practice session`);
        }
        // Snajper i Finisher kończą się ostatnim celem albo porzuceniem.
        if (isSniper(match)) {
          throw new HttpError(409, 'not_endable', `Match ${id} is a sniper practice and ends with its last target`);
        }
        if (isFinisher(match)) {
          throw new HttpError(409, 'not_endable', `Match ${id} is a finisher practice and ends with its last target`);
        }
        const replayed = await load(match);
        requireSeq(match, replayed, expectedSeq);
        const { game, throws, checkoutSteps, abandonment, endedAt } = replayed;
        if (endedAt) {
          throw ended(id);
        }
        if (isGameFinished(game)) {
          throw finished(id);
        }
        if (abandonment) {
          throw abandoned(id);
        }
        // Koniec treningu zamyka sesję z liczonymi rzutkami, więc czekające trzeba najpierw zweryfikować.
        if (replayed.awaitingReview) {
          throw turnPending(id);
        }
        // Same pominięcia nie wystarczą, bo nie są próbami.
        if (isCheckouts(match) && !checkoutSteps.some((step) => step.type === 'attempt')) {
          throw new HttpError(409, 'nothing_to_end', `Match ${id} has no checkout attempt yet`);
        }
        if (!isCheckouts(match) && throws.length === 0) {
          throw new HttpError(409, 'nothing_to_end', `Match ${id} has no throw yet`);
        }
        await store.appendPracticeEnd(id);
        const state = await snapshot(match);
        publishState(id, state);
        return state;
      });
    },

    flag(id, throwId, expectedSeq) {
      return queue(id, async () => {
        const { match, before } = await reviewCommand(await requireMatch(id), throwId, expectedSeq, { type: 'flag', throwId });
        const seq = await guardedWrite(match, before.game, () => store.appendFlag(id, throwId, 'manual', 'player'));
        return publishReview(match, before, 'throw_flagged', throwId, seq, [], []);
      });
    },

    verify(id, throwId, { segment, multiplier, expectedSeq }) {
      return queue(id, async () => {
        const hit = { segment, multiplier };
        const stored = await requireMatch(id);
        if (isSniper(stored)) {
          return verifySniperHit(stored, throwId, hit, expectedSeq);
        }
        const { match, before, checked } = await reviewCommand(stored, throwId, expectedSeq, { type: 'verify', throwId, hit });
        // Weryfikacja tylko dolicza rzutki czekające w otwartej turze, więc wcześniejsze zdarzenia się nie zmieniają.
        const newEvents = checked.events.slice(before.events.length);
        const detected = await achievements(match, before.events, newEvents);
        const seq = await store.appendVerify(id, throwId, hit, 'player');
        return publishReview(match, before, 'throw_verified', throwId, seq, newEvents, detected);
      });
    },

    async reviewQueue(id) {
      const replayed = await load(await requireMatch(id));
      return { matchId: id, eventSeq: replayed.seq, throws: replayed.reviewed.filter((entry) => entry.status === 'pending') };
    },

    async list(query) {
      const items: MatchListItem[] = [];
      const matches = await store.listMatches({
        types: query.type === undefined ? undefined : [query.type],
        playerId: query.playerId,
        tournamentId: query.tournamentId,
      });
      // Status wynika z odtworzenia, więc ten filtr działa dopiero po nim.
      for (const { match, replay } of await cache.many(matches)) {
        const { abandonment, endedAt, updatedAt } = replay;
        const state = toState(match, replay);
        if (query.status === 'unfinished' && (state.status === 'finished' || state.status === 'ended')) {
          continue;
        }
        const {
          id,
          type,
          practiceMode,
          startingScore,
          legsToWin,
          createdAt,
          status,
          currentPlayerId,
          legIndex,
          players,
          freeRun,
          checkouts,
          sniper,
          finisher,
          winnerId,
          placements,
          tournament,
        } = state;
        items.push({
          id,
          type,
          practiceMode,
          startingScore,
          legsToWin,
          createdAt,
          status,
          abandonment,
          currentPlayerId,
          legIndex,
          players,
          freeRun,
          checkouts,
          sniper,
          finisher,
          winnerId,
          placements,
          endedAt,
          tournament,
          updatedAt,
        });
      }
      return items.sort((a, b) => (a.updatedAt === b.updatedAt ? a.id.localeCompare(b.id) : b.updatedAt.localeCompare(a.updatedAt)));
    },

    // W kolejce gry, więc pierwszy state_updated nie wyprzedzi ani nie zdubluje wiadomości z równoległej komendy.
    subscribe(id, socket) {
      return queue(id, async () => {
        const match = await store.findMatch(id);
        if (!match) {
          return null;
        }
        const state = await snapshot(match);
        const unsubscribe = hub.subscribe(id, socket);
        sendTo(socket, [{ type: 'state_updated', matchId: id, eventSeq: state.eventSeq, state }]);
        return unsubscribe;
      });
    },

    async publishState(id) {
      publishState(id, await snapshot(await requireMatch(id)));
    },
  };
}
