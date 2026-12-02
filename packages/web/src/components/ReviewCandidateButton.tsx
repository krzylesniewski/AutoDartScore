import { hitPoints } from '@autoscore/engine';
import type { Hit, ReviewCandidate } from '@autoscore/schema';
import { hitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';

export interface ReviewCandidateButtonProps {
  candidate: ReviewCandidate;
  disabled: boolean;
  onPick(hit: Hit): void;
}

// Pole i procent są zawsze tekstem, więc pasek tylko powtarza procent i jest ukryty przed czytnikiem ekranu.
// Stała szerokość kolumny procentu daje paskom kandydatów tę samą długość, więc da się je porównać wzrokiem.
export function ReviewCandidateButton({ candidate, disabled, onPick }: ReviewCandidateButtonProps) {
  const hit: Hit = { segment: candidate.segment, multiplier: candidate.multiplier };
  const percent = Math.round(candidate.probability * 100);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onPick(hit)}
      className="sc-btn grid h-auto min-h-14 w-full grid-cols-[3.5rem_minmax(0,1fr)_6.5rem] gap-3 rounded-(--radius-card) px-4 py-2 text-left"
    >
      <span className="font-display text-[28px] leading-none font-extrabold">{hitLabel(hit)}</span>
      <span aria-hidden="true" className="sc-progress sc-progress--current">
        <span style={{ width: `${percent}%` }} />
      </span>
      <span className="flex items-baseline justify-end gap-2 whitespace-nowrap tabular-nums">
        <span className="font-display text-[22px] font-bold">{pl.candidatePercent(percent)}</span>
        <span className="text-[15px] font-normal text-(--color-text-muted)">{pl.candidatePoints(hitPoints(hit))}</span>
      </span>
    </button>
  );
}
