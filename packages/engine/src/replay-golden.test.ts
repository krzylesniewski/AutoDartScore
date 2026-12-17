import { describe, expect, it } from 'vitest';
import { replayGame } from './index.js';
import { scenarios } from './replay-golden.scenarios.js';

// Migawka nagrana na silniku sprzed wydzielenia wspólnego rdzenia tury. Każda różnica to zmiana zachowania, więc migawki się nie nadpisuje.
// turn_started doszło po nagraniu, dlatego porównanie je pomija. Reszta odtworzenia musi zostać taka sama.

describe('replayGame golden snapshots', () => {
  for (const scenario of scenarios) {
    it(scenario.name, () => {
      const { state, events } = replayGame(scenario.config, scenario.hits, scenario.checkoutSteps);
      expect({ state, events: events.filter((event) => event.type !== 'turn_started') }).toMatchSnapshot();
    });
  }
});
