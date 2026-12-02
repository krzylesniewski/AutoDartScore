import type { ReviewCandidate, ReviewedThrow } from '@autoscore/schema';

const MAX_CANDIDATES = 3;

// Array.prototype.sort jest stabilny, więc remisy zostają w kolejności z detektora.
export function reviewCandidates(entry: ReviewedThrow): ReviewCandidate[] {
  const candidates = entry.review?.candidates ?? [];
  return [...candidates].sort((a, b) => b.probability - a.probability).slice(0, MAX_CANDIDATES);
}
