import type { DomainEvent } from '@autoscore/schema';
import type { ApplyResult } from './apply-result.js';
import { EngineError } from './errors.js';
import { replaySteps } from './replay-steps.js';

// Wspólny rdzeń Snajpera i Finishera: cele idą po kolei, a w każdym celu gracze grają w bieżącej kolejności, każdy aż do
// zamknięcia albo pominięcia celu. Próba to rzutka w Snajperze i podejście w Finisherze. Nazwy pól i zdarzenia podaje gra.

export interface TargetPracticeConfig<Target> {
  readonly playerIds: readonly string[];
  readonly targets: readonly Target[];
}

export interface TargetPracticeState<Target, Result, Standing> {
  readonly playerIds: readonly string[];
  readonly targets: readonly Target[];
  readonly targetIndex: number;
  readonly playerIndex: number;
  readonly results: readonly (readonly Result[])[]; // results[i][cel] należy do playerIds[i], tylko zakończone cele
  readonly finished: boolean;
  readonly ranking: readonly Standing[];
}

export interface TargetOutcome {
  readonly closed: boolean;
  readonly tries: number;
}

export interface TargetStanding {
  readonly playerId: string;
  readonly place: number;
  readonly closed: number;
  readonly tries: number;
}

// Próba, zamknięcie albo pominięcie celu, z którego gra składa swoje zdarzenie.
export interface TargetTurn {
  readonly playerId: string;
  readonly targetIndex: number;
  readonly tries: number;
}

export interface TargetPracticeRules<Target, Result, Standing, Config, State> {
  readonly name: string; // nazwa gry w komunikatach błędów
  readonly maxPlayers: number;
  readonly minTargets: number;
  readonly maxTargets: number;
  readonly isTarget: (target: Target) => boolean;
  readonly targetKey: (target: Target) => string;
  readonly initialState: (config: Config, start: TargetPracticeState<Target, Result, Standing>) => State;
  readonly tries: (state: State) => number; // nieudane próby bieżącego gracza w bieżącym celu
  readonly withTries: (state: State, tries: number) => State;
  readonly toResult: (outcome: TargetOutcome) => Result;
  readonly outcome: (result: Result) => TargetOutcome;
  readonly toStanding: (standing: TargetStanding) => Standing;
  readonly targetStarted: (targetIndex: number, target: Target) => DomainEvent;
  readonly gameFinished: (ranking: Standing[]) => DomainEvent;
}

export interface TargetPractice<Target, Result, Standing, Config, State> {
  create(config: Config): State;
  fail(state: State, tries: number, event: (turn: TargetTurn) => DomainEvent): ApplyResult<State>;
  close(state: State, event: (turn: TargetTurn) => DomainEvent): ApplyResult<State>;
  skip(state: State, event: (turn: TargetTurn) => DomainEvent): ApplyResult<State>;
  reorderPlayers(state: State, playerIds: readonly string[]): ApplyResult<State>;
  reorderTargets(state: State, targets: readonly Target[]): ApplyResult<State>;
  movablePlayers(state: State): boolean[];
  movableTargets(state: State): boolean[];
  ranking(playerIds: readonly string[], results: readonly (readonly Result[])[]): Standing[];
  replay<Step>(config: Config, steps: readonly Step[], apply: (state: State, step: Step) => ApplyResult<State>): ApplyResult<State>;
}

function invalidConfig(message: string): EngineError {
  return new EngineError('invalid_config', message);
}

function invalidOrder(message: string): EngineError {
  return new EngineError('invalid_order', message);
}

function movable(length: number, locked: number, finished: boolean): boolean[] {
  return Array.from({ length }, (_, index) => !finished && index >= locked);
}

export function targetPractice<
  Target,
  Result,
  Standing,
  Config extends TargetPracticeConfig<Target>,
  State extends TargetPracticeState<Target, Result, Standing>,
>(rules: TargetPracticeRules<Target, Result, Standing, Config, State>): TargetPractice<Target, Result, Standing, Config, State> {
  const { name, maxPlayers, minTargets, maxTargets, targetKey } = rules;

  function create(config: Config): State {
    const { playerIds, targets } = config;
    if (playerIds.length < 1 || playerIds.length > maxPlayers) {
      throw invalidConfig(`${name} practice takes 1 to ${maxPlayers} players: ${playerIds.length}`);
    }
    if (playerIds.some((id) => !id)) {
      throw invalidConfig(`${name} practice needs non-empty player ids`);
    }
    if (new Set(playerIds).size !== playerIds.length) {
      throw invalidConfig(`${name} player ids must be distinct`);
    }
    if (targets.length < minTargets || targets.length > maxTargets) {
      throw invalidConfig(`${name} practice takes ${minTargets} to ${maxTargets} targets: ${targets.length}`);
    }
    for (const target of targets) {
      if (!rules.isTarget(target)) {
        throw invalidConfig(`Invalid ${name.toLowerCase()} target: ${JSON.stringify(target)}`);
      }
    }
    if (new Set(targets.map(targetKey)).size !== targets.length) {
      throw invalidConfig(`${name} targets must be distinct`);
    }
    return rules.initialState(config, {
      playerIds: [...playerIds],
      targets: [...targets],
      targetIndex: 0,
      playerIndex: 0,
      results: playerIds.map(() => []),
      finished: false,
      ranking: [],
    });
  }

  function checkNotFinished(state: State): void {
    if (state.finished) {
      throw new EngineError('match_finished', `${name} practice is finished`);
    }
  }

  function currentTurn(state: State, tries: number): TargetTurn {
    return { playerId: state.playerIds[state.playerIndex] as string, targetIndex: state.targetIndex, tries };
  }

  function targetStarted(targets: readonly Target[], targetIndex: number): DomainEvent {
    return rules.targetStarted(targetIndex, targets[targetIndex] as Target);
  }

  // Więcej zamkniętych celów, potem mniej prób (także z pominiętych celów). Remis dzieli miejsce, a następne miejsce
  // przepada (1, 1, 3). Remisujący gracze zostają w kolejności playerIds.
  function ranking(playerIds: readonly string[], results: readonly (readonly Result[])[]): Standing[] {
    const rows = playerIds.map((playerId, index) => {
      const outcomes = (results[index] ?? []).map(rules.outcome);
      return {
        playerId,
        closed: outcomes.filter((outcome) => outcome.closed).length,
        tries: outcomes.reduce((sum, outcome) => sum + outcome.tries, 0),
      };
    });
    const compare = (a: (typeof rows)[number], b: (typeof rows)[number]): number => b.closed - a.closed || a.tries - b.tries;
    return rows
      .map((row) => ({ ...row, place: 1 + rows.filter((other) => compare(other, row) < 0).length }))
      .sort((a, b) => a.place - b.place)
      .map(rules.toStanding);
  }

  // Zamyka cel bieżącego gracza i przechodzi do następnego gracza, następnego celu albo kończy grę.
  function finishTarget(state: State, outcome: TargetOutcome, event: DomainEvent): ApplyResult<State> {
    const result = rules.toResult(outcome);
    const results = state.results.map((own, index) => (index === state.playerIndex ? [...own, result] : own));
    const next: State = { ...rules.withTries(state, 0), results };
    if (state.playerIndex + 1 < state.playerIds.length) {
      return { state: { ...next, playerIndex: state.playerIndex + 1 }, events: [event] };
    }
    if (state.targetIndex + 1 < state.targets.length) {
      const targetIndex = state.targetIndex + 1;
      return { state: { ...next, targetIndex, playerIndex: 0 }, events: [event, targetStarted(state.targets, targetIndex)] };
    }
    const standings = ranking(state.playerIds, results);
    return { state: { ...next, finished: true, ranking: standings }, events: [event, rules.gameFinished([...standings])] };
  }

  function fail(state: State, tries: number, event: (turn: TargetTurn) => DomainEvent): ApplyResult<State> {
    checkNotFinished(state);
    const total = rules.tries(state) + tries;
    return { state: rules.withTries(state, total), events: [event(currentTurn(state, total))] };
  }

  function close(state: State, event: (turn: TargetTurn) => DomainEvent): ApplyResult<State> {
    checkNotFinished(state);
    const tries = rules.tries(state) + 1;
    return finishTarget(state, { closed: true, tries }, event(currentTurn(state, tries)));
  }

  function skip(state: State, event: (turn: TargetTurn) => DomainEvent): ApplyResult<State> {
    checkNotFinished(state);
    const tries = rules.tries(state);
    return finishTarget(state, { closed: false, tries }, event(currentTurn(state, tries)));
  }

  // Rozpoczęte elementy zawsze tworzą prefiks bieżącej kolejności, więc wystarczy długość tego prefiksu.
  function lockedPlayers(state: State): number {
    return state.playerIndex + (rules.tries(state) > 0 ? 1 : 0);
  }

  // Pominięcie bez prób przesuwa playerIndex, więc cel liczy się wtedy jako rozpoczęty.
  function lockedTargets(state: State): number {
    return state.targetIndex + (lockedPlayers(state) > 0 ? 1 : 0);
  }

  function checkOrder(current: readonly string[], next: readonly string[], locked: number, what: string): void {
    if (next.length !== current.length) {
      throw invalidOrder(`${name} ${what} order needs ${current.length} items: ${next.length}`);
    }
    // Bieżąca lista nie ma powtórzeń, więc ta sama długość, brak powtórzeń i same znane elementy dają permutację.
    const known = new Set(current);
    if (new Set(next).size !== next.length || next.some((key) => !known.has(key))) {
      throw invalidOrder(`${name} ${what} order must be a permutation of the current order`);
    }
    if (next.slice(0, locked).some((key, index) => key !== current[index])) {
      throw invalidOrder(`${name} ${what}s that already started cannot move`);
    }
    if (next.every((key, index) => key === current[index])) {
      throw invalidOrder(`${name} ${what} order is unchanged`);
    }
  }

  // Nowa kolejność graczy obowiązuje do końca gry. Wyniki przesuwają się razem z graczami.
  function reorderPlayers(state: State, playerIds: readonly string[]): ApplyResult<State> {
    checkNotFinished(state);
    checkOrder(state.playerIds, playerIds, lockedPlayers(state), 'player');
    const results = playerIds.map((id) => state.results[state.playerIds.indexOf(id)] as readonly Result[]);
    return { state: { ...state, playerIds: [...playerIds], results }, events: [] };
  }

  // Pierwszego celu lektor nie zapowiada, a przy targetIndex 0 nierozpoczęty cel oznacza, że nikt jeszcze nie rzucał.
  function reorderTargets(state: State, targets: readonly Target[]): ApplyResult<State> {
    checkNotFinished(state);
    const current = state.targets.map(targetKey);
    const next = targets.map(targetKey);
    checkOrder(current, next, lockedTargets(state), 'target');
    const { targetIndex } = state;
    const changed = next[targetIndex] !== current[targetIndex];
    return {
      state: { ...state, targets: [...targets] },
      events: changed && targetIndex > 0 ? [targetStarted(targets, targetIndex)] : [],
    };
  }

  return {
    create,
    fail,
    close,
    skip,
    reorderPlayers,
    reorderTargets,
    ranking,
    movablePlayers(state) {
      return movable(state.playerIds.length, lockedPlayers(state), state.finished);
    },
    movableTargets(state) {
      return movable(state.targets.length, lockedTargets(state), state.finished);
    },
    // Zdarzenie pierwszego celu idzie przed krokami, bo create zwraca tylko stan. Cel bierze się z kolejności startowej.
    replay(config, steps, apply) {
      const { state, events } = replaySteps(create(config), steps, apply);
      return { state, events: [targetStarted(config.targets, 0), ...events] };
    },
  };
}
