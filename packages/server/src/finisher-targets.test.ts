import { isThreeDartCheckout, MAX_CHECKOUT_SCORE } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { formatFinisherTargets, parseFinisherTargetList, parseFinisherTargets } from './finisher-targets.js';

const ALL_TARGETS = Array.from({ length: MAX_CHECKOUT_SCORE + 1 }, (_, score) => score).filter(isThreeDartCheckout);
const INVALID_TOKENS = ['040', ' 40', '40 ', '40.0', '4e1', '+40', '-40', '0x28', '', '1', '171', '159', 'D20', 'NaN'];

describe('formatFinisherTargets', () => {
  it('joins the scores with commas', () => {
    expect(formatFinisherTargets([121, 40, 87])).toBe('121,40,87');
  });
});

describe('parseFinisherTargetList', () => {
  it('reads back all 162 targets', () => {
    expect(ALL_TARGETS).toHaveLength(162);
    expect(parseFinisherTargetList(formatFinisherTargets(ALL_TARGETS))).toEqual(ALL_TARGETS);
  });

  it.each(INVALID_TOKENS)('gives null for the token %j', (token) => {
    expect(parseFinisherTargetList(token)).toBeNull();
    expect(parseFinisherTargetList(`121,${token}`)).toBeNull();
    expect(parseFinisherTargetList(`${token},121`)).toBeNull();
  });
});

describe('parseFinisherTargets', () => {
  it('reads back all targets', () => {
    expect(parseFinisherTargets(formatFinisherTargets(ALL_TARGETS), 'm1')).toEqual(ALL_TARGETS);
  });

  it.each(INVALID_TOKENS)('rejects the token %j', (token) => {
    expect(() => parseFinisherTargets(`121,${token}`, 'm1')).toThrow(`Corrupt match m1: invalid finisher target ${JSON.stringify(token)}`);
  });

  it('leaves the count and duplicates to the engine', () => {
    expect(parseFinisherTargets('40,40', 'm1')).toEqual([40, 40]);
    expect(parseFinisherTargets('40', 'm1')).toEqual([40]);
  });
});
