import type { ReviewCandidate } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { reviewedThrow } from '../test/snapshots';
import { isNoRead, reviewCandidates } from './review-candidates';

function withCandidates(candidates: ReviewCandidate[]) {
  return reviewedThrow('t1', {
    status: 'pending',
    scoring: 'waiting',
    review: { reason: 'near_wire', flaggedBy: 'system', candidates, resolved: null },
  });
}

describe('isNoRead', () => {
  const noRead = reviewedThrow('t1', {
    source: 'phone-0123456789abcdef',
    confidence: 0,
    status: 'pending',
    scoring: 'waiting',
    review: { reason: 'low_confidence', flaggedBy: 'system', candidates: [], resolved: null },
  });

  it('is true for a system flag with confidence 0 and no candidates', () => {
    expect(isNoRead(noRead)).toBe(true);
  });

  it.each([
    ['a read with candidates', { review: { ...noRead.review!, candidates: [{ segment: 5, multiplier: 1 as const, probability: 0.4 }] } }],
    ['a confidence above 0', { confidence: 0.3 }],
    ['a player flag', { review: { ...noRead.review!, flaggedBy: 'player' as const, reason: 'manual' as const } }],
    ['a throw never flagged', { review: null }],
  ])('is false for %s', (_name, overrides) => {
    expect(isNoRead({ ...noRead, ...overrides })).toBe(false);
  });
});

describe('reviewCandidates', () => {
  it('sorts by probability, highest first, and keeps at most 3', () => {
    const entry = withCandidates([
      { segment: 1, multiplier: 1, probability: 0.12 },
      { segment: 5, multiplier: 1, probability: 0.48 },
      { segment: 18, multiplier: 1, probability: 0.05 },
      { segment: 20, multiplier: 1, probability: 0.31 },
    ]);
    expect(reviewCandidates(entry).map((candidate) => candidate.segment)).toEqual([5, 20, 1]);
  });

  it('keeps the detector order for equal probabilities', () => {
    const entry = withCandidates([
      { segment: 12, multiplier: 1, probability: 0.4 },
      { segment: 5, multiplier: 1, probability: 0.4 },
      { segment: 20, multiplier: 1, probability: 0.2 },
    ]);
    expect(reviewCandidates(entry).map((candidate) => candidate.segment)).toEqual([12, 5, 20]);
  });

  it('keeps a candidate equal to the current value', () => {
    const entry = withCandidates([{ segment: 20, multiplier: 1, probability: 0.6 }]);
    expect(reviewCandidates(entry)).toEqual([{ segment: 20, multiplier: 1, probability: 0.6 }]);
  });

  it('is empty without a review or without candidates', () => {
    expect(reviewCandidates(reviewedThrow('t1'))).toEqual([]);
    expect(reviewCandidates(withCandidates([]))).toEqual([]);
  });

  it('leaves the review untouched', () => {
    const candidates = [
      { segment: 1, multiplier: 1, probability: 0.1 },
      { segment: 5, multiplier: 1, probability: 0.5 },
    ] as const;
    const entry = withCandidates([...candidates]);
    reviewCandidates(entry);
    expect(entry.review?.candidates).toEqual(candidates);
  });
});
