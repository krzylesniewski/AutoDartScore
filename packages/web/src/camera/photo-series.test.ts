import { describe, expect, it } from 'vitest';
import { NO_SERIES, withDart, withMatch, withRemoval, type PhotoSeriesState, type SeriesTarget } from './photo-series';

// Telefon przy tarczy: odpowiedzi serwera, wyjęcia lotek i lotki.
class Phone {
  state: PhotoSeriesState;
  readonly sent: (SeriesTarget | null)[] = [];

  constructor(matchId = 'm1') {
    this.state = withMatch(NO_SERIES, { id: matchId });
  }

  poll(matchId = 'm1'): void {
    this.state = withMatch(this.state, { id: matchId });
  }

  removal(): void {
    this.state = withRemoval(this.state);
  }

  dart(): void {
    const { state, target } = withDart(this.state);
    this.state = state;
    this.sent.push(target);
  }

  turn(): void {
    this.dart();
    this.dart();
    this.dart();
  }

  // Numer serii pierwszej lotki każdej tury.
  series(): (number | null)[] {
    return this.sent.filter((_, index) => index % 3 === 0).map((target) => target?.series ?? null);
  }
}

describe('photo series', () => {
  it('numbers the series of a match from 1 and keeps the number for every dart of a series', () => {
    const phone = new Phone();
    phone.removal();
    phone.dart();
    phone.dart();
    phone.removal();
    phone.dart();
    expect(phone.sent).toEqual([
      { matchId: 'm1', series: 1 },
      { matchId: 'm1', series: 1 },
      { matchId: 'm1', series: 2 },
    ]);
  });

  it('keeps counting across legs whenever the server learns about a leg end', () => {
    // Trzy legi po trzy tury. Odpowiedzi serwera w dowolnym momencie nie zmieniają numeracji, bo telefon nie zna legów.
    const phone = new Phone();
    for (let turn = 1; turn <= 9; turn += 1) {
      phone.removal();
      if (turn % 3 === 2) {
        phone.poll();
      }
      phone.turn();
      phone.poll();
    }
    expect(phone.series()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('waits for the first removal before it numbers darts', () => {
    const phone = new Phone();
    phone.dart();
    phone.removal();
    phone.dart();
    expect(phone.sent).toEqual([null, { matchId: 'm1', series: 1 }]);
  });

  it('does not number a series without darts', () => {
    const phone = new Phone();
    phone.removal();
    phone.removal();
    phone.removal();
    phone.dart();
    expect(phone.sent).toEqual([{ matchId: 'm1', series: 1 }]);
  });

  it('starts over for another match and stops without a match', () => {
    const phone = new Phone();
    phone.removal();
    phone.turn();
    phone.poll('m2');
    expect(phone.state).toEqual({ matchId: 'm2', last: 0, open: null });
    phone.removal();
    phone.dart();
    expect(phone.sent.at(-1)).toEqual({ matchId: 'm2', series: 1 });

    const none = withMatch(phone.state, null);
    expect(none).toEqual(NO_SERIES);
    expect(withRemoval(none)).toBe(none);
    expect(withDart(none).target).toBeNull();
  });
});
