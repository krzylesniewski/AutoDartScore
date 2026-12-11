import { useId, useRef, type FormEvent } from 'react';
import { pl } from '../i18n/pl';
import { Dialog } from './Dialog';
import { BustIcon } from './icons';

export interface SniperSkipDialogProps {
  targetLabel: string;
  playerName: string;
  misses: number;
  onConfirm(): void;
  onCancel(): void;
}

export function SniperSkipDialog({ targetLabel, playerName, misses, onConfirm, onCancel }: SniperSkipDialogProps) {
  const titleId = useId();
  const textId = useId();
  // Fokus na „Anuluj”, żeby przypadkowy Enter nie pominął pola.
  const cancelRef = useRef<HTMLButtonElement>(null);

  function confirm(event: FormEvent): void {
    event.preventDefault();
    onConfirm();
  }

  return (
    <Dialog labelledBy={titleId} describedBy={textId} initialFocus={cancelRef} className="gap-5" onClose={onCancel}>
      <h2
        id={titleId}
        className="relative flex items-center gap-3.5 font-display text-[32px] leading-none font-black tracking-[0.01em] uppercase sm:text-[40px]"
      >
        <span
          aria-hidden="true"
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-(--color-surface-soft) text-2xl text-(--color-accent)"
        >
          <BustIcon />
        </span>
        {pl.sniperSkipTitle(targetLabel)}
      </h2>
      <p id={textId} className="relative text-[17px] leading-snug text-(--color-text-sub)">
        {pl.sniperSkipText(playerName, misses)}
      </p>
      <form onSubmit={confirm} className="relative mt-1.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button type="submit" className="sc-btn sc-btn--primary h-15 rounded-(--radius-button) text-[26px]">
          {pl.sniperSkipConfirm}
        </button>
        <button ref={cancelRef} type="button" onClick={onCancel} className="sc-btn h-15 text-[24px] font-bold">
          {pl.cancel}
        </button>
      </form>
    </Dialog>
  );
}
