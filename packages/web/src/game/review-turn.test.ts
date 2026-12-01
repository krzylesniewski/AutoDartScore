import type { ReviewedThrow, ThrowReview } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { checkoutPractice, player, reviewedThrow, snapshot } from '../test/snapshots';
import { reviewTurn } from './review-turn';

const review: ThrowReview = { reason: 'manual', flaggedBy: 'player', candidates: [], resolved: null };

function pending(id: string, overrides: Partial<ReviewedThrow> = {}): ReviewedThrow {
  return reviewedThrow(id, { status: 'pending', scoring: 'waiting', review, ...overrides });
}

function waiting(id: string, overrides: Partial<ReviewedThrow> = {}): ReviewedThrow {
  return reviewedThrow(id, { scoring: 'waiting', ...overrides });
}

// Anna rzuca i ma 100 pozostałych, licząc tylko policzone rzutki tury.
function awaiting(lastTurnThrows: ReviewedThrow[], remaining: number | null = 100) {
  return snapshot({
    currentPlayerId: 'p1',
    players: [player('p1', 'Anna', { remaining }), player('p2', 'Bartek')],
    lastTurnThrows,
    awaitingReview: true,
  });
}

describe('reviewTurn', () => {
  it('lists the pending darts in turn order', () => {
    const state = awaiting([pending('t1'), waiting('t2'), pending('t3')]);
    expect(reviewTurn(state).pending.map((entry) => entry.id)).toEqual(['t1', 't3']);
  });

  it('lists the confirmed darts that still count or wait as flaggable', () => {
    const state = awaiting([reviewedThrow('t1'), pending('t2'), waiting('t3')]);
    expect(reviewTurn(state).flaggable.map((entry) => entry.id)).toEqual(['t1', 't3']);
  });

  it('never offers a void dart', () => {
    const state = snapshot({
      lastTurnThrows: [reviewedThrow('t1', { value: { segment: 20, multiplier: 3 } }), reviewedThrow('t2', { scoring: 'void' })],
    });
    expect(reviewTurn(state).flaggable.map((entry) => entry.id)).toEqual(['t1']);
  });

  it.each([
    ['a finished game', snapshot({ finished: true, lastTurnThrows: [reviewedThrow('t1')] })],
    ['an abandoned game', snapshot({ status: 'abandoned', lastTurnThrows: [reviewedThrow('t1')] })],
    ['an ended practice', snapshot({ type: 'practice', practiceMode: 'free_run', status: 'ended', lastTurnThrows: [reviewedThrow('t1')] })],
    ['checkout practice', checkoutPractice(undefined, { lastTurnThrows: [reviewedThrow('t1')] })],
  ])('offers nothing to flag in %s', (_, state) => {
    expect(reviewTurn(state).flaggable).toEqual([]);
  });

  it('is closed with 3 darts in the turn', () => {
    const state = awaiting([pending('t1'), waiting('t2'), waiting('t3')], 501);
    expect(reviewTurn(state).closed).toBe(true);
  });

  it('is closed when the waiting darts read as a bust', () => {
    const state = awaiting([reviewedThrow('t1'), pending('t2', { value: { segment: 20, multiplier: 3 } })], 41);
    expect(reviewTurn(state).closed).toBe(true);
  });

  it('is closed when the waiting darts read as a checkout', () => {
    const state = awaiting(
      [pending('t1', { value: { segment: 20, multiplier: 1 } }), waiting('t2', { value: { segment: 20, multiplier: 2 } })],
      60,
    );
    expect(reviewTurn(state).closed).toBe(true);
  });

  it('is closed when a single dart reads as 1 left', () => {
    const state = awaiting([pending('t1', { value: { segment: 19, multiplier: 1 } })], 20);
    expect(reviewTurn(state).closed).toBe(true);
  });

  it('stays open with darts left and no end in the reading', () => {
    const state = awaiting([reviewedThrow('t1'), pending('t2')], 100);
    expect(reviewTurn(state).closed).toBe(false);
  });

  it('counts only the waiting darts on top of the remaining score', () => {
    // 60 pozostałych już obejmuje policzone T20, więc czekające S20 zostawia 40.
    const state = awaiting([reviewedThrow('t1', { value: { segment: 20, multiplier: 3 } }), pending('t2')], 60);
    expect(reviewTurn(state).closed).toBe(false);
  });

  it('never closes early in Free run', () => {
    const state = awaiting([pending('t1', { value: { segment: 20, multiplier: 3 } }), waiting('t2')], null);
    expect(reviewTurn(state).closed).toBe(false);
  });

  it('closes a full Free run turn', () => {
    const state = awaiting([pending('t1'), waiting('t2'), waiting('t3')], null);
    expect(reviewTurn(state).closed).toBe(true);
  });

  it('is never closed without a dart waiting for review', () => {
    const state = snapshot({ lastTurnThrows: [reviewedThrow('t1'), reviewedThrow('t2'), reviewedThrow('t3')] });
    expect(reviewTurn(state)).toMatchObject({ pending: [], closed: false });
  });
});
