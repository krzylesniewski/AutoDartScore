import { Hit, type DomainEvent, type ThrowScoring } from '@autoscore/schema';
import { EngineError } from './errors.js';
import { applyGameThrow, createGame, isGameFinished, openTurnDarts, type GameConfig, type GameState } from './game.js';

// Odtworzenie logu rzutek z oznaczeniami do weryfikacji i weryfikacjami.
// Rzutka do weryfikacji wstrzymuje turę: kolejne rzutki tej tury czekają za nią i liczą się dopiero po weryfikacji.
// Gdy tura skończy się przed czekającymi rzutkami, te nie liczą się wcale, bo nie mogą przejść na następnego gracza.

export type ThrowLogStep =
  | { readonly type: 'throw'; readonly throwId: string; readonly hit: Hit }
  | { readonly type: 'flag'; readonly throwId: string }
  | { readonly type: 'verify'; readonly throwId: string; readonly hit: Hit }
  | { readonly type: 'undo'; readonly throwId: string };

export interface ReplayedThrow {
  readonly throwId: string;
  readonly value: Hit; // ostatnia weryfikacja albo pierwotny odczyt
  readonly scoring: ThrowScoring;
  readonly pending: boolean;
}

export interface ThrowLogReplay {
  readonly state: GameState;
  readonly events: readonly DomainEvent[];
  readonly throws: readonly ReplayedThrow[]; // rzutki niecofnięte, w kolejności z logu
  readonly counted: readonly string[]; // w kolejności liczenia
  readonly lastTurn: readonly string[]; // rzutki tury ostatniej niecofniętej rzutki
  readonly turnFull: boolean; // tura ma 3 rzutki, a część z nich czeka
  readonly finishedAtStep: number | null; // indeks kroku, po którym gra jest zakończona
}

interface Entry {
  readonly throwId: string;
  value: Hit;
  scoring: ThrowScoring;
  flagged: boolean;
  turn: number; // kolejny numer tury w całej grze, liczony od 0
}

function parseHit(input: Hit): Hit {
  const parsed = Hit.safeParse(input);
  if (!parsed.success) {
    throw new EngineError('invalid_hit', `Invalid hit: ${JSON.stringify(input)}`);
  }
  return parsed.data;
}

export function replayThrowLog(config: GameConfig, steps: readonly ThrowLogStep[]): ThrowLogReplay {
  const byId = new Map<string, Entry>();
  const order: Entry[] = [];
  let counted: Entry[] = [];
  let held: Entry[] = [];
  let game = createGame(config);
  let events: DomainEvent[] = [];
  let closedTurns = 0;
  let finishedAtStep: number | null = null;

  // Zwraca true, gdy rzutka zamknęła turę albo zakończyła grę.
  function apply(entry: Entry): boolean {
    const result = applyGameThrow(game, entry.value);
    game = result.state;
    events.push(...result.events);
    entry.scoring = 'counted';
    entry.turn = closedTurns;
    counted.push(entry);
    if (isGameFinished(game) || openTurnDarts(game).length === 0) {
      closedTurns += 1;
      return true;
    }
    return false;
  }

  // Silnik jest deterministyczny, więc numery tur wcześniejszych rzutek po przeliczeniu się nie zmieniają.
  function rebuild(): void {
    const entries = counted;
    counted = [];
    game = createGame(config);
    events = [];
    closedTurns = 0;
    for (const entry of entries) {
      apply(entry);
    }
    for (const entry of held) {
      entry.turn = closedTurns;
    }
  }

  function drain(): void {
    for (let next = held[0]; next !== undefined && !next.flagged; next = held[0]) {
      held = held.slice(1);
      if (apply(next)) {
        for (const voided of held) {
          voided.scoring = 'void';
          voided.flagged = false;
          voided.turn = closedTurns - 1;
        }
        held = [];
      }
    }
  }

  function latestTurn(): number | undefined {
    return order.at(-1)?.turn;
  }

  function throwStep(throwId: string, input: Hit): void {
    if (byId.has(throwId)) {
      throw new Error(`Corrupt log: throw ${throwId} appears twice`);
    }
    const entry: Entry = { throwId, value: parseHit(input), scoring: 'waiting', flagged: false, turn: closedTurns };
    if (held.length === 0) {
      apply(entry);
    } else if (held.length + openTurnDarts(game).length >= 3) {
      throw new EngineError('turn_pending', 'The turn already has 3 darts and some wait for a review');
    } else {
      held.push(entry);
    }
    byId.set(throwId, entry);
    order.push(entry);
  }

  function flagStep(throwId: string): void {
    const target = byId.get(throwId);
    if (!target || target.scoring === 'void' || target.turn !== latestTurn()) {
      throw new EngineError('throw_not_flaggable', `Throw ${throwId} is not in the latest turn`);
    }
    if (target.flagged) {
      throw new EngineError('throw_already_pending', `Throw ${throwId} already waits for a review`);
    }
    target.flagged = true;
    if (target.scoring !== 'counted') {
      return;
    }
    // Rzutki unieważnione przez koniec tury wracają za oznaczoną, bo po korekcie tura może trwać dalej.
    const moved = order.slice(order.indexOf(target)).filter((entry) => entry.turn === target.turn);
    counted = counted.filter((entry) => !moved.includes(entry));
    for (const entry of moved) {
      entry.scoring = 'waiting';
    }
    held = order.filter((entry) => entry.scoring === 'waiting');
    rebuild();
  }

  function verifyStep(throwId: string, input: Hit): void {
    const target = byId.get(throwId);
    if (!target || !target.flagged) {
      throw new EngineError('throw_not_pending', `Throw ${throwId} does not wait for a review`);
    }
    target.value = parseHit(input);
    target.flagged = false;
    drain();
  }

  function undoStep(throwId: string): void {
    const last = order.at(-1);
    if (last?.throwId !== throwId) {
      throw new Error(`Corrupt log: undo of ${throwId} does not match the last remaining throw`);
    }
    order.pop();
    byId.delete(throwId);
    held = held.filter((entry) => entry !== last);
    if (last.scoring === 'counted') {
      counted = counted.filter((entry) => entry !== last);
      rebuild();
    }
  }

  steps.forEach((step, index) => {
    const wasFinished = isGameFinished(game);
    switch (step.type) {
      case 'throw':
        throwStep(step.throwId, step.hit);
        break;
      case 'flag':
        flagStep(step.throwId);
        break;
      case 'verify':
        verifyStep(step.throwId, step.hit);
        break;
      case 'undo':
        undoStep(step.throwId);
        break;
    }
    if (!wasFinished && isGameFinished(game)) {
      finishedAtStep = index;
    }
  });

  const latest = latestTurn();
  return {
    state: game,
    events,
    throws: order.map(({ throwId, value, scoring, flagged }) => ({ throwId, value, scoring, pending: flagged })),
    counted: counted.map((entry) => entry.throwId),
    lastTurn: order.filter((entry) => entry.turn === latest).map((entry) => entry.throwId),
    turnFull: held.length > 0 && held.length + openTurnDarts(game).length === 3,
    finishedAtStep: isGameFinished(game) ? finishedAtStep : null,
  };
}
