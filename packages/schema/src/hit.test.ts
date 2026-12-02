import { describe, expect, it } from 'vitest';
import { Hit, HitEvent, HitReview, PHONE_HIT_SOURCE_PREFIX, phoneHitSource } from './index.js';

describe('Hit', () => {
  it.each([
    [1, 1],
    [20, 3],
    [16, 2],
    [25, 1], // Outer Bull
    [25, 2], // Bull
    [0, 0], // miss
  ])('accepts segment %i with multiplier %i', (segment, multiplier) => {
    expect(Hit.safeParse({ segment, multiplier }).success).toBe(true);
  });

  it.each([
    [25, 3], // no treble Bull
    [25, 0],
    [0, 1], // miss must have multiplier 0
    [20, 0],
    [21, 1],
    [-1, 1],
    [19.5, 1],
    [20, 4],
  ])('rejects segment %d with multiplier %d', (segment, multiplier) => {
    expect(Hit.safeParse({ segment, multiplier }).success).toBe(false);
  });
});

describe('HitEvent', () => {
  const valid = {
    eventId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
    matchId: 'm_123',
    source: 'camera-1',
    sequence: 42,
    segment: 20,
    multiplier: 3,
    confidence: 0.87,
    detectedAt: '2026-10-15T18:30:12.345Z',
  };

  it('accepts the documented example', () => {
    expect(HitEvent.parse(valid)).toEqual(valid);
  });

  it.each([
    ['eventId', 'not-a-uuid'],
    ['matchId', ''],
    ['source', ''],
    ['sequence', -1],
    ['confidence', 1.5],
    ['detectedAt', '15.10.2026'],
  ])('rejects invalid %s', (field, value) => {
    expect(HitEvent.safeParse({ ...valid, [field]: value }).success).toBe(false);
  });

  it('rejects an impossible segment and multiplier combination', () => {
    expect(HitEvent.safeParse({ ...valid, segment: 25, multiplier: 3 }).success).toBe(false);
  });

  const review = {
    reason: 'near_wire',
    candidates: [
      { segment: 5, multiplier: 1, probability: 0.48 },
      { segment: 20, multiplier: 1, probability: 0.45 },
    ],
    frames: { before: 'session-01/0042-before.jpg', after: 'session-01/0042-after.jpg' },
    tip: { x: 412, y: 238.5 },
  };

  it('accepts a hit with a review', () => {
    expect(HitEvent.parse({ ...valid, review })).toEqual({ ...valid, review });
  });

  it('leaves the review key out when the hit has none', () => {
    expect(HitEvent.parse(valid)).not.toHaveProperty('review');
  });

  it('defaults the review candidates to an empty list', () => {
    expect(HitEvent.parse({ ...valid, review: { reason: 'occlusion' } }).review).toEqual({ reason: 'occlusion', candidates: [] });
  });

  it.each(['low_confidence', 'near_wire', 'detector_disagreement', 'occlusion'])('accepts the detector reason %s', (reason) => {
    expect(HitReview.parse({ reason }).reason).toBe(reason);
  });

  it.each([
    ['the manual reason', { ...review, reason: 'manual' }],
    ['an unknown reason', { ...review, reason: 'guess' }],
    ['a treble Bull candidate', { ...review, candidates: [{ segment: 25, multiplier: 3, probability: 0.5 }] }],
    ['a probability above 1', { ...review, candidates: [{ segment: 20, multiplier: 1, probability: 1.2 }] }],
    ['a negative probability', { ...review, candidates: [{ segment: 20, multiplier: 1, probability: -0.1 }] }],
    ['11 candidates', { ...review, candidates: Array.from({ length: 11 }, () => ({ segment: 1, multiplier: 1, probability: 0.1 })) }],
    ['an absolute frame path', { ...review, frames: { before: '/var/frames/a.jpg', after: 'b.jpg' } }],
    ['a frame path with ..', { ...review, frames: { before: 'a.jpg', after: 'session-01/../../b.jpg' } }],
    ['a Windows frame path with ..', { ...review, frames: { before: 'a.jpg', after: 'session-01\\..\\b.jpg' } }],
    ['an empty frame path', { ...review, frames: { before: '', after: 'b.jpg' } }],
    ['a missing after frame', { ...review, frames: { before: 'a.jpg' } }],
    ['a negative tip coordinate', { ...review, tip: { x: -1, y: 10 } }],
    ['an infinite tip coordinate', { ...review, tip: { x: Infinity, y: 10 } }],
    ['a NaN tip coordinate', { ...review, tip: { x: 1, y: Number.NaN } }],
  ])('rejects a review with %s', (_name, invalid) => {
    expect(HitEvent.safeParse({ ...valid, review: invalid }).success).toBe(false);
  });

  it('accepts 10 candidates', () => {
    const candidates = Array.from({ length: 10 }, () => ({ segment: 1, multiplier: 1, probability: 0.1 }));
    expect(HitReview.parse({ reason: 'low_confidence', candidates }).candidates).toHaveLength(10);
  });

  it('accepts a frame path with dots inside a name', () => {
    expect(HitReview.safeParse({ reason: 'low_confidence', frames: { before: 'a..b.jpg', after: './c.jpg' } }).success).toBe(true);
  });

  it('accepts a photo id and leaves the key out without one', () => {
    const photoId = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
    expect(HitEvent.parse({ ...valid, photoId })).toEqual({ ...valid, photoId });
    expect(HitEvent.parse(valid)).not.toHaveProperty('photoId');
  });

  it.each([
    ['a non-UUID', 'zdjecie-1'],
    ['an empty string', ''],
    ['null', null],
  ])('rejects a photo id that is %s', (_name, photoId) => {
    expect(HitEvent.safeParse({ ...valid, photoId }).success).toBe(false);
  });
});

describe('phoneHitSource', () => {
  it('prefixes the camera id', () => {
    expect(PHONE_HIT_SOURCE_PREFIX).toBe('phone-');
    expect(phoneHitSource('0123456789abcdef')).toBe('phone-0123456789abcdef');
  });
});
