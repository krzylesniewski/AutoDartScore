import { MISS_SEGMENT, type Hit, type ReviewedThrow } from '@autoscore/schema';
import { useId } from 'react';
import type { ThrowPhoto } from '../camera/use-throw-photo';
import { hitLabel } from '../game/hit-label';
import { isNoRead, reviewCandidates } from '../game/review-candidates';
import { pl } from '../i18n/pl';
import { DartPhoto } from './DartPhoto';
import { Dialog } from './Dialog';
import { WarningIcon } from './icons';
import { ReviewCandidateButton } from './ReviewCandidateButton';

export interface UncertainDartDialogProps {
  entry: ReviewedThrow;
  dartNumber: number;
  disabled: boolean;
  onPick(hit: Hit): void;
  onOther(): void;
  onClose(): void;
  photo?: ThrowPhoto | null; // zdjęcie lotki z telefonu, gdy rzutka je ma i już dotarło
}

const MISS: Hit = { segment: MISS_SEGMENT, multiplier: 0 };

const choice = 'sc-btn h-auto min-h-14 rounded-(--radius-button) px-4 py-2 text-[22px] font-bold';

function sentence(entry: ReviewedThrow, label: string): string {
  if (isNoRead(entry)) {
    return pl.uncertainDartNoRead;
  }
  return entry.review?.flaggedBy === 'system' ? pl.uncertainDartCamera(label) : pl.uncertainDartPlayer(label);
}

export function UncertainDartDialog({ entry, dartNumber, disabled, onPick, onOther, onClose, photo = null }: UncertainDartDialogProps) {
  const titleId = useId();
  const textId = useId();
  const candidatesId = useId();
  const label = hitLabel(entry.value);
  const candidates = reviewCandidates(entry);
  const reviewed = entry.review;
  // Pole bez odczytu nie jest odczytem, więc nie ma czego potwierdzać.
  const confirmShown =
    !isNoRead(entry) &&
    !candidates.some((candidate) => candidate.segment === entry.value.segment && candidate.multiplier === entry.value.multiplier);

  return (
    <Dialog labelledBy={titleId} describedBy={textId} className="gap-5" onClose={onClose}>
      <div className="relative flex flex-col gap-2">
        <h2
          id={titleId}
          className="flex items-center gap-3.5 font-display text-[32px] leading-none font-black tracking-[0.01em] uppercase sm:text-[40px]"
        >
          <span
            aria-hidden="true"
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-(--color-surface-soft) text-2xl text-(--color-accent)"
          >
            <WarningIcon />
          </span>
          {pl.uncertainDartTitle(dartNumber)}
        </h2>
        {reviewed && <p className="text-[15px] leading-snug text-(--color-text-muted)">{pl.reviewReason[reviewed.reason]}</p>}
      </div>
      <p id={textId} className="relative text-[17px] leading-snug text-(--color-text-sub)">
        {sentence(entry, label)}
      </p>
      {photo && <DartPhoto photo={photo} tip={reviewed?.tip} dartNumber={dartNumber} />}
      {candidates.length > 0 && (
        <section aria-labelledby={candidatesId} className="relative flex flex-col gap-2">
          <h3 id={candidatesId} className="font-display text-[15px] font-semibold tracking-[0.04em] text-(--color-text-muted) uppercase">
            {pl.reviewCandidatesTitle}
          </h3>
          <ul className="flex flex-col gap-2">
            {candidates.map((candidate) => (
              <li key={`${candidate.segment}-${candidate.multiplier}`}>
                <ReviewCandidateButton candidate={candidate} disabled={disabled} onPick={onPick} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="relative grid grid-cols-1 gap-3 sm:grid-cols-2">
        {confirmShown && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(entry.value)}
            className="sc-btn sc-btn--primary h-auto min-h-14 rounded-(--radius-button) px-4 py-2 sm:col-span-2"
          >
            {pl.confirmThrow(label)}
          </button>
        )}
        <button type="button" disabled={disabled} onClick={() => onPick(MISS)} className={choice}>
          {pl.reviewMiss}
        </button>
        <button type="button" disabled={disabled} onClick={onOther} className={choice}>
          {pl.reviewOther}
        </button>
        <button type="button" onClick={onClose} className={`${choice} sc-btn--outline sm:col-span-2`}>
          {pl.close}
        </button>
      </div>
      <p className="relative text-[15px] leading-snug text-(--color-text-muted)">{pl.reviewFooter}</p>
    </Dialog>
  );
}
