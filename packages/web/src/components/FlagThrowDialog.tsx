import type { ReviewedThrow } from '@autoscore/schema';
import { useId } from 'react';
import { hitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';
import { Dialog } from './Dialog';
import { FlagIcon } from './icons';

export interface FlagThrowDialogProps {
  throws: readonly { dartNumber: number; entry: ReviewedThrow }[];
  onPick(throwId: string): void;
  onCancel(): void;
}

// Bez imienia gracza: lista ma rzutki jednej tury, a ReviewedThrow nie wskazuje gracza.
export function FlagThrowDialog({ throws, onPick, onCancel }: FlagThrowDialogProps) {
  const titleId = useId();

  return (
    <Dialog labelledBy={titleId} className="gap-5" onClose={onCancel}>
      <h2
        id={titleId}
        className="relative flex items-center gap-3.5 font-display text-[28px] leading-none font-black tracking-[0.01em] uppercase sm:text-[36px]"
      >
        <span
          aria-hidden="true"
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-(--color-surface-soft) text-2xl"
        >
          <FlagIcon />
        </span>
        {pl.flagThrowTitle}
      </h2>
      <ul className="relative flex flex-col gap-3">
        {throws.map(({ dartNumber, entry }) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => onPick(entry.id)}
              className="sc-btn h-auto min-h-14 w-full justify-start rounded-(--radius-button) px-4 py-2 text-[22px] font-bold"
            >
              <FlagIcon className="shrink-0 text-(--color-accent)" />
              {pl.flagThrowOption(dartNumber, hitLabel(entry.value))}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onCancel} className="sc-btn sc-btn--outline relative h-14 text-[22px] font-bold">
        {pl.cancel}
      </button>
    </Dialog>
  );
}
