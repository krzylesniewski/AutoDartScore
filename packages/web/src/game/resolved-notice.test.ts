import type { Hit } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { reviewedThrow, snapshot } from '../test/snapshots';
import { resolvedNotice, resolvedNoticeText, reviewDartNumber } from './resolved-notice';

const state = snapshot({ lastTurnThrows: [reviewedThrow('t1'), reviewedThrow('t2', { status: 'pending', scoring: 'waiting' })] });

describe('reviewDartNumber', () => {
  it('gives the 1-based position in the latest turn', () => {
    expect(reviewDartNumber(state, 't1')).toBe(1);
    expect(reviewDartNumber(state, 't2')).toBe(2);
  });

  it('gives null for a throw outside the latest turn and without a state', () => {
    expect(reviewDartNumber(state, 't9')).toBeNull();
    expect(reviewDartNumber(null, 't1')).toBeNull();
  });
});

describe('resolvedNotice', () => {
  it.each<[Hit, string]>([
    [{ segment: 20, multiplier: 3 }, 'T20'],
    [{ segment: 25, multiplier: 1 }, '25'],
    [{ segment: 25, multiplier: 2 }, 'Bull'],
    [{ segment: 0, multiplier: 0 }, 'Miss'],
  ])('labels %o as %s', (value, label) => {
    expect(resolvedNotice(state, reviewedThrow('t2', { value }))).toEqual({ throwId: 't2', dartNumber: 2, label });
  });

  it('reads with and without the dart number', () => {
    expect(resolvedNoticeText({ throwId: 't2', dartNumber: 2, label: 'T20' })).toBe('Lotka 2: wybrano T20 na innym urządzeniu.');
    expect(resolvedNoticeText({ throwId: 't2', dartNumber: null, label: 'Bull' })).toBe('Wybrano Bull na innym urządzeniu.');
  });

  it('keeps the label when the dart is missing from the state', () => {
    expect(resolvedNotice(state, reviewedThrow('t9', { value: { segment: 5, multiplier: 2 } }))).toEqual({
      throwId: 't9',
      dartNumber: null,
      label: 'D5',
    });
  });
});
