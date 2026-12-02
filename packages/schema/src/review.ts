import { z } from 'zod';
import { Hit, HitSource, Multiplier, ReviewCandidate, ReviewFrames, ReviewReason, ReviewTip, Segment } from './hit.js';

export const ReviewActor = z.enum(['system', 'player']);
export type ReviewActor = z.infer<typeof ReviewActor>;

// pending: rzutka czeka na weryfikację. Każda inna jest confirmed.
export const ThrowStatus = z.enum(['confirmed', 'pending']);
export type ThrowStatus = z.infer<typeof ThrowStatus>;

// counted: liczy się w grze. waiting: czeka na weryfikację swoją albo wcześniejszej rzutki tury.
// void: nie liczy się, bo tura skończyła się przed nią.
export const ThrowScoring = z.enum(['counted', 'waiting', 'void']);
export type ThrowScoring = z.infer<typeof ThrowScoring>;

const validHit = { message: 'Invalid segment and multiplier combination', path: ['multiplier'] };

export const ReviewResolution = z
  .object({
    segment: Segment,
    multiplier: Multiplier,
    by: ReviewActor,
    at: z.iso.datetime(),
  })
  .refine((resolution) => Hit.safeParse(resolution).success, validHit);
export type ReviewResolution = z.infer<typeof ReviewResolution>;

// Ostatnie oznaczenie rzutki do weryfikacji. resolved jest null, dopóki nikt jej po nim nie zweryfikował.
export const ThrowReview = z.object({
  reason: ReviewReason,
  flaggedBy: ReviewActor,
  candidates: z.array(ReviewCandidate).max(10),
  frames: ReviewFrames.optional(),
  tip: ReviewTip.optional(),
  resolved: ReviewResolution.nullable(),
});
export type ThrowReview = z.infer<typeof ThrowReview>;

// Rzutka z punktu widzenia weryfikacji. reading to odczyt źródła, value to ostatnia weryfikacja albo reading.
export const ReviewedThrow = z.object({
  id: z.string().min(1),
  sequence: z.int().min(0),
  source: HitSource,
  confidence: z.number().min(0).max(1),
  reading: Hit,
  value: Hit,
  status: ThrowStatus,
  scoring: ThrowScoring,
  review: ThrowReview.nullable(), // null, gdy rzutki nigdy nie oznaczono
  photoId: z.uuid().optional(), // tylko gdy trafienie je miało
});
export type ReviewedThrow = z.infer<typeof ReviewedThrow>;

// Hit ma refinement, więc Zod nie pozwala go rozszerzyć. Stąd osobny obiekt z tym samym warunkiem.
export const VerifyThrowRequest = z
  .object({
    segment: Segment,
    multiplier: Multiplier,
    expectedSeq: z.int().min(0).optional(),
  })
  .refine((request) => Hit.safeParse(request).success, validHit);
export type VerifyThrowRequest = z.infer<typeof VerifyThrowRequest>;
