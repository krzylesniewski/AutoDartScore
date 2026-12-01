import { describe, expect, it } from 'vitest';
import { NO_SERIES, withDart, withMatch, withRemoval, type PhotoSeriesState, type SeriesTarget } from './photo-series';

// Telefon przy tarczy: odpowiedzi serwera z bieżącym legiem, wyjęcia lotek i lotki. Lotka dostaje leg z odpowiedzi
// pobranej przy niej, jak w hooku zbierania zdjęć.
class Phone {
  state: PhotoSeriesState = NO_SERIES;
  leg = 0;
  readonly sent: (SeriesTarget | null)[] = [];

  constructor(matchId = 'm1') {
    this.state = withMatch(NO_SERIES, { id: matchId, legIndex: 0 });
  }

  poll(): void {
    this.state = withMatch(this.state, { id: 'm1', legIndex: this.leg });
  }

  removal(): void {
    this.state = withRemoval(this.state);
  }

  dart(): void {
    const { state, target } = withDart(this.state, this.leg);
    this.state = state;
    this.sent.push(target);
  }

  turn(): void {
    this.dart();
    this.dart();
    this.dart();
  }

  // [leg, seria] pierwszej lotki każdej serii.
  series(): (readonly [number, number] | null)[] {
    return this.sent.filter((_, index) => index % 3 === 0).map((target) => (target === null ? null : [target.legIndex, target.series]));
  }
}

describe('photo series', () => {
  it('numbers the series of a leg from 1 and keeps the number for every dart of a series', () => {
    const phone = new Phone();
    phone.removal();
    phone.dart();
    phone.dart();
    phone.removal();
    phone.dart();
    expect(phone.sent).toEqual([
      { matchId: 'm1', legIndex: 0, series: 1 },
      { matchId: 'm1', legIndex: 0, series: 1 },
      { matchId: 'm1', legIndex: 0, series: 2 },
    ]);
  });

  it('waits for the first removal before it numbers darts', () => {
    const phone = new Phone();
    phone.dart();
    phone.removal();
    phone.dart();
    expect(phone.sent).toEqual([null, { matchId: 'm1', legIndex: 0, series: 1 }]);
  });

  it('does not number a series without darts', () => {
    const phone = new Phone();
    phone.removal();
    phone.removal();
    phone.removal();
    phone.dart();
    expect(phone.sent).toEqual([{ matchId: 'm1', legIndex: 0, series: 1 }]);
  });

  it('starts over in a new leg when the score of the last turn comes before the pull', () => {
    const phone = new Phone();
    phone.removal();
    phone.turn();
    phone.removal();
    phone.turn();
    phone.leg = 1;
    phone.poll();
    phone.removal();
    phone.turn();
    expect(phone.series()).toEqual([
      [0, 1],
      [0, 2],
      [1, 1],
    ]);
  });

  it('starts over in a new leg when the score of the last turn comes after the pull but before the next dart', () => {
    const phone = new Phone();
    phone.removal();
    phone.turn();
    phone.removal();
    phone.turn();
    phone.removal();
    phone.leg = 1;
    phone.turn();
    expect(phone.series()).toEqual([
      [0, 1],
      [0, 2],
      [1, 1],
    ]);
  });

  // Ograniczenie wpisu z opóźnieniem: serwer nie wie jeszcze o końcu lega, gdy wbija się lotka następnego.
  // Seria trafia do poprzedniego lega, więc przy łączeniu oba legi mają inną liczbę serii niż tur i zostają bez etykiet.
  it('counts the first darts of the next leg in the old leg when the last score comes only after them', () => {
    const late = new Phone();
    late.removal();
    late.turn();
    late.removal();
    late.turn();
    late.removal();
    late.turn();
    late.leg = 1;
    late.poll();
    late.removal();
    late.turn();
    expect(late.series()).toEqual([
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 1],
    ]);
  });

  it('keeps the leg of the last answer when the answer at the first dart is missing', () => {
    const state = withRemoval(withMatch(NO_SERIES, { id: 'm1', legIndex: 2 }));
    expect(withDart(state, null).target).toEqual({ matchId: 'm1', legIndex: 2, series: 1 });
  });

  it('numbers from 1 again when the leg goes back after an undo, which the server treats as a doubled series', () => {
    const phone = new Phone();
    phone.removal();
    phone.turn();
    phone.leg = 1;
    phone.removal();
    phone.turn();
    phone.leg = 0;
    phone.removal();
    phone.turn();
    expect(phone.series()).toEqual([
      [0, 1],
      [1, 1],
      [0, 1],
    ]);
  });

  it('starts over for another match and stops without a match', () => {
    const phone = new Phone();
    phone.removal();
    phone.turn();
    const other = withMatch(phone.state, { id: 'm2', legIndex: 0 });
    expect(other).toEqual({ matchId: 'm2', legIndex: 0, last: null, open: null });
    expect(withDart(withRemoval(other), 0).target).toEqual({ matchId: 'm2', legIndex: 0, series: 1 });

    const none = withMatch(phone.state, null);
    expect(none).toEqual(NO_SERIES);
    expect(withRemoval(none)).toBe(none);
    expect(withDart(none, 0).target).toBeNull();
  });
});
