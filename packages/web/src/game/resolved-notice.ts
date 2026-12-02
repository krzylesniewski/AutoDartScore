import type { MatchSnapshot, ReviewedThrow } from '@autoscore/schema';
import { pl } from '../i18n/pl';
import { hitLabel } from './hit-label';

export interface ResolvedNotice {
  readonly throwId: string;
  readonly dartNumber: number | null;
  readonly label: string;
}

export const RESOLVED_NOTICE_MS = 5000;

export function reviewDartNumber(state: MatchSnapshot | null, throwId: string): number | null {
  const index = state?.lastTurnThrows.findIndex((entry) => entry.id === throwId) ?? -1;
  return index === -1 ? null : index + 1;
}

export function resolvedNotice(state: MatchSnapshot | null, entry: ReviewedThrow): ResolvedNotice {
  return { throwId: entry.id, dartNumber: reviewDartNumber(state, entry.id), label: hitLabel(entry.value) };
}

export function resolvedNoticeText({ dartNumber, label }: ResolvedNotice): string {
  return dartNumber === null ? pl.reviewResolvedElsewhereNoDart(label) : pl.reviewResolvedElsewhere(dartNumber, label);
}
