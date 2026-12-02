import { HitEvent } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { liveHitEvent, type LiveHitMeta } from './live-hit-event';

const meta: LiveHitMeta = {
  eventId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
  cameraId: '0123456789abcdef',
  matchId: 'm1',
  series: 3,
  dart: 2,
  takenAt: '2026-12-02T18:00:00.000Z',
  photoId: '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69',
};

const candidates = [
  { segment: 20, multiplier: 3, probability: 0.6 },
  { segment: 5, multiplier: 3, probability: 0.3 },
] as const;

describe('liveHitEvent', () => {
  it('sends a read with the phone source, the photo, the sequence and the review with candidates and the tip', () => {
    const hit = liveHitEvent(
      { kind: 'dart', hit: { segment: 20, multiplier: 3 }, confidence: 0.93, candidates: [...candidates], tip: { x: 212.5, y: 140 } },
      meta,
    );
    expect(hit).toEqual({
      eventId: meta.eventId,
      matchId: 'm1',
      source: 'phone-0123456789abcdef',
      sequence: 8,
      segment: 20,
      multiplier: 3,
      confidence: 0.93,
      detectedAt: meta.takenAt,
      photoId: meta.photoId,
      review: { reason: 'low_confidence', candidates: [...candidates], tip: { x: 212.5, y: 140 } },
    });
    expect(HitEvent.safeParse(hit).success).toBe(true);
  });

  it('keeps the reason of the detector', () => {
    const hit = liveHitEvent(
      { kind: 'dart', hit: { segment: 1, multiplier: 1 }, confidence: 0.5, candidates: [], reason: 'near_wire' },
      { ...meta, photoId: null },
    );
    expect(hit?.review).toEqual({ reason: 'near_wire', candidates: [] });
    expect(hit).not.toHaveProperty('photoId');
  });

  it.each([
    [
      'a dart without a read field',
      { kind: 'dart', hit: null, confidence: 0.2, candidates: [], reason: 'occlusion' } as const,
      'occlusion',
    ],
    ['a detector error or timeout', null, 'low_confidence'],
  ])('sends %s as a miss with confidence 0 and no candidates', (_name, detection, reason) => {
    const hit = liveHitEvent(detection, meta);
    expect(hit).toMatchObject({ segment: 0, multiplier: 0, confidence: 0, review: { reason, candidates: [] }, photoId: meta.photoId });
    expect(HitEvent.safeParse(hit).success).toBe(true);
  });

  it.each([{ kind: 'none' } as const, { kind: 'removal' } as const])('sends nothing for $kind', (detection) => {
    expect(liveHitEvent(detection, meta)).toBeNull();
  });

  it('numbers the first dart of the first series 1', () => {
    expect(liveHitEvent(null, { ...meta, series: 1, dart: 1 })?.sequence).toBe(1);
  });
});
