import { describe, expect, it } from 'vitest';
import { ReviewActor, ReviewedThrow, ReviewResolution, ThrowReview, ThrowScoring, ThrowStatus, VerifyThrowRequest } from './index.js';

const review = {
  reason: 'near_wire',
  flaggedBy: 'system',
  candidates: [
    { segment: 5, multiplier: 1, probability: 0.48 },
    { segment: 20, multiplier: 1, probability: 0.45 },
  ],
  frames: { before: 'session-01/0042-before.jpg', after: 'session-01/0042-after.jpg' },
  tip: { x: 412, y: 238 },
  resolved: { segment: 12, multiplier: 1, by: 'player', at: '2026-10-15T18:31:00.000Z' },
};

const reviewed = {
  id: 't1',
  sequence: 0,
  source: 'camera-1',
  confidence: 0.6,
  reading: { segment: 5, multiplier: 1 },
  value: { segment: 12, multiplier: 1 },
  status: 'confirmed',
  scoring: 'counted',
  review,
};

describe('ReviewActor, ThrowStatus and ThrowScoring', () => {
  it('accept the listed values only', () => {
    expect(ReviewActor.options).toEqual(['system', 'player']);
    expect(ThrowStatus.options).toEqual(['confirmed', 'pending']);
    expect(ThrowScoring.options).toEqual(['counted', 'waiting', 'void']);
    expect(ReviewActor.safeParse('camera').success).toBe(false);
    expect(ThrowStatus.safeParse('verified').success).toBe(false);
    expect(ThrowScoring.safeParse('ignored').success).toBe(false);
  });
});

describe('ReviewResolution', () => {
  it('round-trips a Bull resolution', () => {
    const resolution = { segment: 25, multiplier: 2, by: 'player', at: '2026-10-15T18:31:00.000Z' };
    expect(ReviewResolution.parse(resolution)).toEqual(resolution);
  });

  it.each([
    ['a treble Bull', { segment: 25, multiplier: 3 }],
    ['a single miss', { segment: 0, multiplier: 1 }],
    ['an unknown actor', { by: 'camera' }],
    ['a time that is not ISO', { at: 'teraz' }],
  ])('rejects %s', (_name, change) => {
    expect(ReviewResolution.safeParse({ ...review.resolved, ...change }).success).toBe(false);
  });
});

describe('ThrowReview', () => {
  it('round-trips the documented shape', () => {
    expect(ThrowReview.parse(review)).toEqual(review);
  });

  it('accepts a manual flag by the player without frames, tip or resolution', () => {
    const manual = { reason: 'manual', flaggedBy: 'player', candidates: [], resolved: null };
    expect(ThrowReview.parse(manual)).toEqual(manual);
  });

  it.each([
    ['an unknown reason', { ...review, reason: 'guess' }],
    ['an unknown actor', { ...review, flaggedBy: 'camera' }],
    ['a treble Bull candidate', { ...review, candidates: [{ segment: 25, multiplier: 3, probability: 0.5 }] }],
    ['a probability above 1', { ...review, candidates: [{ segment: 20, multiplier: 1, probability: 1.01 }] }],
    ['11 candidates', { ...review, candidates: Array.from({ length: 11 }, () => ({ segment: 1, multiplier: 1, probability: 0.1 })) }],
    ['an absolute frame path', { ...review, frames: { before: '/a.jpg', after: 'b.jpg' } }],
    ['a frame path with ..', { ...review, frames: { before: '../a.jpg', after: 'b.jpg' } }],
    ['a negative tip', { ...review, tip: { x: 1, y: -5 } }],
    ['an infinite tip', { ...review, tip: { x: -Infinity, y: 5 } }],
    ['a treble Bull resolution', { ...review, resolved: { ...review.resolved, segment: 25, multiplier: 3 } }],
    ['a resolution without a time', { ...review, resolved: { segment: 12, multiplier: 1, by: 'player' } }],
    ['missing candidates', { ...review, candidates: undefined }],
    ['a missing resolution', { ...review, resolved: undefined }],
  ])('rejects %s', (_name, invalid) => {
    expect(ThrowReview.safeParse(invalid).success).toBe(false);
  });
});

describe('ReviewedThrow', () => {
  it('round-trips a corrected throw', () => {
    expect(ReviewedThrow.parse(reviewed)).toEqual(reviewed);
  });

  it('round-trips a throw that was never flagged', () => {
    const plain = { ...reviewed, confidence: 1, value: reviewed.reading, review: null };
    expect(ReviewedThrow.parse(plain)).toEqual(plain);
  });

  it('round-trips a pending throw and a void throw', () => {
    const pending = { ...reviewed, value: reviewed.reading, status: 'pending', scoring: 'waiting', review: { ...review, resolved: null } };
    const voided = { ...reviewed, value: reviewed.reading, scoring: 'void', review: null };
    expect(ReviewedThrow.parse(pending)).toEqual(pending);
    expect(ReviewedThrow.parse(voided)).toEqual(voided);
  });

  it.each([
    ['status', 'verified'],
    ['scoring', 'ignored'],
    ['reading', { segment: 25, multiplier: 3 }],
    ['value', { segment: 0, multiplier: 1 }],
    ['confidence', 1.2],
    ['sequence', -1],
    ['id', ''],
    ['review', undefined],
    ['photoId', 'zdjecie'],
    ['photoId', null],
  ])('rejects an invalid %s', (field, value) => {
    expect(ReviewedThrow.safeParse({ ...reviewed, [field]: value }).success).toBe(false);
  });

  it('round-trips a throw with a photo id', () => {
    const withPhoto = { ...reviewed, photoId: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d' };
    expect(ReviewedThrow.parse(withPhoto)).toEqual(withPhoto);
  });
});

describe('VerifyThrowRequest', () => {
  it('accepts a hit with or without expectedSeq', () => {
    expect(VerifyThrowRequest.parse({ segment: 25, multiplier: 2 })).toEqual({ segment: 25, multiplier: 2 });
    expect(VerifyThrowRequest.parse({ segment: 0, multiplier: 0, expectedSeq: 7 })).toEqual({ segment: 0, multiplier: 0, expectedSeq: 7 });
  });

  it.each([
    ['a treble Bull', { segment: 25, multiplier: 3 }],
    ['a double miss', { segment: 0, multiplier: 2 }],
    ['a missing multiplier', { segment: 20 }],
    ['a negative expectedSeq', { segment: 20, multiplier: 1, expectedSeq: -1 }],
    ['a fractional expectedSeq', { segment: 20, multiplier: 1, expectedSeq: 1.5 }],
  ])('rejects %s', (_name, invalid) => {
    expect(VerifyThrowRequest.safeParse(invalid).success).toBe(false);
  });
});
