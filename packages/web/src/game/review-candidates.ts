import type { ReviewCandidate, ReviewedThrow } from '@autoscore/schema';

const MAX_CANDIDATES = 3;

// Telefon zauważył lotkę, ale nie odczytał pola: wysłał pudło z pewnością 0 i bez kandydatów.
export function isNoRead(entry: ReviewedThrow): boolean {
  return entry.review?.flaggedBy === 'system' && entry.confidence === 0 && entry.review.candidates.length === 0;
}

// Array.prototype.sort jest stabilny, więc remisy zostają w kolejności z detektora.
export function reviewCandidates(entry: ReviewedThrow): ReviewCandidate[] {
  const candidates = entry.review?.candidates ?? [];
  return [...candidates].sort((a, b) => b.probability - a.probability).slice(0, MAX_CANDIDATES);
}
