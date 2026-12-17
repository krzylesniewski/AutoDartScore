import { MAX_CHECKOUT_SCORE, MAX_FINISHER_TARGETS, MIN_CHECKOUT_SCORE, isThreeDartCheckout, type FinisherTarget } from '@autoscore/schema';
import { drawTargets } from './target-list';

export type FinisherDrawRange = '2-50' | '51-100' | '101-170' | 'all';

export type FinisherTargetCheck =
  | { readonly status: 'ok'; readonly target: FinisherTarget }
  | { readonly status: 'empty' }
  | { readonly status: 'out_of_range' }
  | { readonly status: 'impossible'; readonly score: number }
  | { readonly status: 'duplicate'; readonly score: number };

function closableScores(from: number, to: number): readonly FinisherTarget[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index).filter(isThreeDartCheckout);
}

const DRAW_POOLS: Record<FinisherDrawRange, readonly FinisherTarget[]> = {
  '2-50': closableScores(MIN_CHECKOUT_SCORE, 50),
  '51-100': closableScores(51, 100),
  '101-170': closableScores(101, MAX_CHECKOUT_SCORE),
  all: closableScores(MIN_CHECKOUT_SCORE, MAX_CHECKOUT_SCORE),
};

export function checkFinisherTarget(text: string, targets: readonly FinisherTarget[]): FinisherTargetCheck {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { status: 'empty' };
  }
  const score = Number(trimmed);
  if (!/^\d+$/.test(trimmed) || score < MIN_CHECKOUT_SCORE || score > MAX_CHECKOUT_SCORE) {
    return { status: 'out_of_range' };
  }
  if (!isThreeDartCheckout(score)) {
    return { status: 'impossible', score };
  }
  return targets.includes(score) ? { status: 'duplicate', score } : { status: 'ok', target: score };
}

// Zakończenie już wybrane albo pełna lista zwraca tę samą tablicę.
export function addFinisherTarget(targets: readonly FinisherTarget[], target: FinisherTarget): readonly FinisherTarget[] {
  return targets.length >= MAX_FINISHER_TARGETS || targets.includes(target) ? targets : [...targets, target];
}

export function drawFinisherTargets(range: FinisherDrawRange, count: number, random?: () => number): FinisherTarget[] {
  return drawTargets(DRAW_POOLS[range], count, random);
}
