import { describe, expect, it } from 'vitest';
import { replayGame } from './index.js';
import { scenarios } from './replay-golden.scenarios.js';

// Migawka nagrana na silniku sprzed wydzielenia wspólnego rdzenia tury. Każda różnica to zmiana zachowania, więc migawki się nie nadpisuje.

describe('replayGame golden snapshots', () => {
  for (const scenario of scenarios) {
    it(scenario.name, () => {
      expect(replayGame(scenario.config, scenario.hits, scenario.checkoutSteps)).toMatchSnapshot();
    });
  }
});
