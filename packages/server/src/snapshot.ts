import {
  currentRound,
  finisherMovablePlayers,
  finisherMovableTargets,
  freeRunAverage,
  isGameFinished,
  sniperMovablePlayers,
  sniperMovableTargets,
  SOLO_501_STARTING_SCORE,
  type CheckoutsState,
  type FinisherState,
  type GameState,
  type SniperState,
} from '@autoscore/engine';
import type {
  Abandonment,
  CheckoutSession,
  DomainEvent,
  FinisherSession,
  Hit,
  MatchSnapshot,
  MatchSnapshotPlayer,
  MatchStatus,
  Placement,
  Player,
  ReviewedThrow,
  SniperSession,
} from '@autoscore/schema';
import { buildLegTurns } from './leg-turns.js';
import type { GameTimes } from './replay.js';
import type { StoredMatch } from './store/store.js';
import { fixtureLabel } from './tournament/fixture-label.js';

type Progress = Pick<
  MatchSnapshot,
  | 'currentPlayerId'
  | 'legIndex'
  | 'turnIndex'
  | 'currentDarts'
  | 'winnerId'
  | 'placements'
  | 'freeRun'
  | 'checkouts'
  | 'sniper'
  | 'finisher'
> & {
  readonly startingScore: number | null;
  readonly perPlayer: (player: Player, index: number) => Pick<MatchSnapshotPlayer, 'remaining' | 'legsWon' | 'place' | 'dartsThrownInLeg'>;
};

// Bez ziarna i zasady, żeby klient nie mógł wyliczyć kolejnych celów.
export function checkoutSession(state: CheckoutsState): CheckoutSession {
  return {
    range: state.config.range,
    target: state.target,
    attempts: state.attempts.length,
    successes: state.attempts.filter((attempt) => attempt.success).length,
    skips: state.skips,
    history: [...state.attempts],
  };
}

// Póki trafienie kamery czeka na weryfikację, serwer odrzuca zmianę kolejności, więc nic nie jest ruchome.
function sniperSession(state: SniperState, awaitingReview: boolean): SniperSession {
  const locked = (flags: boolean[]) => (awaitingReview ? flags.map(() => false) : flags);
  return {
    targets: state.targets.map(({ segment, multiplier }) => ({ segment, multiplier })),
    targetIndex: state.targetIndex,
    currentDarts: state.currentDarts,
    players: state.playerIds.map((playerId, index) => ({
      playerId,
      results: (state.results[index] ?? []).map(({ hit, darts }) => ({ hit, darts })),
    })),
    ranking: state.ranking.map((standing) => ({ ...standing })),
    movablePlayers: locked(sniperMovablePlayers(state)),
    movableTargets: locked(sniperMovableTargets(state)),
  };
}

function finisherSession(state: FinisherState): FinisherSession {
  return {
    targets: [...state.targets],
    targetIndex: state.targetIndex,
    currentAttempts: state.currentAttempts,
    players: state.playerIds.map((playerId, index) => ({
      playerId,
      results: (state.results[index] ?? []).map(({ closed, attempts }) => ({ closed, attempts })),
    })),
    ranking: state.ranking.map((standing) => ({ ...standing })),
    movablePlayers: finisherMovablePlayers(state),
    movableTargets: finisherMovableTargets(state),
  };
}

// W Snajperze i Finisherze gracze idą w bieżącej kolejności rzutów. Inne tryby zostają przy kolejności z utworzenia,
// bo perPlayer bierze tam indeks gracza.
function orderedPlayers(match: StoredMatch, game: GameState): readonly Player[] {
  if (game.type !== 'practice' || (game.practiceMode !== 'sniper' && game.practiceMode !== 'finisher')) {
    return match.players;
  }
  return game.state.playerIds.map((id) => {
    const player = match.players.find((candidate) => candidate.id === id);
    if (!player) {
      throw new Error(`Player ${id} is not in match ${match.id}`);
    }
    return player;
  });
}

// Remis o pierwsze miejsce nie ma zwycięzcy.
function rankingWinnerId(ranking: readonly Placement[]): string | null {
  const first = ranking.filter((standing) => standing.place === 1);
  return first.length === 1 ? (first[0]?.playerId ?? null) : null;
}

// Wspólne pola Snajpera i Finishera. 0 rzutek w legu ukrywa przycisk końca treningu, bo obie gry kończą się ostatnim celem.
function rankedProgress(
  { playerIds, playerIndex, ranking }: SniperState | FinisherState,
  finished: boolean,
): Omit<Progress, 'sniper' | 'finisher'> {
  return {
    startingScore: null,
    currentPlayerId: finished ? null : (playerIds[playerIndex] ?? null),
    legIndex: 0,
    turnIndex: 0,
    currentDarts: [],
    winnerId: rankingWinnerId(ranking),
    placements: ranking.map(({ playerId, place }) => ({ playerId, place })),
    freeRun: null,
    checkouts: null,
    perPlayer: (player) => ({
      remaining: null,
      legsWon: null,
      place: ranking.find((standing) => standing.playerId === player.id)?.place ?? null,
      dartsThrownInLeg: 0,
    }),
  };
}

function progress(game: GameState, finished: boolean, awaitingReview: boolean): Progress {
  switch (game.type) {
    case 'match': {
      const { state } = game;
      const { playerIds } = state.config;
      return {
        startingScore: state.config.startingScore,
        currentPlayerId: finished ? null : playerIds[state.currentPlayerIndex],
        legIndex: state.legIndex,
        turnIndex: state.turnIndex,
        currentDarts: [...state.currentDarts],
        winnerId: state.winnerIndex === null ? null : playerIds[state.winnerIndex],
        placements: [],
        freeRun: null,
        checkouts: null,
        sniper: null,
        finisher: null,
        perPlayer: (_player, index) => ({
          remaining: state.remaining[index] ?? null,
          legsWon: state.legsWon[index] ?? null,
          place: null,
          dartsThrownInLeg: state.dartsThrownInLeg[index] ?? 0,
        }),
      };
    }
    case 'casual': {
      const { state } = game;
      return {
        startingScore: state.config.startingScore,
        currentPlayerId: finished ? null : (state.config.playerIds[state.currentPlayerIndex] ?? null),
        legIndex: 0,
        turnIndex: state.turnIndex,
        currentDarts: [...state.currentDarts],
        winnerId: null,
        placements: [...state.placements],
        freeRun: null,
        checkouts: null,
        sniper: null,
        finisher: null,
        perPlayer: (player, index) => ({
          remaining: state.remaining[index] ?? null,
          legsWon: null,
          place: state.placements.find((placement) => placement.playerId === player.id)?.place ?? null,
          dartsThrownInLeg: state.dartsThrownInLeg[index] ?? 0,
        }),
      };
    }
    case 'practice':
      switch (game.practiceMode) {
        case 'solo_501': {
          const { state } = game;
          return {
            startingScore: SOLO_501_STARTING_SCORE,
            currentPlayerId: finished ? null : state.config.playerId,
            legIndex: 0,
            turnIndex: state.turnIndex,
            currentDarts: [...state.currentDarts],
            winnerId: finished ? state.config.playerId : null,
            placements: [],
            freeRun: null,
            checkouts: null,
            sniper: null,
            finisher: null,
            perPlayer: () => ({ remaining: state.remaining, legsWon: null, place: null, dartsThrownInLeg: state.dartsThrown }),
          };
        }
        case 'free_run': {
          const { state } = game;
          return {
            startingScore: null,
            currentPlayerId: state.config.playerId,
            legIndex: 0,
            turnIndex: state.turnIndex,
            currentDarts: [...state.currentDarts],
            winnerId: null,
            placements: [],
            freeRun: { dartsThrown: state.dartsThrown, totalPoints: state.totalPoints, average: freeRunAverage(state) },
            checkouts: null,
            sniper: null,
            finisher: null,
            perPlayer: () => ({ remaining: null, legsWon: null, place: null, dartsThrownInLeg: state.dartsThrown }),
          };
        }
        case 'checkouts': {
          const { state } = game;
          return {
            startingScore: null,
            currentPlayerId: state.config.playerId,
            legIndex: 0,
            turnIndex: state.attempts.length,
            currentDarts: [],
            winnerId: null,
            placements: [],
            freeRun: null,
            checkouts: checkoutSession(state),
            sniper: null,
            finisher: null,
            perPlayer: () => ({ remaining: null, legsWon: null, place: null, dartsThrownInLeg: 0 }),
          };
        }
        case 'sniper':
          return { ...rankedProgress(game.state, finished), sniper: sniperSession(game.state, awaitingReview), finisher: null };
        case 'finisher':
          return { ...rankedProgress(game.state, finished), sniper: null, finisher: finisherSession(game.state) };
      }
  }
}

function status(finished: boolean, abandonment: Abandonment | null, endedAt: string | null): MatchStatus {
  if (finished) {
    return 'finished';
  }
  if (endedAt) {
    return 'ended';
  }
  return abandonment ? 'abandoned' : 'in_progress';
}

export interface SnapshotTimes extends GameTimes {
  readonly abandonment: Abandonment | null;
  readonly endedAt: string | null;
  readonly finishedAt: string | null;
  readonly lockMs: number;
  readonly events: readonly DomainEvent[]; // zdarzenia z odtworzenia logu, z nich powstaje legTurns
  readonly counted: readonly Hit[]; // wartości liczonych rzutek w kolejności liczenia, z nich Free run składa tury
  readonly lastTurnThrows: readonly ReviewedThrow[];
  readonly awaitingReview: boolean;
}

// Porzucona gra i zakończony trening zachowują rzucającego i rzutki tury, żeby podgląd pokazywał stan z chwili przerwania.
export function toSnapshot(
  match: StoredMatch,
  game: GameState,
  eventSeq: number,
  {
    abandonment,
    endedAt,
    finishedAt,
    lockMs,
    startedAt,
    legStartedAt,
    pausedMs,
    legPausedMs,
    events,
    counted,
    lastTurnThrows,
    awaitingReview,
  }: SnapshotTimes,
): MatchSnapshot {
  const finished = isGameFinished(game);
  const { perPlayer, startingScore, ...rest } = progress(game, finished, awaitingReview);
  return {
    id: match.id,
    type: match.type,
    practiceMode: match.practiceMode,
    startingScore,
    legsToWin: match.legsToWin,
    countsToStats: match.countsToStats,
    createdAt: match.createdAt,
    finished,
    status: status(finished, abandonment, endedAt),
    abandonment,
    endedAt,
    finishedAt,
    editableUntil: finishedAt === null ? null : new Date(Date.parse(finishedAt) + lockMs).toISOString(),
    round: currentRound(game),
    startedAt,
    legStartedAt,
    pausedMs,
    legPausedMs,
    eventSeq,
    ...rest,
    legTurns: buildLegTurns(game, events, counted),
    players: orderedPlayers(match, game).map((player, index) => ({
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      color: player.color,
      guest: player.guest,
      ...perPlayer(player, index),
    })),
    tournament: match.tournament && {
      id: match.tournament.id,
      name: match.tournament.name,
      fixtureId: match.tournament.fixtureId,
      label: fixtureLabel(match.tournament.format, match.tournament.fixtureId),
    },
    lastTurnThrows: [...lastTurnThrows],
    awaitingReview,
  };
}
