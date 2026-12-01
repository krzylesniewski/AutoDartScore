import type { CameraActiveMatch } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { NO_PHOTO_TURN, POLL_FRESH_MS, withDart, withPoll, withRemoval, type ClosedSeries, type PhotoTurnState } from './photo-turns';

function match(turn: number, photographedTurn: number | null = null, id = 'm1'): NonNullable<CameraActiveMatch['match']> {
  return { id, turn, photographedTurn };
}

// Gra przy tarczy: serwer odpytywany co sekundę, lotka co 3 s, zdarzenie obserwatora 750 ms po wbiciu.
class Game {
  now = 0;
  server = 1;
  polling = true;
  state: PhotoTurnState;
  readonly closed: ClosedSeries[] = [];

  constructor(photographedTurn: number | null = null) {
    this.state = withPoll(NO_PHOTO_TURN, match(1, photographedTurn), 0).state;
  }

  wait(ms: number): void {
    for (let end = this.now + ms; this.now < end;) {
      this.now += 250;
      if (this.polling && this.now % 1000 === 0) {
        this.state = withPoll(this.state, match(this.server), this.now).state;
      }
    }
  }

  dart(): void {
    const landedAfter = this.now;
    this.wait(750);
    this.state = withDart(this.state, landedAfter);
    this.wait(2250);
  }

  enter(): void {
    this.server += 1;
  }

  // Wyjęcie lotek widziane przez telefon, z odpowiedzią serwera pobraną zaraz potem.
  removal(fetched = true): void {
    this.wait(1000);
    if (fetched) {
      this.state = withPoll(this.state, match(this.server), this.now).state;
    }
    const { state, closed } = withRemoval(this.state, fetched ? this.server : null);
    this.state = state;
    if (closed !== null && closed.darts > 0) {
      this.closed.push(closed);
    }
    this.wait(1000);
  }

  scoreBeforePull(): void {
    this.dart();
    this.dart();
    this.dart();
    this.wait(1000);
    this.enter();
    this.wait(2000);
    this.removal();
  }

  pullBeforeScore(): void {
    this.dart();
    this.dart();
    this.dart();
    this.removal();
    this.wait(2000);
    this.enter();
    this.wait(3000);
  }

  turns(): (number | null)[] {
    return this.closed.map((series) => series.turn);
  }
}

function started(photographedTurn: number | null = null): Game {
  const game = new Game(photographedTurn);
  game.removal();
  return game;
}

describe('photo series turns', () => {
  it('gives no number to the first series, because nothing before it can catch a late score', () => {
    const game = started();
    game.scoreBeforePull();
    expect(game.closed).toEqual([{ id: 1, matchId: 'm1', darts: 3, turn: null }]);
  });

  it('numbers every later series when the score is entered before the darts are pulled', () => {
    const game = started();
    game.scoreBeforePull();
    game.scoreBeforePull();
    game.scoreBeforePull();
    expect(game.turns()).toEqual([null, 2, 3]);
  });

  it('numbers every later series when the darts are pulled before the score is entered', () => {
    const game = started();
    game.pullBeforeScore();
    game.pullBeforeScore();
    game.pullBeforeScore();
    expect(game.turns()).toEqual([null, 2, 3]);
  });

  it('leaves the rest of a turn unnumbered after a false removal and does not drift, score before pull', () => {
    const game = started();
    game.scoreBeforePull();
    game.dart();
    game.dart();
    game.removal();
    game.dart();
    game.wait(1000);
    game.enter();
    game.wait(2000);
    game.removal();
    game.scoreBeforePull();
    game.scoreBeforePull();
    // Seria sprzed fałszywego wyjęcia ma numer 2, ale tylko 2 zdjęcia lotek na 3 rzutki, więc łączenie ją pominie.
    expect(game.closed.map((series) => [series.turn, series.darts])).toEqual([
      [null, 3],
      [2, 2],
      [null, 1],
      [3, 3],
      [4, 3],
    ]);
  });

  it('leaves the rest of a turn unnumbered after a false removal and does not drift, pull before score', () => {
    const game = started();
    game.pullBeforeScore();
    game.dart();
    game.dart();
    game.removal();
    game.dart();
    game.removal();
    game.wait(2000);
    game.enter();
    game.wait(3000);
    game.pullBeforeScore();
    game.pullBeforeScore();
    expect(game.turns()).toEqual([null, 2, null, 3, 4]);
  });

  it('ignores a false removal on an empty board', () => {
    const game = started();
    game.scoreBeforePull();
    game.removal();
    game.scoreBeforePull();
    game.removal();
    game.scoreBeforePull();
    expect(game.turns()).toEqual([null, 2, 3]);
  });

  it('leaves a series unnumbered after a missed removal and does not drift, score before pull', () => {
    const game = started();
    game.scoreBeforePull();
    game.dart();
    game.dart();
    game.dart();
    game.wait(1000);
    game.enter();
    // Wyjęcie umknęło, a lotki tury 3 to już czwarta i dalsze, bez zdarzeń.
    game.wait(15_000);
    game.enter();
    game.wait(2000);
    game.removal();
    game.scoreBeforePull();
    expect(game.turns()).toEqual([null, null, 4]);
  });

  it('leaves a series unnumbered when a missed removal shows up as a dart, score before pull', () => {
    const game = started();
    game.scoreBeforePull();
    game.dart();
    game.dart();
    game.wait(1000);
    game.enter();
    // Wyjęcie dwóch lotek zmienia obraz w jednym miejscu, więc obserwator widzi je jako trzecią lotkę.
    game.dart();
    game.wait(10_000);
    game.enter();
    game.wait(2000);
    game.removal();
    game.scoreBeforePull();
    expect(game.turns()).toEqual([null, null, 4]);
  });

  it('keeps the right number after a missed removal when the score comes after the pull', () => {
    const game = started();
    game.pullBeforeScore();
    game.dart();
    game.dart();
    game.dart();
    game.wait(3000);
    game.enter();
    game.wait(12_000);
    game.removal();
    game.wait(2000);
    game.enter();
    game.wait(3000);
    game.pullBeforeScore();
    // Seria ma lotki tury 2: przy wyjęciu lotek tury 3 serwer jest w turze 3, a tura 3 nie dostała zdjęć.
    expect(game.turns()).toEqual([null, 2, 4]);
  });

  it('leaves a series unnumbered when the previous score is entered while its darts land', () => {
    const game = started();
    game.scoreBeforePull();
    game.dart();
    game.dart();
    game.dart();
    game.removal();
    game.dart();
    game.enter();
    game.dart();
    game.dart();
    game.removal();
    game.wait(2000);
    game.enter();
    game.wait(3000);
    game.pullBeforeScore();
    expect(game.turns()).toEqual([null, 2, null, 4]);
  });

  it('leaves a series unnumbered when the previous score comes only after its last dart', () => {
    const game = started();
    game.scoreBeforePull();
    game.dart();
    game.dart();
    game.dart();
    game.removal();
    game.dart();
    game.dart();
    game.dart();
    game.enter();
    game.wait(1000);
    game.removal();
    game.wait(2000);
    game.enter();
    game.wait(3000);
    game.pullBeforeScore();
    expect(game.turns()).toEqual([null, 2, null, 4]);
  });

  // Znane ograniczenie, które czeka na decyzję. Test pokazuje dzisiejsze zachowanie, a nie pożądane.
  it('numbers every later series one turn too low when each score comes after the next turn’s last dart', () => {
    const game = started();
    game.pullBeforeScore();
    game.pullBeforeScore();
    // Od tury 3 wynik każdej tury trafia na serwer po trzeciej lotce następnej tury, przed jej wyjęciem.
    for (let turn = 3; turn <= 8; turn += 1) {
      game.dart();
      game.dart();
      game.dart();
      if (turn >= 4) {
        game.enter();
      }
      game.wait(1000);
      game.removal();
    }
    expect(game.turns()).toEqual([null, 2, 3, null, 4, 5, 6, 7]);
  });

  it('leaves a series unnumbered without a fresh answer before a dart or after the removal', () => {
    const stale = started();
    stale.scoreBeforePull();
    stale.polling = false;
    stale.wait(POLL_FRESH_MS + 1000);
    stale.dart();
    stale.polling = true;
    stale.dart();
    stale.dart();
    stale.wait(1000);
    stale.enter();
    stale.removal();
    stale.scoreBeforePull();
    expect(stale.turns()).toEqual([null, null, 3]);

    const offline = started();
    offline.scoreBeforePull();
    offline.dart();
    offline.enter();
    offline.removal(false);
    offline.scoreBeforePull();
    expect(offline.turns()).toEqual([null, null, 3]);
  });

  it('does not number a turn the server already has dart photos of, for example after a reload and an undo', () => {
    const game = started(3);
    game.scoreBeforePull();
    game.scoreBeforePull();
    game.scoreBeforePull();
    game.scoreBeforePull();
    expect(game.turns()).toEqual([null, null, null, 4]);
  });

  it('drops the open series when the match changes or ends', () => {
    const game = started();
    game.dart();
    const open = game.state.series?.id ?? null;
    const changed = withPoll(game.state, match(1, 2, 'm2'), game.now);
    expect(changed.dropped).toBe(open);
    expect(changed.state).toMatchObject({ matchId: 'm2', series: null, seen: null, photographed: 2 });
    const ended = withPoll(game.state, null, game.now);
    expect(ended.dropped).toBe(open);
    expect(ended.state).toMatchObject({ matchId: null, series: null, polls: [] });
    expect(withRemoval(ended.state, null)).toEqual({ state: ended.state, closed: null, opened: null });
  });

  it('waits for the first removal before it records darts', () => {
    const state = withPoll(NO_PHOTO_TURN, match(1), 0).state;
    expect(withDart(state, 100)).toBe(state);
    const { closed, opened, state: next } = withRemoval(state, 1);
    expect(closed).toBeNull();
    expect(next.series).toEqual({ id: opened, darts: 0, firstTurn: null, lastTurn: null });
  });
});
