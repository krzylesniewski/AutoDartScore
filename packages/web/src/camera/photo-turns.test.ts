import { describe, expect, it } from 'vitest';
import { NO_PHOTO_TURN, photoTurnStep, withActiveMatch, type PhotoTarget, type PhotoTurnEvent, type PhotoTurnState } from './photo-turns';

const CLEARED: PhotoTurnEvent = { kind: 'cleared' };
const dart = (n: number): PhotoTurnEvent => ({ kind: 'dart', dart: n });

// Kolejne zdarzenia od jednego stanu, z listą wysłanych zdjęć.
function run(state: PhotoTurnState, events: readonly PhotoTurnEvent[]): { state: PhotoTurnState; targets: (PhotoTarget | null)[] } {
  const targets: (PhotoTarget | null)[] = [];
  let current = state;
  for (const event of events) {
    const step = photoTurnStep(current, event);
    current = step.state;
    targets.push(step.target);
  }
  return { state: current, targets };
}

describe('photo turns', () => {
  it('takes the turn of a new match from the server and waits for the first cleared', () => {
    const state = withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 4 });
    expect(state).toEqual({ matchId: 'm1', turn: 4, dart: null, serverTurn: 4 });
    expect(photoTurnStep(state, dart(1)).target).toBeNull();
  });

  it('keeps the server turn on the first cleared and numbers the darts of that turn', () => {
    const { targets } = run(withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 4 }), [CLEARED, dart(1), dart(2), dart(3)]);
    expect(targets).toEqual([
      { matchId: 'm1', turn: 4, dart: 0 },
      { matchId: 'm1', turn: 4, dart: 1 },
      { matchId: 'm1', turn: 4, dart: 2 },
      { matchId: 'm1', turn: 4, dart: 3 },
    ]);
  });

  it('uses the latest polled server turn for the first cleared', () => {
    let state = withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 1 });
    state = withActiveMatch(state, { id: 'm1', turn: 3 });
    expect(photoTurnStep(state, CLEARED).target).toEqual({ matchId: 'm1', turn: 3, dart: 0 });
  });

  it('moves one turn ahead on each later cleared while it keeps pace with the server', () => {
    let { state } = run(withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 1 }), [CLEARED, dart(1)]);
    state = withActiveMatch(state, { id: 'm1', turn: 2 });
    expect(run(state, [CLEARED]).targets).toEqual([{ matchId: 'm1', turn: 2, dart: 0 }]);
  });

  it('catches up with the server after a missed removal', () => {
    let { state } = run(withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 1 }), [CLEARED, dart(1)]);
    // Wyjęcie lotek po turze 1 umknęło, a serwer jest już w turze 3.
    state = withActiveMatch(state, { id: 'm1', turn: 3 });
    const { state: next, targets } = run(state, [CLEARED, dart(1)]);
    expect(targets).toEqual([
      { matchId: 'm1', turn: 3, dart: 0 },
      { matchId: 'm1', turn: 3, dart: 1 },
    ]);
    expect(next.turn).toBe(3);
  });

  it('caps a false removal at one turn ahead of the server', () => {
    let { state } = run(withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 2 }), [CLEARED]);
    state = withActiveMatch(state, { id: 'm1', turn: 2 });
    const { targets, state: ahead } = run(state, [CLEARED, CLEARED, CLEARED]);
    expect(targets.map((target) => target?.turn)).toEqual([3, 3, 3]);
    // Gdy serwer dojdzie do tury 3, kolejne wyjęcie znowu przesuwa telefon o jedną turę.
    expect(photoTurnStep(withActiveMatch(ahead, { id: 'm1', turn: 3 }), CLEARED).target?.turn).toBe(4);
  });

  it('stays one turn ahead after a false removal when the score is entered before the darts are pulled', () => {
    let { state } = run(withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 2 }), [CLEARED, CLEARED]);
    expect(state.turn).toBe(3);
    // Prawdziwa tura 2 trafia na serwer przed wyjęciem lotek, więc przy wyjęciu otwarta tura serwera to 3, a telefon idzie do 4.
    state = withActiveMatch(state, { id: 'm1', turn: 3 });
    ({ state } = run(state, [CLEARED]));
    expect(state.turn).toBe(4);
    state = withActiveMatch(state, { id: 'm1', turn: 4 });
    expect(photoTurnStep(state, CLEARED).target?.turn).toBe(5);
  });

  it('restarts the numbering for another match', () => {
    const { state } = run(withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 5 }), [CLEARED, dart(1)]);
    const other = withActiveMatch(state, { id: 'm2', turn: 1 });
    expect(other).toEqual({ matchId: 'm2', turn: 1, dart: null, serverTurn: 1 });
    expect(run(other, [dart(2), CLEARED]).targets).toEqual([null, { matchId: 'm2', turn: 1, dart: 0 }]);
  });

  it('stops numbering without an active match', () => {
    const { state } = run(withActiveMatch(NO_PHOTO_TURN, { id: 'm1', turn: 5 }), [CLEARED]);
    const none = withActiveMatch(state, null);
    expect(none).toEqual(NO_PHOTO_TURN);
    expect(run(none, [CLEARED, dart(1)]).targets).toEqual([null, null]);
  });
});
