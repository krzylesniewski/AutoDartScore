import { describe, expect, it } from 'vitest';
import {
  AbandonMatchRequest,
  ApiError,
  BestOf,
  CheckoutAttemptRequest,
  CheckoutSession,
  CommandRequest,
  CreateMatchRequest,
  ExpectedSeq,
  FinisherAttemptRequest,
  FinisherOrderRequest,
  HealthResponse,
  LegTurn,
  LegsToWin,
  MatchListItem,
  MatchListQuery,
  MatchSnapshot,
  REST_MISS_SOURCE,
  RestMissRequest,
  RestMissResult,
  ReviewQueue,
  ReviewResult,
  SniperDartRequest,
  SniperOrderRequest,
  STALE_STATE,
  StaleStateError,
  StartingScore,
  ThrowRecord,
  ThrowResult,
  UndoResult,
} from './index.js';

describe('StartingScore', () => {
  it.each([301, 501, 701])('accepts %i', (value) => {
    expect(StartingScore.parse(value)).toBe(value);
  });

  it.each([401, 0, 501.5])('rejects %d', (value) => {
    expect(StartingScore.safeParse(value).success).toBe(false);
  });
});

describe('BestOf', () => {
  it.each([1, 3, 5])('accepts %i', (value) => {
    expect(BestOf.parse(value)).toBe(value);
  });

  it.each([2, 0, 7])('rejects %i', (value) => {
    expect(BestOf.safeParse(value).success).toBe(false);
  });
});

describe('LegsToWin', () => {
  it.each([1, 9])('accepts %i', (value) => {
    expect(LegsToWin.parse(value)).toBe(value);
  });

  it.each([0, 10, 2.5])('rejects %d', (value) => {
    expect(LegsToWin.safeParse(value).success).toBe(false);
  });
});

describe('CreateMatchRequest', () => {
  it('defaults a 1v1 match to 301 and leaves the length to the server', () => {
    expect(CreateMatchRequest.parse({ type: 'match', playerIds: ['p1', 'p2'] })).toStrictEqual({
      type: 'match',
      playerIds: ['p1', 'p2'],
      startingScore: 301,
    });
  });

  it('accepts a match length as legs to win', () => {
    const parsed = CreateMatchRequest.parse({ type: 'match', playerIds: ['p1', 'p2'], legsToWin: 4 });
    expect(parsed).toStrictEqual({ type: 'match', playerIds: ['p1', 'p2'], startingScore: 301, legsToWin: 4 });
    expect('bestOf' in parsed).toBe(false);
  });

  it('rejects bestOf and legsToWin together', () => {
    const result = CreateMatchRequest.safeParse({ type: 'match', playerIds: ['p1', 'p2'], bestOf: 3, legsToWin: 2 });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['legsToWin']]);
  });

  it('keeps an explicit starting score and best of', () => {
    expect(CreateMatchRequest.parse({ type: 'match', playerIds: ['p1', 'p2'], startingScore: 501, bestOf: 3 })).toEqual({
      type: 'match',
      playerIds: ['p1', 'p2'],
      startingScore: 501,
      bestOf: 3,
    });
  });

  it('defaults a casual game to 301', () => {
    expect(CreateMatchRequest.parse({ type: 'casual', playerIds: ['p1', 'p2', 'p3'] })).toEqual({
      type: 'casual',
      playerIds: ['p1', 'p2', 'p3'],
      startingScore: 301,
    });
  });

  it.each(['free_run', 'solo_501'])('accepts practice %s', (practiceMode) => {
    const request = { type: 'practice', practiceMode, playerIds: ['p1'] };
    expect(CreateMatchRequest.parse(request)).toEqual(request);
  });

  it.each([
    ['a match with one player', { type: 'match', playerIds: ['p1'] }],
    ['a match with three players', { type: 'match', playerIds: ['p1', 'p2', 'p3'] }],
    ['a casual game with one player', { type: 'casual', playerIds: ['p1'] }],
    ['a casual game with five players', { type: 'casual', playerIds: ['p1', 'p2', 'p3', 'p4', 'p5'] }],
    ['a practice with no player', { type: 'practice', practiceMode: 'solo_501', playerIds: [] }],
    ['a practice with two players', { type: 'practice', practiceMode: 'free_run', playerIds: ['p1', 'p2'] }],
  ])('rejects %s', (_name, value) => {
    expect(CreateMatchRequest.safeParse(value).success).toBe(false);
  });

  it.each([
    ['match', { type: 'match', playerIds: ['p1', 'p1'] }],
    ['casual', { type: 'casual', playerIds: ['p1', 'p2', 'p1'] }],
  ])('rejects duplicate players in a %s', (_name, value) => {
    expect(CreateMatchRequest.safeParse(value).success).toBe(false);
  });

  it.each(['2-50', '51-100'])('accepts checkout practice with the range %s', (checkoutRange) => {
    const request = { type: 'practice', practiceMode: 'checkouts', playerIds: ['p1'], checkoutRange };
    expect(CreateMatchRequest.parse(request)).toEqual(request);
  });

  it('rejects checkout practice without a range', () => {
    const result = CreateMatchRequest.safeParse({ type: 'practice', practiceMode: 'checkouts', playerIds: ['p1'] });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['checkoutRange']]);
  });

  it.each(['free_run', 'solo_501'])('rejects a checkout range in practice %s', (practiceMode) => {
    const result = CreateMatchRequest.safeParse({ type: 'practice', practiceMode, playerIds: ['p1'], checkoutRange: '2-50' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['checkoutRange']]);
  });

  it('rejects an unknown checkout range', () => {
    expect(
      CreateMatchRequest.safeParse({ type: 'practice', practiceMode: 'checkouts', playerIds: ['p1'], checkoutRange: '0-50' }).success,
    ).toBe(false);
  });

  describe('Snajper', () => {
    const D20 = { segment: 20, multiplier: 2 };
    const D6 = { segment: 6, multiplier: 2 };
    const sniper = (playerIds: string[], sniperTargets?: unknown[]) => ({
      type: 'practice',
      practiceMode: 'sniper',
      playerIds,
      sniperTargets,
    });

    function issuePaths(value: unknown) {
      const result = CreateMatchRequest.safeParse(value);
      expect(result.success).toBe(false);
      return result.error?.issues.map((issue) => issue.path);
    }

    it.each([
      ['1 player and 2 targets', ['p1'], [D20, D6]],
      ['4 players and 6 targets', ['p1', 'p2', 'p3', 'p4'], [1, 2, 3, 4, 5, 6].map((segment) => ({ segment, multiplier: 3 }))],
      ['Outer Bull and Bull', ['p1', 'p2'], [D20, { segment: 25, multiplier: 1 }, { segment: 25, multiplier: 2 }]],
    ])('accepts %s', (_name, playerIds, targets) => {
      const request = sniper(playerIds, targets);
      expect(CreateMatchRequest.parse(request)).toEqual(request);
    });

    it('rejects 7 players', () => {
      expect(issuePaths(sniper(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'], [D20, D6]))).toEqual([['playerIds']]);
    });

    it('accepts 6 players', () => {
      const request = sniper(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], [D20, D6]);
      expect(CreateMatchRequest.parse(request)).toEqual(request);
    });

    it('rejects a duplicate player', () => {
      expect(issuePaths(sniper(['p1', 'p2', 'p1'], [D20, D6]))?.map((path) => path[0])).toEqual(['playerIds']);
    });

    it('rejects a game without targets', () => {
      expect(issuePaths(sniper(['p1', 'p2']))).toEqual([['sniperTargets']]);
    });

    it.each([
      ['1 target', [D20]],
      ['7 targets', [1, 2, 3, 4, 5, 6, 7].map((segment) => ({ segment, multiplier: 1 }))],
      ['a duplicate target', [D20, D6, { segment: 20, multiplier: 2 }]],
    ])('rejects %s', (_name, targets) => {
      expect(issuePaths(sniper(['p1'], targets))).toEqual([['sniperTargets']]);
    });

    it('rejects a treble Bull target', () => {
      expect(issuePaths(sniper(['p1'], [D20, { segment: 25, multiplier: 3 }]))).toEqual([['sniperTargets', 1, 'multiplier']]);
    });

    it.each([
      ['free_run', {}],
      ['solo_501', {}],
      ['checkouts', { checkoutRange: '2-50' }],
    ])('rejects targets in practice %s', (practiceMode, extra) => {
      expect(issuePaths({ type: 'practice', practiceMode, playerIds: ['p1'], sniperTargets: [D20, D6], ...extra })).toEqual([
        ['sniperTargets'],
      ]);
    });
  });

  describe('Finisher', () => {
    const SIX = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    const finisher = (playerIds: string[], finisherTargets?: number[]) => ({
      type: 'practice',
      practiceMode: 'finisher',
      playerIds,
      finisherTargets,
    });

    function issuePaths(value: unknown) {
      const result = CreateMatchRequest.safeParse(value);
      expect(result.success).toBe(false);
      return result.error?.issues.map((issue) => issue.path);
    }

    it.each([
      ['1 player and 2 targets', ['p1'], [40, 170]],
      ['6 players and 6 targets', SIX, [2, 40, 81, 100, 121, 170]],
    ])('accepts %s', (_name, playerIds, targets) => {
      const request = finisher(playerIds, targets);
      expect(CreateMatchRequest.parse(request)).toEqual(request);
    });

    it('rejects no players, 7 players and a duplicate player', () => {
      expect(issuePaths(finisher([], [40, 170]))).toEqual([['playerIds']]);
      expect(issuePaths(finisher([...SIX, 'p7'], [40, 170]))).toEqual([['playerIds']]);
      expect(issuePaths(finisher(['p1', 'p1'], [40, 170]))?.map((path) => path[0])).toEqual(['playerIds']);
    });

    it.each([
      ['1 target', [40]],
      ['7 targets', [2, 3, 4, 5, 6, 7, 8]],
      ['a duplicate target', [40, 170, 40]],
    ])('rejects %s', (_name, targets) => {
      expect(issuePaths(finisher(['p1'], targets))).toEqual([['finisherTargets']]);
    });

    it('rejects an impossible target', () => {
      expect(issuePaths(finisher(['p1'], [40, 169]))).toEqual([['finisherTargets', 1]]);
    });

    it('rejects a game without targets', () => {
      expect(issuePaths(finisher(['p1', 'p2']))).toEqual([['finisherTargets']]);
    });

    it.each([
      ['free_run', {}],
      ['solo_501', {}],
      ['checkouts', { checkoutRange: '2-50' }],
      [
        'sniper',
        {
          sniperTargets: [
            { segment: 20, multiplier: 2 },
            { segment: 6, multiplier: 2 },
          ],
        },
      ],
    ])('rejects Finisher targets in practice %s', (practiceMode, extra) => {
      expect(issuePaths({ type: 'practice', practiceMode, playerIds: ['p1'], finisherTargets: [40, 170], ...extra })).toEqual([
        ['finisherTargets'],
      ]);
    });

    it('rejects Snajper targets and a checkout range', () => {
      const request = finisher(['p1'], [40, 170]);
      const sniperTargets = [
        { segment: 20, multiplier: 2 },
        { segment: 6, multiplier: 2 },
      ];
      expect(issuePaths({ ...request, sniperTargets })).toEqual([['sniperTargets']]);
      expect(issuePaths({ ...request, checkoutRange: '2-50' })).toEqual([['checkoutRange']]);
    });
  });

  it.each([
    ['startingScore 401', { type: 'match', playerIds: ['p1', 'p2'], startingScore: 401 }],
    ['bestOf 2', { type: 'match', playerIds: ['p1', 'p2'], bestOf: 2 }],
    ['legsToWin 0', { type: 'match', playerIds: ['p1', 'p2'], legsToWin: 0 }],
    ['legsToWin 10', { type: 'match', playerIds: ['p1', 'p2'], legsToWin: 10 }],
    ['startingScore 401 in casual', { type: 'casual', playerIds: ['p1', 'p2'], startingScore: 401 }],
    ['an unknown practice mode', { type: 'practice', practiceMode: 'around_the_clock', playerIds: ['p1'] }],
    ['an unknown type', { type: 'tournament', playerIds: ['p1', 'p2'] }],
  ])('rejects %s', (_name, value) => {
    expect(CreateMatchRequest.safeParse(value).success).toBe(false);
  });
});

const throwRecord = {
  id: 't1',
  matchId: 'm1',
  eventId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
  source: 'keypad',
  sequence: 0,
  segment: 20,
  multiplier: 3,
  confidence: 1,
  detectedAt: '2026-10-15T18:30:12.345Z',
  receivedAt: '2026-10-15T18:30:12.400Z',
};

const snapshot = {
  id: 'm1',
  type: 'match',
  practiceMode: null,
  startingScore: 301,
  legsToWin: 2,
  countsToStats: true,
  createdAt: '2026-10-15T18:30:00.000Z',
  finished: false,
  status: 'in_progress',
  abandonment: null,
  endedAt: null,
  finishedAt: null,
  editableUntil: null,
  round: 1,
  startedAt: null,
  legStartedAt: null,
  pausedMs: 0,
  legPausedMs: 0,
  eventSeq: 1,
  currentPlayerId: 'p1',
  legIndex: 0,
  turnIndex: 0,
  currentDarts: [{ segment: 20, multiplier: 3 }],
  legTurns: [],
  players: [
    { id: 'p1', name: 'Anna', avatar: '🎯', color: 1, guest: false, remaining: 241, legsWon: 0, place: null, dartsThrownInLeg: 1 },
    { id: 'p2', name: 'Bartek', avatar: null, color: 7, guest: true, remaining: 301, legsWon: 0, place: null, dartsThrownInLeg: 0 },
  ],
  winnerId: null,
  placements: [],
  freeRun: null,
  checkouts: null,
  sniper: null,
  finisher: null,
  tournament: null,
  lastTurnThrows: [],
  awaitingReview: false,
};

const pendingThrow = {
  id: 't2',
  sequence: 1,
  source: 'camera-1',
  confidence: 0.5,
  reading: { segment: 20, multiplier: 1 },
  value: { segment: 20, multiplier: 1 },
  status: 'pending',
  scoring: 'waiting',
  review: { reason: 'low_confidence', flaggedBy: 'system', candidates: [], resolved: null },
};

const checkoutSession = {
  range: '51-100',
  target: 81,
  attempts: 2,
  successes: 1,
  skips: 1,
  history: [
    { target: 100, success: false },
    { target: 64, success: true },
  ],
};

describe('CheckoutSession', () => {
  it('accepts a session and one without attempts', () => {
    expect(CheckoutSession.parse(checkoutSession)).toEqual(checkoutSession);
    const fresh = { range: '2-50', target: 2, attempts: 0, successes: 0, skips: 0, history: [] };
    expect(CheckoutSession.parse(fresh)).toEqual(fresh);
  });

  it.each([
    ['more attempts than the history', { ...checkoutSession, attempts: 3 }],
    ['fewer attempts than the history', { ...checkoutSession, attempts: 1 }],
    ['more successes than in the history', { ...checkoutSession, successes: 2 }],
    ['fewer successes than in the history', { ...checkoutSession, successes: 0 }],
    ['an unknown range', { ...checkoutSession, range: '0-50' }],
    ['target 1', { ...checkoutSession, target: 1 }],
    ['target 101', { ...checkoutSession, target: 101 }],
    ['no skips', { ...checkoutSession, skips: undefined }],
    ['negative skips', { ...checkoutSession, skips: -1 }],
    ['fractional skips', { ...checkoutSession, skips: 0.5 }],
    ['skips as a string', { ...checkoutSession, skips: '1' }],
  ])('rejects %s', (_name, value) => {
    expect(CheckoutSession.safeParse(value).success).toBe(false);
  });

  it('accepts skips without attempts', () => {
    const skipped = { range: '2-50', target: 30, attempts: 0, successes: 0, skips: 2, history: [] };
    expect(CheckoutSession.parse(skipped)).toEqual(skipped);
  });

  it('does not carry a seed or a rule', () => {
    expect(CheckoutSession.parse({ ...checkoutSession, seed: 42, rule: 'repeat_on_miss' })).toEqual(checkoutSession);
  });
});

describe('CheckoutAttemptRequest', () => {
  it('accepts a success and a failure', () => {
    expect(CheckoutAttemptRequest.parse({ success: true })).toEqual({ success: true });
    expect(CheckoutAttemptRequest.parse({ success: false })).toEqual({ success: false });
  });

  it('accepts an optional expectedSeq', () => {
    expect(CheckoutAttemptRequest.parse({ success: true, expectedSeq: 4 })).toEqual({ success: true, expectedSeq: 4 });
    expect(CheckoutAttemptRequest.safeParse({ success: true, expectedSeq: -1 }).success).toBe(false);
  });

  it.each([
    ['an empty body', {}],
    ['a string', { success: 'true' }],
    ['a number', { success: 1 }],
    ['tripleMiss false', { success: false, tripleMiss: false }],
    ['tripleMiss as a string', { success: false, tripleMiss: 'true' }],
  ])('rejects %s', (_name, value) => {
    expect(CheckoutAttemptRequest.safeParse(value).success).toBe(false);
  });

  it('accepts a triple miss as a failure', () => {
    expect(CheckoutAttemptRequest.parse({ success: false, tripleMiss: true, expectedSeq: 2 })).toEqual({
      success: false,
      tripleMiss: true,
      expectedSeq: 2,
    });
  });

  it('rejects a triple miss marked as a success, on the tripleMiss path', () => {
    const result = CheckoutAttemptRequest.safeParse({ success: true, tripleMiss: true });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['tripleMiss']]);
  });
});

describe('SniperDartRequest', () => {
  it('accepts a hit and a miss', () => {
    expect(SniperDartRequest.parse({ hit: true })).toEqual({ hit: true });
    expect(SniperDartRequest.parse({ hit: false })).toEqual({ hit: false });
    expect(SniperDartRequest.parse({ hit: false, tripleMiss: true })).toEqual({ hit: false, tripleMiss: true });
  });

  it('accepts an optional expectedSeq', () => {
    expect(SniperDartRequest.parse({ hit: false, expectedSeq: 7 })).toEqual({ hit: false, expectedSeq: 7 });
    expect(SniperDartRequest.safeParse({ hit: true, expectedSeq: -1 }).success).toBe(false);
  });

  it.each([
    ['an empty body', {}],
    ['a string', { hit: 'yes' }],
    ['a number', { hit: 1 }],
    ['a triple miss with a hit', { hit: true, tripleMiss: true }],
    ['tripleMiss false', { hit: false, tripleMiss: false }],
  ])('rejects %s', (_name, value) => {
    expect(SniperDartRequest.safeParse(value).success).toBe(false);
  });
});

describe('SniperOrderRequest', () => {
  const targets = [
    { segment: 20, multiplier: 2 },
    { segment: 25, multiplier: 2 },
  ];

  it('accepts a player order', () => {
    expect(SniperOrderRequest.parse({ playerIds: ['p2', 'p1'] })).toEqual({ playerIds: ['p2', 'p1'] });
    expect(SniperOrderRequest.parse({ playerIds: ['p2', 'p1'], expectedSeq: 4 })).toEqual({ playerIds: ['p2', 'p1'], expectedSeq: 4 });
  });

  it('accepts a target order', () => {
    expect(SniperOrderRequest.parse({ targets, expectedSeq: 0 })).toEqual({ targets, expectedSeq: 0 });
  });

  it.each([
    ['both lists', { playerIds: ['p1', 'p2'], targets }],
    ['neither list', {}],
    ['only expectedSeq', { expectedSeq: 3 }],
    ['duplicate players', { playerIds: ['p1', 'p1'] }],
    ['duplicate targets', { targets: [targets[0], targets[0]] }],
    ['25 x 3', { targets: [targets[0], { segment: 25, multiplier: 3 }] }],
    ['no players', { playerIds: [] }],
    ['7 players', { playerIds: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'] }],
    ['1 target', { targets: [targets[0]] }],
    ['7 targets', { targets: [1, 2, 3, 4, 5, 6, 7].map((segment) => ({ segment, multiplier: 1 })) }],
    ['a negative expectedSeq', { playerIds: ['p2', 'p1'], expectedSeq: -1 }],
  ])('rejects %s', (_name, value) => {
    expect(SniperOrderRequest.safeParse(value).success).toBe(false);
  });
});

describe('FinisherAttemptRequest', () => {
  it('accepts a closed and a failed attempt with an optional expectedSeq', () => {
    expect(FinisherAttemptRequest.parse({ success: true })).toEqual({ success: true });
    expect(FinisherAttemptRequest.parse({ success: false, expectedSeq: 7 })).toEqual({ success: false, expectedSeq: 7 });
  });

  it.each([
    ['an empty body', {}],
    ['a string', { success: 'yes' }],
    ['a number', { success: 1 }],
    ['a negative expectedSeq', { success: true, expectedSeq: -1 }],
  ])('rejects %s', (_name, value) => {
    expect(FinisherAttemptRequest.safeParse(value).success).toBe(false);
  });
});

describe('FinisherOrderRequest', () => {
  it('accepts a player order of 1 to 6 players', () => {
    const six = ['p6', 'p5', 'p4', 'p3', 'p2', 'p1'];
    expect(FinisherOrderRequest.parse({ playerIds: six })).toEqual({ playerIds: six });
    expect(FinisherOrderRequest.parse({ playerIds: ['p1'], expectedSeq: 4 })).toEqual({ playerIds: ['p1'], expectedSeq: 4 });
  });

  it('accepts a target order of 2 to 6 targets', () => {
    expect(FinisherOrderRequest.parse({ targets: [40, 121], expectedSeq: 0 })).toEqual({ targets: [40, 121], expectedSeq: 0 });
    expect(FinisherOrderRequest.parse({ targets: [2, 40, 81, 100, 121, 170] }).targets).toHaveLength(6);
  });

  it('names the problem for duplicate targets and for both lists', () => {
    const messages = (value: unknown) => FinisherOrderRequest.safeParse(value).error?.issues.map((issue) => issue.message);
    expect(messages({ targets: [40, 40] })).toEqual(['Finisher targets must be distinct']);
    expect(messages({ playerIds: ['p1', 'p2'], targets: [40, 121] })).toEqual(['Give either playerIds or targets']);
  });

  it.each([
    ['neither list', {}],
    ['only expectedSeq', { expectedSeq: 3 }],
    ['duplicate players', { playerIds: ['p1', 'p1'] }],
    ['no players', { playerIds: [] }],
    ['7 players', { playerIds: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'] }],
    ['1 target', { targets: [40] }],
    ['7 targets', { targets: [2, 3, 4, 5, 6, 7, 8] }],
    ['target 159', { targets: [40, 159] }],
    ['a negative expectedSeq', { targets: [40, 121], expectedSeq: -1 }],
  ])('rejects %s', (_name, value) => {
    expect(FinisherOrderRequest.safeParse(value).success).toBe(false);
  });
});

describe('ThrowRecord', () => {
  it('accepts a stored throw', () => {
    expect(ThrowRecord.parse(throwRecord)).toEqual(throwRecord);
  });

  it('rejects a treble Bull', () => {
    expect(ThrowRecord.safeParse({ ...throwRecord, segment: 25, multiplier: 3 }).success).toBe(false);
  });

  it('accepts a stored throw with the review it came with', () => {
    const reviewed = {
      ...throwRecord,
      confidence: 0.5,
      review: { reason: 'low_confidence', candidates: [{ segment: 20, multiplier: 1, probability: 0.5 }] },
    };
    expect(ThrowRecord.parse(reviewed)).toEqual(reviewed);
  });

  it('rejects a stored review with the manual reason', () => {
    expect(ThrowRecord.safeParse({ ...throwRecord, review: { reason: 'manual', candidates: [] } }).success).toBe(false);
  });

  it('accepts a stored throw with a photo id and rejects an invalid one', () => {
    const withPhoto = { ...throwRecord, photoId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d' };
    expect(ThrowRecord.parse(withPhoto)).toEqual(withPhoto);
    expect(ThrowRecord.parse(throwRecord)).not.toHaveProperty('photoId');
    expect(ThrowRecord.safeParse({ ...throwRecord, photoId: 'zdjecie' }).success).toBe(false);
    expect(ThrowRecord.safeParse({ ...throwRecord, photoId: null }).success).toBe(false);
  });
});

const legTurn = {
  playerId: 'p1',
  turnIndex: 0,
  darts: [
    { segment: 20, multiplier: 3 },
    { segment: 20, multiplier: 3 },
    { segment: 20, multiplier: 3 },
  ],
  points: 180,
  remainingAfter: 121,
  bust: false,
};

describe('LegTurn', () => {
  it('accepts a 1v1 turn', () => {
    expect(LegTurn.parse(legTurn)).toEqual(legTurn);
  });

  it('accepts a bust that keeps the score before the turn', () => {
    const bust = {
      playerId: 'p1',
      turnIndex: 2,
      darts: [
        { segment: 20, multiplier: 3 },
        { segment: 20, multiplier: 3 },
      ],
      points: 0,
      remainingAfter: 121,
      bust: true,
    };
    expect(LegTurn.parse(bust)).toEqual(bust);
  });

  it('accepts a free run turn without a remaining score', () => {
    const freeRun = { ...legTurn, remainingAfter: null };
    expect(LegTurn.parse(freeRun)).toEqual(freeRun);
  });

  it.each([
    ['0 darts', { ...legTurn, darts: [] }],
    ['4 darts', { ...legTurn, darts: [...legTurn.darts, { segment: 1, multiplier: 1 }] }],
    ['a bust with points', { ...legTurn, points: 60, bust: true }],
    ['a bust without a remaining score', { ...legTurn, points: 0, remainingAfter: null, bust: true }],
    ['181 points', { ...legTurn, points: 181 }],
  ])('rejects %s', (_name, value) => {
    expect(LegTurn.safeParse(value).success).toBe(false);
  });
});

describe('MatchSnapshot', () => {
  it('accepts a 1v1 snapshot', () => {
    expect(MatchSnapshot.parse(snapshot)).toEqual(snapshot);
  });

  it('accepts a snapshot with closed turns of the leg', () => {
    const withTurns = {
      ...snapshot,
      legTurns: [
        legTurn,
        { ...legTurn, playerId: 'p2', turnIndex: 1, darts: [{ segment: 0, multiplier: 0 }], points: 0, remainingAfter: 301 },
      ],
    };
    expect(MatchSnapshot.parse(withTurns)).toEqual(withTurns);
  });

  it('rejects a snapshot with more than 9 legs to win', () => {
    expect(MatchSnapshot.safeParse({ ...snapshot, legsToWin: 10 }).success).toBe(false);
  });

  it('rejects a snapshot without legTurns', () => {
    expect(MatchSnapshot.safeParse({ ...snapshot, legTurns: undefined }).success).toBe(false);
  });

  it('accepts a free run snapshot', () => {
    const freeRun = {
      ...snapshot,
      type: 'practice',
      practiceMode: 'free_run',
      startingScore: null,
      legsToWin: null,
      countsToStats: false,
      currentDarts: [],
      players: [
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: false, remaining: null, legsWon: null, place: null, dartsThrownInLeg: 3 },
      ],
      freeRun: { dartsThrown: 3, totalPoints: 100, average: 100 },
    };
    expect(MatchSnapshot.parse(freeRun)).toEqual(freeRun);
  });

  it('accepts a checkout practice snapshot', () => {
    const checkouts = {
      ...snapshot,
      type: 'practice',
      practiceMode: 'checkouts',
      startingScore: null,
      legsToWin: null,
      countsToStats: false,
      round: null,
      startedAt: null,
      legStartedAt: null,
      turnIndex: 2,
      currentDarts: [],
      players: [
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: false, remaining: null, legsWon: null, place: null, dartsThrownInLeg: 0 },
      ],
      checkouts: checkoutSession,
    };
    expect(MatchSnapshot.parse(checkouts)).toEqual(checkouts);
  });

  it('accepts a finished Snajper snapshot and requires the sniper key', () => {
    const sniper = {
      ...snapshot,
      type: 'practice',
      practiceMode: 'sniper',
      startingScore: null,
      legsToWin: null,
      countsToStats: false,
      finished: true,
      status: 'finished',
      round: null,
      currentPlayerId: null,
      currentDarts: [],
      players: [
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: false, remaining: null, legsWon: null, place: 1, dartsThrownInLeg: 0 },
        { id: 'p2', name: 'Bartek', avatar: null, color: 7, guest: true, remaining: null, legsWon: null, place: 2, dartsThrownInLeg: 0 },
      ],
      winnerId: 'p1',
      placements: [
        { playerId: 'p1', place: 1 },
        { playerId: 'p2', place: 2 },
      ],
      sniper: {
        targets: [
          { segment: 20, multiplier: 2 },
          { segment: 25, multiplier: 2 },
        ],
        targetIndex: 1,
        currentDarts: 0,
        players: [
          {
            playerId: 'p1',
            results: [
              { hit: true, darts: 2 },
              { hit: true, darts: 1 },
            ],
          },
          {
            playerId: 'p2',
            results: [
              { hit: false, darts: 0 },
              { hit: true, darts: 4 },
            ],
          },
        ],
        ranking: [
          { playerId: 'p1', place: 1, targetsHit: 2, darts: 3 },
          { playerId: 'p2', place: 2, targetsHit: 1, darts: 4 },
        ],
        movablePlayers: [false, false],
        movableTargets: [false, false],
      },
    };
    expect(MatchSnapshot.parse(sniper)).toEqual(sniper);
    expect(MatchSnapshot.safeParse({ ...snapshot, sniper: undefined }).success).toBe(false);
  });

  it('accepts a Finisher snapshot and requires the finisher key', () => {
    const finisher = {
      ...snapshot,
      type: 'practice',
      practiceMode: 'finisher',
      startingScore: null,
      legsToWin: null,
      countsToStats: false,
      round: null,
      currentDarts: [],
      finisher: {
        targets: [40, 121],
        targetIndex: 0,
        currentAttempts: 1,
        players: [
          { playerId: 'p1', results: [] },
          { playerId: 'p2', results: [] },
        ],
        ranking: [],
        movablePlayers: [false, true],
        movableTargets: [false, true],
      },
    };
    expect(MatchSnapshot.parse(finisher)).toEqual(finisher);
    expect(MatchSnapshot.safeParse({ ...snapshot, finisher: undefined }).success).toBe(false);
  });

  it('accepts 6 players and rejects 7', () => {
    const players = (count: number) => Array.from({ length: count }, (_, index) => ({ ...snapshot.players[0], id: `p${index + 1}` }));
    expect(MatchSnapshot.safeParse({ ...snapshot, players: players(6) }).success).toBe(true);
    expect(MatchSnapshot.safeParse({ ...snapshot, players: players(7) }).success).toBe(false);
  });

  it('rejects a negative eventSeq', () => {
    expect(MatchSnapshot.safeParse({ ...snapshot, eventSeq: -1 }).success).toBe(false);
  });

  it('accepts a tournament match and requires the tournament key', () => {
    const tournamentMatch = { ...snapshot, tournament: { id: 't1', name: 'Liga listopad', fixtureId: 'p-sf-2', label: 'Półfinał 2' } };
    expect(MatchSnapshot.parse(tournamentMatch)).toEqual(tournamentMatch);
    expect(MatchSnapshot.safeParse({ ...snapshot, tournament: undefined }).success).toBe(false);
    expect(MatchSnapshot.safeParse({ ...snapshot, tournament: { id: 't1', name: 'Liga', fixtureId: 'g-1', label: '' } }).success).toBe(
      false,
    );
  });

  it.each([
    ['a missing color', undefined],
    ['color 0', 0],
    ['color 17', 17],
    ['a fractional color', 1.5],
  ])('rejects a player with %s', (_name, color) => {
    const [anna, bartek] = snapshot.players;
    expect(MatchSnapshot.safeParse({ ...snapshot, players: [{ ...anna, color }, bartek] }).success).toBe(false);
  });

  it('requires status', () => {
    expect(MatchSnapshot.safeParse({ ...snapshot, status: undefined }).success).toBe(false);
  });

  it('accepts an abandoned snapshot', () => {
    const abandoned = { ...snapshot, status: 'abandoned', abandonment: { playerId: 'p1', reason: null, at: '2026-10-15T18:40:00.000Z' } };
    expect(MatchSnapshot.parse(abandoned)).toEqual(abandoned);
  });

  it('accepts an ended snapshot', () => {
    const ended = { ...snapshot, status: 'ended', endedAt: '2026-10-15T18:40:00.000Z' };
    expect(MatchSnapshot.parse(ended)).toEqual(ended);
  });

  it('rejects an endedAt that is not an ISO date', () => {
    expect(MatchSnapshot.safeParse({ ...snapshot, status: 'ended', endedAt: 'wczoraj' }).success).toBe(false);
  });

  it('accepts a finished snapshot with the undo window', () => {
    const finished = {
      ...snapshot,
      finished: true,
      status: 'finished',
      finishedAt: '2026-10-15T18:40:00.000Z',
      editableUntil: '2026-10-15T18:45:00.000Z',
    };
    expect(MatchSnapshot.parse(finished)).toEqual(finished);
  });

  it.each(['finishedAt', 'editableUntil'])('rejects a %s that is not an ISO date', (field) => {
    expect(MatchSnapshot.safeParse({ ...snapshot, [field]: 'za pięć minut' }).success).toBe(false);
  });

  it.each(['finishedAt', 'editableUntil'])('requires %s', (field) => {
    expect(MatchSnapshot.safeParse({ ...snapshot, [field]: undefined }).success).toBe(false);
  });

  it('accepts a snapshot with game and leg times', () => {
    const timed = {
      ...snapshot,
      round: 7,
      startedAt: '2026-10-15T18:30:05.000Z',
      legStartedAt: '2026-10-15T18:35:00.000Z',
      pausedMs: 60_000,
      legPausedMs: 0,
    };
    expect(MatchSnapshot.parse(timed)).toEqual(timed);
  });

  it.each(['round', 'startedAt', 'legStartedAt', 'pausedMs', 'legPausedMs'])('requires %s', (field) => {
    expect(MatchSnapshot.safeParse({ ...snapshot, [field]: undefined }).success).toBe(false);
  });

  it('rejects round 0', () => {
    expect(MatchSnapshot.safeParse({ ...snapshot, round: 0 }).success).toBe(false);
  });

  it.each(['pausedMs', 'legPausedMs'])('rejects a negative or non-integer %s', (field) => {
    expect(MatchSnapshot.safeParse({ ...snapshot, [field]: -1 }).success).toBe(false);
    expect(MatchSnapshot.safeParse({ ...snapshot, [field]: 1.5 }).success).toBe(false);
  });

  it.each(['startedAt', 'legStartedAt'])('rejects a %s that is not an ISO date', (field) => {
    expect(MatchSnapshot.safeParse({ ...snapshot, [field]: 'przed chwilą' }).success).toBe(false);
  });

  it('accepts a snapshot with the throws of the latest turn waiting for review', () => {
    const counted = {
      ...pendingThrow,
      id: 't1',
      sequence: 0,
      confidence: 1,
      reading: { segment: 20, multiplier: 3 },
      value: { segment: 20, multiplier: 3 },
      status: 'confirmed',
      scoring: 'counted',
      review: null,
    };
    const waiting = { ...snapshot, lastTurnThrows: [counted, pendingThrow], awaitingReview: true };
    expect(MatchSnapshot.parse(waiting)).toEqual(waiting);
  });

  it('rejects more than 3 throws in the latest turn', () => {
    expect(MatchSnapshot.safeParse({ ...snapshot, lastTurnThrows: [pendingThrow, pendingThrow, pendingThrow] }).success).toBe(true);
    expect(MatchSnapshot.safeParse({ ...snapshot, lastTurnThrows: [pendingThrow, pendingThrow, pendingThrow, pendingThrow] }).success).toBe(
      false,
    );
  });

  it.each(['lastTurnThrows', 'awaitingReview'])('requires %s', (field) => {
    expect(MatchSnapshot.safeParse({ ...snapshot, [field]: undefined }).success).toBe(false);
  });
});

describe('AbandonMatchRequest', () => {
  it('trims the reason', () => {
    expect(AbandonMatchRequest.parse({ playerId: 'p1', reason: '  koniec prądu  ' })).toEqual({ playerId: 'p1', reason: 'koniec prądu' });
  });

  it('accepts a request without a reason', () => {
    expect(AbandonMatchRequest.parse({ playerId: 'p1' })).toEqual({ playerId: 'p1' });
  });

  it('accepts an optional expectedSeq', () => {
    expect(AbandonMatchRequest.parse({ playerId: 'p1', expectedSeq: 0 })).toEqual({ playerId: 'p1', expectedSeq: 0 });
    expect(AbandonMatchRequest.safeParse({ playerId: 'p1', expectedSeq: '0' }).success).toBe(false);
  });

  it.each([
    ['an empty reason', { playerId: 'p1', reason: '   ' }],
    ['a reason over 200 characters', { playerId: 'p1', reason: 'x'.repeat(201) }],
    ['a missing player', { reason: 'koniec' }],
  ])('rejects %s', (_name, value) => {
    expect(AbandonMatchRequest.safeParse(value).success).toBe(false);
  });

  it('accepts a reason of 200 characters', () => {
    expect(AbandonMatchRequest.safeParse({ playerId: 'p1', reason: 'x'.repeat(200) }).success).toBe(true);
  });
});

describe('MatchListItem and MatchListQuery', () => {
  it('parses a list item', () => {
    const {
      id,
      type,
      practiceMode,
      startingScore,
      legsToWin,
      createdAt,
      status,
      abandonment,
      currentPlayerId,
      legIndex,
      players,
      freeRun,
      checkouts,
      sniper,
      finisher,
      winnerId,
      placements,
      endedAt,
      tournament,
    } = snapshot;
    const item = {
      id,
      type,
      practiceMode,
      startingScore,
      legsToWin,
      createdAt,
      status,
      abandonment,
      currentPlayerId,
      legIndex,
      players,
      freeRun,
      checkouts,
      sniper,
      finisher,
      winnerId,
      placements,
      endedAt,
      tournament,
      updatedAt: '2026-10-15T18:31:00.000Z',
    };
    expect(MatchListItem.parse(item)).toEqual(item);
    expect(MatchListItem.safeParse({ ...item, updatedAt: undefined }).success).toBe(false);
  });

  it('parses a checkout practice list item', () => {
    const { id, createdAt, status, abandonment, legIndex, winnerId, placements, endedAt } = snapshot;
    const item = {
      id,
      type: 'practice',
      practiceMode: 'checkouts',
      startingScore: null,
      legsToWin: null,
      createdAt,
      status,
      abandonment,
      currentPlayerId: 'p1',
      legIndex,
      players: [
        { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: false, remaining: null, legsWon: null, place: null, dartsThrownInLeg: 0 },
      ],
      freeRun: null,
      checkouts: checkoutSession,
      sniper: null,
      finisher: null,
      winnerId,
      placements,
      endedAt,
      tournament: null,
      updatedAt: '2026-10-15T18:31:00.000Z',
    };
    expect(MatchListItem.parse(item)).toEqual(item);
    expect(MatchListItem.safeParse({ ...item, checkouts: undefined }).success).toBe(false);
    expect(MatchListItem.safeParse({ ...item, sniper: undefined }).success).toBe(false);
    expect(MatchListItem.safeParse({ ...item, finisher: undefined }).success).toBe(false);
  });

  it('requires the result fields', () => {
    const {
      id,
      type,
      practiceMode,
      startingScore,
      legsToWin,
      createdAt,
      status,
      abandonment,
      currentPlayerId,
      legIndex,
      players,
      freeRun,
      checkouts,
      sniper,
      finisher,
      winnerId,
      placements,
      endedAt,
      tournament,
    } = snapshot;
    const item = {
      id,
      type,
      practiceMode,
      startingScore,
      legsToWin,
      createdAt,
      status,
      abandonment,
      currentPlayerId,
      legIndex,
      players,
      freeRun,
      checkouts,
      sniper,
      finisher,
      winnerId,
      placements,
      endedAt,
      tournament,
      updatedAt: '2026-10-15T18:31:00.000Z',
    };
    expect(MatchListItem.safeParse({ ...item, winnerId: undefined }).success).toBe(false);
    expect(MatchListItem.safeParse({ ...item, placements: undefined }).success).toBe(false);
    expect(MatchListItem.safeParse({ ...item, endedAt: undefined }).success).toBe(false);
    expect(MatchListItem.safeParse({ ...item, tournament: undefined }).success).toBe(false);
  });

  it('keeps the tournament of a list item', () => {
    const { id, type, practiceMode, startingScore, legsToWin, createdAt, status, abandonment } = snapshot;
    const { currentPlayerId, legIndex, players, freeRun, checkouts, sniper, finisher, winnerId, placements, endedAt } = snapshot;
    const tournament = { id: 't1', name: 'Puchar', fixtureId: 'c-f', label: 'Finał' };
    const item = {
      id,
      type,
      practiceMode,
      startingScore,
      legsToWin,
      createdAt,
      status,
      abandonment,
      currentPlayerId,
      legIndex,
      players,
      freeRun,
      checkouts,
      sniper,
      finisher,
      winnerId,
      placements,
      endedAt,
      tournament,
      updatedAt: '2026-10-15T18:31:00.000Z',
    };
    expect(MatchListItem.parse(item).tournament).toStrictEqual(tournament);
  });

  it('accepts only the unfinished status filter', () => {
    expect(MatchListQuery.parse({})).toEqual({});
    expect(MatchListQuery.parse({ status: 'unfinished' })).toEqual({ status: 'unfinished' });
    expect(MatchListQuery.safeParse({ status: 'finished' }).success).toBe(false);
  });

  it('filters by player and type together with the status', () => {
    expect(MatchListQuery.parse({ status: 'unfinished', playerId: 'p1', type: 'casual' })).toEqual({
      status: 'unfinished',
      playerId: 'p1',
      type: 'casual',
    });
    expect(MatchListQuery.safeParse({ type: 'bogus' }).success).toBe(false);
    expect(MatchListQuery.safeParse({ playerId: '' }).success).toBe(false);
  });

  it('filters by tournament alone and together with the other filters', () => {
    expect(MatchListQuery.parse({ tournamentId: 't_abc' })).toEqual({ tournamentId: 't_abc' });
    expect(MatchListQuery.parse({ status: 'unfinished', playerId: 'p1', type: 'match', tournamentId: 't_abc' })).toEqual({
      status: 'unfinished',
      playerId: 'p1',
      type: 'match',
      tournamentId: 't_abc',
    });
    expect(MatchListQuery.safeParse({ tournamentId: '' }).success).toBe(false);
  });
});

describe('ThrowResult and UndoResult', () => {
  it('accept a throw with its events and an undo', () => {
    const events = [
      {
        type: 'turn_completed',
        playerId: 'p1',
        legIndex: 0,
        turnIndex: 0,
        darts: [{ segment: 20, multiplier: 3 }],
        total: 60,
        remaining: 241,
      },
    ];
    expect(ThrowResult.parse({ throw: throwRecord, events, state: snapshot })).toEqual({ throw: throwRecord, events, state: snapshot });
    expect(UndoResult.parse({ undoneThrowId: 't1', state: snapshot })).toEqual({ undoneThrowId: 't1', state: snapshot });
  });

  it('accept an undo of a checkout attempt without a throw id', () => {
    expect(UndoResult.parse({ undoneThrowId: null, state: snapshot })).toEqual({ undoneThrowId: null, state: snapshot });
    expect(UndoResult.safeParse({ undoneThrowId: '', state: snapshot }).success).toBe(false);
  });
});

describe('ReviewResult and ReviewQueue', () => {
  const verified = {
    ...pendingThrow,
    value: { segment: 5, multiplier: 1 },
    status: 'confirmed',
    scoring: 'counted',
    review: { ...pendingThrow.review, resolved: { segment: 5, multiplier: 1, by: 'player', at: '2026-10-15T18:31:00.000Z' } },
  };

  it('accept a verified throw with its events and the queue', () => {
    const result = { throw: verified, events: [], state: snapshot };
    expect(ReviewResult.parse(result)).toEqual(result);
    const queue = { matchId: 'm1', eventSeq: 4, throws: [pendingThrow] };
    expect(ReviewQueue.parse(queue)).toEqual(queue);
    expect(ReviewQueue.parse({ ...queue, throws: [] })).toEqual({ ...queue, throws: [] });
  });

  it('reject a result without a state and a queue with a negative seq', () => {
    expect(ReviewResult.safeParse({ throw: verified, events: [] }).success).toBe(false);
    expect(ReviewQueue.safeParse({ matchId: 'm1', eventSeq: -1, throws: [] }).success).toBe(false);
    expect(ReviewQueue.safeParse({ matchId: '', eventSeq: 0, throws: [] }).success).toBe(false);
  });
});

describe('ExpectedSeq and CommandRequest', () => {
  it.each([0, 5])('accepts %j', (value) => {
    expect(ExpectedSeq.parse(value)).toBe(value);
  });

  it.each([-1, 1.5, '3'])('rejects %j', (value) => {
    expect(ExpectedSeq.safeParse(value).success).toBe(false);
  });

  it('accepts an empty command and strips unknown keys', () => {
    expect(CommandRequest.parse({})).toEqual({});
    expect(CommandRequest.parse({ expectedSeq: 7, extra: true })).toEqual({ expectedSeq: 7 });
    expect(CommandRequest.safeParse({ expectedSeq: -1 }).success).toBe(false);
  });
});

describe('RestMissRequest and RestMissResult', () => {
  const eventId = '7d3f8a52-1c4e-4b9a-9f0e-2a6b5c8d1e3f';

  it('accepts an eventId with and without expectedSeq', () => {
    expect(RestMissRequest.parse({ eventId })).toEqual({ eventId });
    expect(RestMissRequest.parse({ eventId, expectedSeq: 3 })).toEqual({ eventId, expectedSeq: 3 });
  });

  it.each([
    ['a missing eventId', {}],
    ['a non-UUID eventId', { eventId: 'abc' }],
  ])('rejects %s', (_name, value) => {
    expect(RestMissRequest.safeParse(value).success).toBe(false);
  });

  it('accepts up to three throws and an empty repeat', () => {
    const miss = { ...throwRecord, source: REST_MISS_SOURCE, segment: 0, multiplier: 0 };
    expect(RestMissResult.parse({ throws: [miss, miss, miss], events: [], state: snapshot }).throws).toHaveLength(3);
    expect(RestMissResult.parse({ throws: [], events: [], state: snapshot }).throws).toEqual([]);
    expect(RestMissResult.safeParse({ throws: [miss, miss, miss, miss], events: [], state: snapshot }).success).toBe(false);
  });
});

describe('ApiError', () => {
  it('accepts an error code with a message', () => {
    expect(ApiError.parse({ error: 'not_found', message: 'Match m1 not found' })).toEqual({
      error: 'not_found',
      message: 'Match m1 not found',
    });
  });

  it('rejects an empty error code', () => {
    expect(ApiError.safeParse({ error: '', message: 'x' }).success).toBe(false);
  });
});

describe('StaleStateError', () => {
  const body = { error: STALE_STATE, message: 'Match m1 changed since seq 2', state: snapshot };

  it('parses with the current state and also as ApiError', () => {
    expect(StaleStateError.parse(body)).toEqual(body);
    expect(ApiError.parse(body)).toEqual({ error: STALE_STATE, message: body.message });
  });

  it('rejects another error code and a missing state', () => {
    expect(StaleStateError.safeParse({ ...body, error: 'match_finished' }).success).toBe(false);
    expect(StaleStateError.safeParse({ error: STALE_STATE, message: 'x' }).success).toBe(false);
  });
});

describe('HealthResponse', () => {
  it('accepts the ok status', () => {
    expect(HealthResponse.parse({ status: 'ok' })).toEqual({ status: 'ok' });
  });

  it.each([{ status: 'down' }, {}])('rejects %j', (value) => {
    expect(HealthResponse.safeParse(value).success).toBe(false);
  });
});
