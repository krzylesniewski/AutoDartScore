import {
  dartsInCurrentLeg,
  isGameFinished,
  replayGame,
  replayThrowLog,
  type CheckoutStep,
  type FinisherStep,
  type GameConfig,
  type GameState,
  type SniperStep,
  type ThrowLogStep,
} from '@autoscore/engine';
import {
  StartingScore,
  type Abandonment,
  type DomainEvent,
  type MatchSnapshot,
  type ReviewedThrow,
  type ThrowRecord,
  type ThrowReview,
} from '@autoscore/schema';
import { parseFinisherTargets } from './finisher-targets.js';
import { parseSniperTargets } from './sniper-targets.js';
import type { LogEntry, MatchLog, StoredMatch } from './store/store.js';

// Próby i pominięcia checkoutu, które nadal się liczą, w kolejności z logu. Każde cofnięcie zdejmuje ostatni krok,
// który musi być tego samego rodzaju co cofnięcie.
export function effectiveCheckoutSteps(log: MatchLog): CheckoutStep[] {
  const steps: CheckoutStep[] = [];
  for (const entry of log.entries) {
    if (entry.type === 'checkout_attempt') {
      steps.push(
        entry.tripleMiss ? { type: 'attempt', success: entry.success, tripleMiss: true } : { type: 'attempt', success: entry.success },
      );
    } else if (entry.type === 'checkout_skipped') {
      steps.push({ type: 'skip' });
    } else if (entry.type === 'checkout_attempt_undone' && steps.pop()?.type !== 'attempt') {
      throw new Error(`Corrupt log: checkout_attempt_undone at seq ${entry.seq} does not match the last effective attempt`);
    } else if (entry.type === 'checkout_skip_undone' && steps.pop()?.type !== 'skip') {
      throw new Error(`Corrupt log: checkout_skip_undone at seq ${entry.seq} does not match the last effective skip`);
    }
  }
  return steps;
}

export interface LoggedSniperStep {
  readonly step: SniperStep;
  readonly entry: LogEntry;
}

// Kroki Snajpera, które nadal się liczą, w kolejności z logu. Jeden rodzaj cofnięcia wystarcza, bo cofnięcie zawsze
// zdejmuje ostatni krok: rzutkę, pominięcie albo zmianę kolejności.
export function effectiveSniperSteps(log: MatchLog): LoggedSniperStep[] {
  const steps: LoggedSniperStep[] = [];
  for (const entry of log.entries) {
    if (entry.type === 'sniper_dart') {
      steps.push({
        step: entry.tripleMiss ? { type: 'dart', hit: entry.hit, tripleMiss: true } : { type: 'dart', hit: entry.hit },
        entry,
      });
    } else if (entry.type === 'sniper_skipped') {
      steps.push({ step: { type: 'skip' }, entry });
    } else if (entry.type === 'sniper_players_reordered') {
      steps.push({ step: { type: 'reorder_players', playerIds: entry.playerIds }, entry });
    } else if (entry.type === 'sniper_targets_reordered') {
      steps.push({ step: { type: 'reorder_targets', targets: entry.targets }, entry });
    } else if (entry.type === 'sniper_step_undone' && steps.pop() === undefined) {
      throw new Error(`Corrupt log: sniper_step_undone at seq ${entry.seq} has no step to undo`);
    }
  }
  return steps;
}

export interface LoggedFinisherStep {
  readonly step: FinisherStep;
  readonly entry: LogEntry;
}

// Kroki Finishera, które nadal się liczą, w kolejności z logu. Cofnięcie zdejmuje ostatni krok dowolnego rodzaju.
export function effectiveFinisherSteps(log: MatchLog): LoggedFinisherStep[] {
  const steps: LoggedFinisherStep[] = [];
  for (const entry of log.entries) {
    if (entry.type === 'finisher_attempt') {
      steps.push({ step: { type: 'attempt', success: entry.success }, entry });
    } else if (entry.type === 'finisher_skipped') {
      steps.push({ step: { type: 'skip' }, entry });
    } else if (entry.type === 'finisher_players_reordered') {
      steps.push({ step: { type: 'reorder_players', playerIds: entry.playerIds }, entry });
    } else if (entry.type === 'finisher_targets_reordered') {
      steps.push({ step: { type: 'reorder_targets', targets: entry.targets }, entry });
    } else if (entry.type === 'finisher_step_undone' && steps.pop() === undefined) {
      throw new Error(`Corrupt log: finisher_step_undone at seq ${entry.seq} has no step to undo`);
    }
  }
  return steps;
}

// Otwarte porzucenie albo null, gdy gra nie jest porzucona.
export function abandonment(log: MatchLog): Abandonment | null {
  let open: Abandonment | null = null;
  for (const entry of log.entries) {
    if (entry.type === 'match_abandoned') {
      if (open) {
        throw new Error(`Corrupt log: match_abandoned at seq ${entry.seq} while the match is already abandoned`);
      }
      open = { playerId: entry.playerId, reason: entry.reason, at: entry.createdAt };
    } else if (entry.type === 'match_resumed') {
      if (!open) {
        throw new Error(`Corrupt log: match_resumed at seq ${entry.seq} without an open abandonment`);
      }
      open = null;
    }
  }
  return open;
}

export type GameTimes = Pick<MatchSnapshot, 'startedAt' | 'legStartedAt' | 'pausedMs' | 'legPausedMs'>;

// Przerwy od porzucenia do wznowienia. Otwarte porzucenie jeszcze nie jest przerwą, bo nie wiadomo, kiedy się skończy.
export function closedPauses(log: MatchLog): { start: number; end: number }[] {
  const pauses: { start: number; end: number }[] = [];
  let start: number | null = null;
  for (const entry of log.entries) {
    if (entry.type === 'match_abandoned') {
      start = Date.parse(entry.createdAt);
    } else if (entry.type === 'match_resumed' && start !== null) {
      pauses.push({ start, end: Date.parse(entry.createdAt) });
      start = null;
    }
  }
  return pauses;
}

// Liczy się tylko część przerwy po starcie, więc przerwa przed pierwszą rzutką lega nie wydłuża lega.
function pausedSince(pauses: readonly { start: number; end: number }[], from: string | null): number {
  if (from === null) {
    return 0;
  }
  const fromMs = Date.parse(from);
  return pauses.reduce((sum, { start, end }) => sum + Math.max(0, end - Math.max(start, fromMs)), 0);
}

// Czasy gry i bieżącego lega wyłącznie z receivedAt rzutek i createdAt wpisów w logu.
export function gameTimes(log: MatchLog, throws: readonly ThrowRecord[], game: GameState): GameTimes {
  const startedAt = throws[0]?.receivedAt ?? null;
  const legDarts = dartsInCurrentLeg(game);
  const legStartedAt = legDarts > 0 ? (throws[throws.length - legDarts]?.receivedAt ?? null) : null;
  const pauses = closedPauses(log);
  return { startedAt, legStartedAt, pausedMs: pausedSince(pauses, startedAt), legPausedMs: pausedSince(pauses, legStartedAt) };
}

// Snajper i Finisher nie mają rzutek ani legów, więc gra i jedyny leg zaczynają się od pierwszej rzutki, próby albo
// pominięcia, które nadal się liczą. Zmiana kolejności przed pierwszym takim krokiem nie uruchamia zegara.
function stepTimes(log: MatchLog, steps: readonly (LoggedSniperStep | LoggedFinisherStep)[]): GameTimes {
  const first = steps.find(({ step }) => step.type === 'dart' || step.type === 'attempt' || step.type === 'skip');
  const startedAt = first?.entry.createdAt ?? null;
  const pausedMs = pausedSince(closedPauses(log), startedAt);
  return { startedAt, legStartedAt: startedAt, pausedMs, legPausedMs: pausedMs };
}

// Czas zakończenia treningu albo null, gdy trening trwa.
export function practiceEndedAt(log: MatchLog): string | null {
  let endedAt: string | null = null;
  for (const entry of log.entries) {
    if (entry.type === 'practice_ended') {
      if (endedAt) {
        throw new Error(`Corrupt log: practice_ended at seq ${entry.seq} while the practice is already ended`);
      }
      endedAt = entry.createdAt;
    }
  }
  return endedAt;
}

export function lastSeq(log: MatchLog): number {
  return log.entries.at(-1)?.seq ?? 0;
}

export function lastActivityAt(log: MatchLog, match: StoredMatch): string {
  return log.entries.at(-1)?.createdAt ?? match.createdAt;
}

function required<T>(value: T | null, field: string, matchId: string): T {
  if (value === null) {
    throw new Error(`Corrupt match ${matchId}: ${field} is missing`);
  }
  return value;
}

// Tylko pola, z których powstaje konfiguracja silnika. Dzięki temu da się ją sprawdzić przed zapisem gry.
export type MatchSetup = Omit<StoredMatch, 'countsToStats' | 'createdAt' | 'tournament'>;

export function gameConfig(match: MatchSetup): GameConfig {
  const playerIds = match.players.map((player) => player.id);
  switch (match.type) {
    case 'match': {
      const [first, second] = playerIds;
      const firstPlayerIndex = required(match.firstPlayerIndex, 'first_player_index', match.id);
      if (firstPlayerIndex !== 0 && firstPlayerIndex !== 1) {
        throw new Error(`Corrupt match ${match.id}: first_player_index ${firstPlayerIndex} in a 1v1 match`);
      }
      return {
        type: 'match',
        playerIds: [required(first ?? null, 'player 0', match.id), required(second ?? null, 'player 1', match.id)],
        startingScore: StartingScore.parse(match.startingScore),
        legsToWin: required(match.legsToWin, 'legs_to_win', match.id),
        firstPlayerIndex,
      };
    }
    case 'casual':
      return {
        type: 'casual',
        playerIds,
        startingScore: StartingScore.parse(match.startingScore),
        firstPlayerIndex: required(match.firstPlayerIndex, 'first_player_index', match.id),
      };
    case 'practice': {
      const playerId = required(playerIds[0] ?? null, 'player 0', match.id);
      const practiceMode = required(match.practiceMode, 'practice_mode', match.id);
      switch (practiceMode) {
        case 'solo_501':
        case 'free_run':
          return { type: 'practice', practiceMode, playerId };
        case 'checkouts':
          return {
            type: 'practice',
            practiceMode,
            playerId,
            range: required(match.checkoutRange, 'checkout_range', match.id),
            seed: required(match.checkoutSeed, 'checkout_seed', match.id),
            rule: required(match.checkoutRule, 'checkout_rule', match.id),
          };
        case 'sniper':
          return {
            type: 'practice',
            practiceMode,
            playerIds,
            targets: parseSniperTargets(required(match.sniperTargets, 'sniper_targets', match.id), match.id),
          };
        case 'finisher':
          return {
            type: 'practice',
            practiceMode,
            playerIds,
            targets: parseFinisherTargets(required(match.finisherTargets, 'finisher_targets', match.id), match.id),
          };
      }
    }
  }
}

interface LoggedStep {
  readonly step: ThrowLogStep;
  readonly entry: LogEntry;
}

// Kroki silnika z wpisów rzutek, cofnięć, oznaczeń i weryfikacji, każdy razem ze swoim wpisem.
// Porzucenie, wznowienie i koniec treningu nie zmieniają rzutek.
function throwLogSteps(log: MatchLog): LoggedStep[] {
  const steps: LoggedStep[] = [];
  for (const entry of log.entries) {
    switch (entry.type) {
      case 'throw': {
        const record = log.throws.get(entry.throwId);
        if (!record) {
          throw new Error(`Corrupt log: throw ${entry.throwId} at seq ${entry.seq} is missing`);
        }
        const { segment, multiplier } = record;
        steps.push({ step: { type: 'throw', throwId: entry.throwId, hit: { segment, multiplier } }, entry });
        break;
      }
      case 'undo':
        steps.push({ step: { type: 'undo', throwId: entry.throwId }, entry });
        break;
      case 'throw_flagged':
        steps.push({ step: { type: 'flag', throwId: entry.throwId }, entry });
        break;
      case 'throw_verified':
        steps.push({ step: { type: 'verify', throwId: entry.throwId, hit: entry.hit }, entry });
        break;
      default:
        break;
    }
  }
  return steps;
}

// Ostatnie oznaczenie każdej rzutki i weryfikacja po nim. Kandydaci, klatki i czubek pochodzą z trafienia.
// Silnik odrzuca weryfikację bez oznaczenia, więc tu każda weryfikacja ma już swoje oznaczenie.
function throwReviews(log: MatchLog): Map<string, ThrowReview> {
  const reviews = new Map<string, ThrowReview>();
  for (const entry of log.entries) {
    if (entry.type === 'throw_flagged') {
      const { candidates = [], frames, tip } = log.throws.get(entry.throwId)?.review ?? {};
      reviews.set(entry.throwId, {
        reason: entry.reason,
        flaggedBy: entry.actor,
        candidates,
        ...(frames === undefined ? {} : { frames }),
        ...(tip === undefined ? {} : { tip }),
        resolved: null,
      });
    } else if (entry.type === 'throw_verified') {
      const review = reviews.get(entry.throwId);
      if (review) {
        reviews.set(entry.throwId, { ...review, resolved: { ...entry.hit, by: entry.actor, at: entry.createdAt } });
      }
    }
  }
  return reviews;
}

// Rzutki kamery w Snajperze: potwierdzone, czyli powiązane z krokami, które nadal się liczą, i na końcu otwarta,
// czekająca na weryfikację. Odrzucone (undo) i te z cofniętym krokiem odpadają. Decyzję o trafieniu w pole
// trzyma krok, więc tu nic się nie przelicza.
function sniperThrows(
  log: MatchLog,
  steps: readonly LoggedSniperStep[],
  reviews: ReadonlyMap<string, ThrowReview>,
): { reviewed: ReviewedThrow[]; pending: ReviewedThrow | null } {
  const view = (throwId: string, entry: LogEntry, confirmed: boolean): ReviewedThrow => {
    const stored = log.throws.get(throwId);
    if (!stored) {
      throw new Error(`Corrupt log: throw ${throwId} at seq ${entry.seq} is missing`);
    }
    const review = reviews.get(throwId) ?? null;
    const reading = { segment: stored.segment, multiplier: stored.multiplier };
    const resolved = review?.resolved;
    return {
      id: throwId,
      sequence: stored.sequence,
      source: stored.source,
      confidence: stored.confidence,
      reading,
      value: confirmed && resolved ? { segment: resolved.segment, multiplier: resolved.multiplier } : reading,
      status: confirmed ? 'confirmed' : 'pending',
      scoring: confirmed ? 'counted' : 'waiting',
      review,
      ...(stored.photoId === undefined ? {} : { photoId: stored.photoId }),
    };
  };
  const reviewed = steps.flatMap(({ entry }) =>
    entry.type === 'sniper_dart' && entry.throwId !== null ? [view(entry.throwId, entry, true)] : [],
  );
  let open: Extract<LogEntry, { type: 'throw_flagged' }> | null = null;
  for (const entry of log.entries) {
    if (entry.type === 'throw_flagged') {
      if (open) {
        throw new Error(`Corrupt log: throw_flagged at seq ${entry.seq} while throw ${open.throwId} is pending`);
      }
      open = entry;
    } else if ((entry.type === 'throw_verified' || entry.type === 'undo') && entry.throwId === open?.throwId) {
      open = null;
    }
  }
  return { reviewed, pending: open && view(open.throwId, open, false) };
}

// Id trafienia kamery, które w Snajperze czeka na weryfikację, albo null. W innych trybach zawsze null.
export function pendingSniperThrowId({ game, lastTurnThrows }: Pick<ReplayedMatch, 'game' | 'lastTurnThrows'>): string | null {
  return game.type === 'practice' && game.practiceMode === 'sniper' ? (lastTurnThrows[0]?.id ?? null) : null;
}

// Wszystko, co wynika z jednego logu gry. Wartości z pamięci podręcznej są wspólne dla żądań, więc nic ich nie zmienia.
export interface ReplayedMatch {
  readonly log: MatchLog;
  readonly seq: number;
  // Liczone rzutki w kolejności liczenia, jedna na każdą rzutkę ze zdarzeń. Wartość rzutki bierze się ze zdarzeń,
  // bo segment i mnożnik rekordu to pierwotny odczyt.
  readonly throws: readonly ThrowRecord[];
  readonly checkoutSteps: readonly CheckoutStep[];
  readonly sniperSteps: readonly SniperStep[];
  readonly game: GameState;
  readonly events: readonly DomainEvent[];
  readonly reviewed: readonly ReviewedThrow[]; // rzutki niecofnięte, w kolejności z logu
  readonly lastTurnThrows: readonly ReviewedThrow[];
  readonly awaitingReview: boolean;
  // createdAt wpisu (rzutki, weryfikacji albo kroku Snajpera lub Finishera), po którym gra jest zakończona
  readonly finishedAt: string | null;
  readonly abandonment: Abandonment | null;
  readonly endedAt: string | null;
  readonly updatedAt: string;
  readonly times: GameTimes;
}

// Stan gry zawsze z odtworzenia logu. Wynik odtworzenia może trzymać replay-cache.ts, ale tylko dla niezmienionego logu.
// extra to kroki jeszcze niezapisane: sprawdzają komendę w silniku przed zapisem. Nie mają wpisu, więc rzutka z extra
// nie trafia do throws ani reviewed, a koniec gry po nich daje finishedAt null.
export function replayLog(match: StoredMatch, log: MatchLog, extra: readonly ThrowLogStep[] = []): ReplayedMatch {
  const config = gameConfig(match);
  const sniper = config.type === 'practice' && config.practiceMode === 'sniper';
  const finisher = config.type === 'practice' && config.practiceMode === 'finisher';
  // Oznaczenia, weryfikacje i odrzucenia trafień kamery w Snajperze nie trafiają do silnika, bo ten nie zna ich rzutek.
  const logged = sniper ? [] : throwLogSteps(log);
  const replay = replayThrowLog(config, [...logged.map(({ step }) => step), ...extra]);
  const checkoutSteps = effectiveCheckoutSteps(log);
  const loggedSniper = effectiveSniperSteps(log);
  const sniperSteps = loggedSniper.map(({ step }) => step);
  const loggedFinisher = effectiveFinisherSteps(log);
  const finisherSteps = loggedFinisher.map(({ step }) => step);
  // Trening checkoutów, Snajper i Finisher odtwarzają się z własnych kroków. W innym trybie replayGame odrzuca te kroki
  // błędem wrong_mode, a rzutkę odrzuca już replayThrowLog.
  const stepped = sniper || finisher || (config.type === 'practice' && config.practiceMode === 'checkouts');
  const { state: game, events } =
    stepped || checkoutSteps.length > 0 || sniperSteps.length > 0 || finisherSteps.length > 0
      ? replayGame(config, [], checkoutSteps, sniperSteps, finisherSteps)
      : replay;
  const reviews = throwReviews(log);
  const views = new Map<string, ReviewedThrow>();
  for (const { throwId, value, scoring, pending } of replay.throws) {
    const stored = log.throws.get(throwId);
    if (!stored) {
      continue;
    }
    views.set(throwId, {
      id: throwId,
      sequence: stored.sequence,
      source: stored.source,
      confidence: stored.confidence,
      reading: { segment: stored.segment, multiplier: stored.multiplier },
      value,
      status: pending ? 'pending' : 'confirmed',
      scoring,
      review: reviews.get(throwId) ?? null,
      ...(stored.photoId === undefined ? {} : { photoId: stored.photoId }),
    });
  }
  const throws = replay.counted.flatMap((throwId) => log.throws.get(throwId) ?? []);
  const camera = sniper ? sniperThrows(log, loggedSniper, reviews) : null;
  const finishedStep = replay.finishedAtStep === null ? undefined : logged[replay.finishedAtStep];
  // Snajper i Finisher kończą się ostatnim krokiem, który nadal się liczy, bo cofnięcie zdejmuje krok kończący grę.
  const loggedSteps = sniper ? loggedSniper : finisher ? loggedFinisher : null;
  const finishedEntry = loggedSteps ? (isGameFinished(game) ? loggedSteps.at(-1)?.entry : undefined) : finishedStep?.entry;
  return {
    log,
    seq: lastSeq(log),
    throws,
    checkoutSteps,
    sniperSteps,
    game,
    events,
    reviewed: camera ? [...camera.reviewed, ...(camera.pending ? [camera.pending] : [])] : [...views.values()],
    lastTurnThrows: camera ? (camera.pending ? [camera.pending] : []) : replay.lastTurn.flatMap((throwId) => views.get(throwId) ?? []),
    awaitingReview: camera ? camera.pending !== null : replay.throws.some((entry) => entry.scoring === 'waiting'),
    finishedAt: finishedEntry?.createdAt ?? null,
    abandonment: abandonment(log),
    endedAt: practiceEndedAt(log),
    updatedAt: lastActivityAt(log, match),
    times: loggedSteps ? stepTimes(log, loggedSteps) : gameTimes(log, throws, game),
  };
}
