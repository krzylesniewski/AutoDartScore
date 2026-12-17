import { CreateMatchRequest } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import {
  INITIAL_SETUP,
  changePracticeMode,
  changeType,
  createRequest,
  isTargetPractice,
  movePlayer,
  pickPlayer,
  playerLimit,
  type GameSetup,
} from './game-setup';
import { moveItem } from './move-item';
import { moveSniperTarget } from './sniper-setup';

describe('game setup', () => {
  it('starts a new game at 301 and best of 1', () => {
    expect(INITIAL_SETUP).toMatchObject({ startingScore: 301, bestOf: 1 });
  });

  it('toggles players up to the limit', () => {
    const two = pickPlayer(pickPlayer(INITIAL_SETUP, 'p1'), 'p2');
    expect(two.playerIds).toEqual(['p1', 'p2']);
    expect(pickPlayer(two, 'p3')).toBe(two);
    expect(pickPlayer(two, 'p1').playerIds).toEqual(['p2']);
  });

  it('replaces the pick when only 1 player is allowed', () => {
    const practice = changeType(INITIAL_SETUP, 'practice');
    expect(pickPlayer(pickPlayer(practice, 'p1'), 'p2').playerIds).toEqual(['p2']);
  });

  it('keeps the earliest picks when the limit shrinks', () => {
    let casual = changeType(INITIAL_SETUP, 'casual');
    for (const id of ['p3', 'p1', 'p2']) {
      casual = pickPlayer(casual, id);
    }
    expect(changeType(casual, 'match').playerIds).toEqual(['p3', 'p1']);
    expect(changeType(casual, 'practice').playerIds).toEqual(['p3']);
  });

  it('builds a request only with the fields of the type', () => {
    const match = { ...INITIAL_SETUP, playerIds: ['p1', 'p2'] };
    expect(createRequest(match)).toEqual({ type: 'match', playerIds: ['p1', 'p2'], startingScore: 301, bestOf: 1 });
    expect(createRequest({ ...match, type: 'casual' })).toEqual({ type: 'casual', playerIds: ['p1', 'p2'], startingScore: 301 });
    expect(createRequest({ ...match, type: 'practice', playerIds: ['p1'] })).toEqual({
      type: 'practice',
      playerIds: ['p1'],
      practiceMode: 'free_run',
    });
    expect(CreateMatchRequest.safeParse(createRequest({ ...match, playerIds: ['p1'] })).success).toBe(false);
  });

  it('starts the checkout range at 2-50', () => {
    expect(INITIAL_SETUP.checkoutRange).toBe('2-50');
  });

  it.each(['2-50', '51-100'] as const)('sends the %s range for checkout practice', (checkoutRange) => {
    const request = createRequest({ ...INITIAL_SETUP, type: 'practice', playerIds: ['p1'], practiceMode: 'checkouts', checkoutRange });
    expect(request).toEqual({ type: 'practice', playerIds: ['p1'], practiceMode: 'checkouts', checkoutRange });
    expect(CreateMatchRequest.safeParse(request).success).toBe(true);
  });

  describe('Snajper', () => {
    const sniper = { ...INITIAL_SETUP, type: 'practice', practiceMode: 'sniper' } as const;
    const targets = [
      { segment: 20, multiplier: 2 },
      { segment: 6, multiplier: 1 },
      { segment: 25, multiplier: 2 },
    ] as const;

    it('starts without fields', () => {
      expect(INITIAL_SETUP.sniperTargets).toEqual([]);
    });

    it('allows 1 to 6 players only in Snajper', () => {
      expect(playerLimit(sniper)).toEqual({ min: 1, max: 6 });
      for (const practiceMode of ['free_run', 'solo_501', 'checkouts'] as const) {
        expect(playerLimit({ type: 'practice', practiceMode })).toEqual({ min: 1, max: 1 });
      }
      expect(playerLimit({ type: 'match', practiceMode: 'sniper' })).toEqual({ min: 2, max: 2 });
      expect(playerLimit({ type: 'casual', practiceMode: 'sniper' })).toEqual({ min: 2, max: 4 });
    });

    it('picks 6 players and refuses the 7th', () => {
      let setup: GameSetup = sniper;
      for (const id of ['p3', 'p1', 'p4', 'p2', 'p6', 'p5']) {
        setup = pickPlayer(setup, id);
      }
      expect(setup.playerIds).toEqual(['p3', 'p1', 'p4', 'p2', 'p6', 'p5']);
      expect(pickPlayer(setup, 'p7')).toBe(setup);
    });

    it('keeps the first pick when switching to Solo 501', () => {
      const three = { ...sniper, playerIds: ['p2', 'p1', 'p3'] };
      expect(changePracticeMode(three, 'solo_501')).toMatchObject({ practiceMode: 'solo_501', playerIds: ['p2'] });
      expect(changePracticeMode(three, 'sniper').playerIds).toEqual(['p2', 'p1', 'p3']);
    });

    it('keeps 4 players when switching to Trening with Snajper selected', () => {
      const casual = { ...INITIAL_SETUP, type: 'casual', practiceMode: 'sniper', playerIds: ['p1', 'p2', 'p3', 'p4'] } as const;
      expect(changeType(casual, 'practice').playerIds).toEqual(['p1', 'p2', 'p3', 'p4']);
      expect(changeType(casual, 'match').playerIds).toEqual(['p1', 'p2']);
    });

    it('keeps the fields when the type or the mode changes', () => {
      const setup = { ...sniper, sniperTargets: targets };
      expect(changeType(setup, 'match').sniperTargets).toBe(targets);
      expect(changePracticeMode(setup, 'free_run').sniperTargets).toBe(targets);
    });

    it('sends players and fields in pick order', () => {
      const request = createRequest({ ...sniper, playerIds: ['p3', 'p1'], sniperTargets: targets });
      expect(request).toEqual({ type: 'practice', playerIds: ['p3', 'p1'], practiceMode: 'sniper', sniperTargets: targets });
      expect(CreateMatchRequest.safeParse(request).success).toBe(true);
    });

    it('moves a player by id', () => {
      const three = { ...sniper, playerIds: ['p3', 'p1', 'p4'] };
      expect(movePlayer(three, 'p4', -1).playerIds).toEqual(['p3', 'p4', 'p1']);
      expect(movePlayer(three, 'p3', 1).playerIds).toEqual(['p1', 'p3', 'p4']);
      expect(three.playerIds).toEqual(['p3', 'p1', 'p4']);
    });

    it('returns the same setup for an unknown player or an edge move', () => {
      const three = { ...sniper, playerIds: ['p3', 'p1', 'p4'] };
      expect(movePlayer(three, 'p9', 1)).toBe(three);
      expect(movePlayer(three, 'p9', -1)).toBe(three);
      expect(movePlayer(three, 'p3', -1)).toBe(three);
      expect(movePlayer(three, 'p4', 1)).toBe(three);
    });

    it('sends players and fields in the moved order', () => {
      let setup: GameSetup = { ...sniper, playerIds: ['p3', 'p1', 'p4'], sniperTargets: targets };
      setup = movePlayer(movePlayer(setup, 'p4', -1), 'p4', -1);
      setup = { ...setup, sniperTargets: moveSniperTarget(setup.sniperTargets, 2, -1) };
      const request = createRequest(setup);
      expect(request).toEqual({
        type: 'practice',
        playerIds: ['p4', 'p3', 'p1'],
        practiceMode: 'sniper',
        sniperTargets: [targets[0], targets[2], targets[1]],
      });
      expect(CreateMatchRequest.safeParse(request).success).toBe(true);
    });

    it('sends fewer than 2 fields, so validation blocks the start', () => {
      const request = createRequest({ ...sniper, playerIds: ['p1'], sniperTargets: targets.slice(0, 1) });
      expect(request).toEqual({ type: 'practice', playerIds: ['p1'], practiceMode: 'sniper', sniperTargets: targets.slice(0, 1) });
      expect(CreateMatchRequest.safeParse(request).success).toBe(false);
    });

    it('sends no fields in the other modes and types', () => {
      const withTargets = { ...INITIAL_SETUP, sniperTargets: targets };
      for (const practiceMode of ['free_run', 'solo_501', 'checkouts'] as const) {
        expect(createRequest({ ...withTargets, type: 'practice', practiceMode, playerIds: ['p1'] })).not.toHaveProperty('sniperTargets');
      }
      expect(createRequest({ ...withTargets, practiceMode: 'sniper', playerIds: ['p1', 'p2'] })).not.toHaveProperty('sniperTargets');
      expect(createRequest({ ...withTargets, type: 'casual', practiceMode: 'sniper', playerIds: ['p1', 'p2'] })).not.toHaveProperty(
        'sniperTargets',
      );
    });
  });

  describe('Finisher', () => {
    const finisher = { ...INITIAL_SETUP, type: 'practice', practiceMode: 'finisher' } as const;
    const targets = [121, 40, 87] as const;
    const sixPlayers = ['p3', 'p1', 'p4', 'p2', 'p6', 'p5'];

    it('starts without checkouts', () => {
      expect(INITIAL_SETUP.finisherTargets).toEqual([]);
    });

    it('is a target practice like Snajper', () => {
      expect(isTargetPractice(finisher)).toBe(true);
      expect(isTargetPractice({ type: 'practice', practiceMode: 'sniper' })).toBe(true);
      for (const practiceMode of ['free_run', 'solo_501', 'checkouts'] as const) {
        expect(isTargetPractice({ type: 'practice', practiceMode })).toBe(false);
      }
      expect(isTargetPractice({ type: 'match', practiceMode: 'finisher' })).toBe(false);
      expect(isTargetPractice({ type: 'casual', practiceMode: 'sniper' })).toBe(false);
    });

    it('allows 1 to 6 players', () => {
      expect(playerLimit(finisher)).toEqual({ min: 1, max: 6 });
      expect(playerLimit({ type: 'match', practiceMode: 'finisher' })).toEqual({ min: 2, max: 2 });
      expect(playerLimit({ type: 'casual', practiceMode: 'finisher' })).toEqual({ min: 2, max: 4 });
    });

    it('picks 6 players and refuses the 7th', () => {
      const setup = sixPlayers.reduce<GameSetup>(pickPlayer, finisher);
      expect(setup.playerIds).toEqual(sixPlayers);
      expect(pickPlayer(setup, 'p7')).toBe(setup);
    });

    it('keeps 6 players when switching between Snajper and Finisher', () => {
      const setup = { ...finisher, playerIds: sixPlayers };
      const sniper = changePracticeMode(setup, 'sniper');
      expect(sniper.playerIds).toEqual(sixPlayers);
      expect(changePracticeMode(sniper, 'finisher').playerIds).toEqual(sixPlayers);
      expect(changePracticeMode(setup, 'free_run').playerIds).toEqual(['p3']);
    });

    it('keeps both target lists when the type or the mode changes', () => {
      const sniperTargets = [{ segment: 20, multiplier: 2 }] as const;
      const setup = { ...finisher, finisherTargets: targets, sniperTargets };
      for (const changed of [changePracticeMode(setup, 'sniper'), changePracticeMode(setup, 'solo_501'), changeType(setup, 'match')]) {
        expect(changed.finisherTargets).toBe(targets);
        expect(changed.sniperTargets).toBe(sniperTargets);
      }
    });

    it('sends players and checkouts in the set order', () => {
      let setup: GameSetup = { ...finisher, playerIds: ['p3', 'p1'], finisherTargets: targets };
      setup = movePlayer(setup, 'p1', -1);
      setup = { ...setup, finisherTargets: moveItem(setup.finisherTargets, 2, -1) };
      const request = createRequest(setup);
      expect(request).toEqual({ type: 'practice', playerIds: ['p1', 'p3'], practiceMode: 'finisher', finisherTargets: [121, 87, 40] });
      expect(CreateMatchRequest.safeParse(request).success).toBe(true);
    });

    it('sends 1 checkout, so validation blocks the start', () => {
      const request = createRequest({ ...finisher, playerIds: ['p1'], finisherTargets: [121] });
      expect(request).toEqual({ type: 'practice', playerIds: ['p1'], practiceMode: 'finisher', finisherTargets: [121] });
      expect(CreateMatchRequest.safeParse(request).success).toBe(false);
    });

    it('sends no checkouts in the other modes and types', () => {
      const withTargets = { ...INITIAL_SETUP, finisherTargets: targets, playerIds: ['p1', 'p2'] };
      for (const practiceMode of ['free_run', 'solo_501', 'checkouts', 'sniper'] as const) {
        expect(createRequest({ ...withTargets, type: 'practice', practiceMode })).not.toHaveProperty('finisherTargets');
      }
      for (const type of ['match', 'casual'] as const) {
        expect(createRequest({ ...withTargets, type, practiceMode: 'finisher' })).not.toHaveProperty('finisherTargets');
      }
    });
  });

  it.each(['free_run', 'solo_501'] as const)('sends no range for %s', (practiceMode) => {
    const request = createRequest({ ...INITIAL_SETUP, type: 'practice', playerIds: ['p1'], practiceMode, checkoutRange: '51-100' });
    expect(request).toEqual({ type: 'practice', playerIds: ['p1'], practiceMode });
    expect(request).not.toHaveProperty('checkoutRange');
    expect(CreateMatchRequest.safeParse(request).success).toBe(true);
  });
});
