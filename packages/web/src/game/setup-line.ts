import { MIN_FINISHER_TARGETS, MIN_SNIPER_TARGETS } from '@autoscore/schema';
import type { GameSetup } from './game-setup';
import { pl } from '../i18n/pl';

// Jedna linia z danymi z podsumowania, do paska ze Startem.
export function setupLine(setup: GameSetup): string {
  if (setup.type === 'practice') {
    return practiceParts(setup).join(' · ');
  }
  const format = setup.type === 'match' ? pl.bestOfOption(setup.bestOf) : pl.casualFormat;
  return [String(setup.startingScore), format, pl.rulesX01, pl.startsByDraw].join(' · ');
}

function practiceParts(setup: GameSetup): string[] {
  switch (setup.practiceMode) {
    case 'solo_501':
      return [pl.solo501, pl.rulesX01];
    case 'checkouts':
      return [pl.checkoutPractice, setup.checkoutRange, pl.rulesCheckouts];
    case 'free_run':
      return [pl.freeRun, pl.rulesFreeRun];
    case 'sniper':
      return sniperParts(setup);
    case 'finisher':
      return finisherParts(setup);
  }
}

function sniperParts(setup: GameSetup): string[] {
  const count = setup.sniperTargets.length;
  if (count < MIN_SNIPER_TARGETS) {
    return [pl.sniperPickMore(MIN_SNIPER_TARGETS - count)];
  }
  return [pl.sniperFieldCount(count), pl.targetPracticePlayerCount(setup.playerIds.length), pl.sniperNoDartLimit, pl.sniperSkipAllowed];
}

function finisherParts(setup: GameSetup): string[] {
  const count = setup.finisherTargets.length;
  if (count < MIN_FINISHER_TARGETS) {
    return [pl.finisherPickMore(MIN_FINISHER_TARGETS - count)];
  }
  return [
    pl.finisherTargetCount(count),
    pl.targetPracticePlayerCount(setup.playerIds.length),
    pl.finisherNoAttemptLimit,
    pl.finisherSkipAllowed,
  ];
}
