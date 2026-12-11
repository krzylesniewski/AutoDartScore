import { useRef } from 'react';
import { pl } from '../i18n/pl';
import { BustIcon, CheckIcon, UndoIcon } from './icons';
import { KeypadKey, type KeypadKeyHandle, type KeypadKeyTone } from './KeypadKey';
import { useSniperShortcuts } from './use-sniper-shortcuts';

const raisedFill = 'bg-linear-to-b from-(--color-surface-raised) to-(--color-surface)';
// Od lg oba przyciski dostają resztę wysokości kolumny.
const resultButton =
  'flex min-h-22 flex-col items-center justify-center gap-1 rounded-(--radius-card) border-(length:--border-width) px-3 py-2 text-center font-display disabled:opacity-40 lg:min-h-28 lg:flex-1 lg:gap-2';
const resultLabel = 'flex items-center gap-2 text-[26px] leading-tight font-extrabold sm:text-[32px] lg:gap-3.5 lg:text-5xl';
// Tekst na akcencie musi mieć co najmniej 19 px i pogrubienie, więc podpis ma ten rozmiar na obu przyciskach.
const caption = 'text-[19px] leading-tight font-bold';
const missTone: KeypadKeyTone = { fill: `${raisedFill} text-(--color-text) shadow-(--shadow-key)`, border: 'border-(--color-border)' };
const missPressedTone: KeypadKeyTone = {
  fill: 'bg-(--color-surface-raised) text-(--color-text) shadow-(--shadow-key)',
  border: 'border-(--color-text)',
};
const hitTone: KeypadKeyTone = {
  fill: 'bg-linear-to-br from-(--color-accent-hi) via-(--color-accent) to-(--color-accent-lo) text-(--color-on-accent) shadow-(--shadow-checkout)',
  border: 'border-(--color-accent)',
};
const hitPressedTone: KeypadKeyTone = {
  fill: 'bg-(--color-accent-lo) text-(--color-on-accent) shadow-(--shadow-checkout)',
  border: 'border-(--color-text)',
};
// Jak przyciski drugiego rzędu „Końcówek”: przezroczysta ramka zostaje w spoczynku, żeby błysk akcentu nie przesuwał treści.
const secondaryButton =
  'flex min-h-12 items-center justify-center gap-2 rounded-(--radius-button) border-(length:--border-width) px-3 font-display text-lg leading-none font-semibold shadow-(--shadow-outline) disabled:opacity-40 sm:text-[22px] lg:min-h-16 lg:gap-2.5';
const secondaryTone: KeypadKeyTone = { fill: 'bg-transparent text-(--color-text)', border: 'border-transparent' };

export interface SniperActionsProps {
  targetLabel: string;
  resultsDisabled: boolean;
  skipDisabled: boolean;
  undoDisabled: boolean;
  busy: boolean;
  onResult(hit: boolean): void;
  onSkip(): void;
  onUndo(): void;
}

// Do odpowiedzi serwera widoczne pole i rzucający są nieaktualni, więc kliknięcia i skróty w trakcie komendy przepadają.
export function SniperActions({
  targetLabel,
  resultsDisabled,
  skipDisabled,
  undoDisabled,
  busy,
  onResult,
  onSkip,
  onUndo,
}: SniperActionsProps) {
  const missKey = useRef<KeypadKeyHandle>(null);
  const hitKey = useRef<KeypadKeyHandle>(null);

  useSniperShortcuts({
    enabled: !resultsDisabled,
    onHit: () => hitKey.current?.press(),
    onMiss: () => missKey.current?.press(),
  });

  return (
    <div data-shortcut-keys="" className="flex flex-col gap-3 lg:min-h-0 lg:flex-1">
      <div className="grid grid-cols-2 gap-3 lg:min-h-0 lg:flex-1">
        <KeypadKey
          ref={missKey}
          disabled={resultsDisabled}
          ignorePress={busy}
          flashOnPress
          onPress={() => onResult(false)}
          shortcut={{ keys: 'Space', label: '' }}
          className={resultButton}
          idleTone={missTone}
          pressedTone={missPressedTone}
          flashBorder="border-(--color-accent)"
        >
          <span className={resultLabel}>
            <BustIcon className="text-(--color-accent)" />
            {pl.sniperMiss}
          </span>
          <span aria-hidden="true" className={`${caption} text-(--color-text-sub)`}>
            {pl.sniperKeySpace}
          </span>
        </KeypadKey>
        <KeypadKey
          ref={hitKey}
          disabled={resultsDisabled}
          ignorePress={busy}
          flashOnPress
          onPress={() => onResult(true)}
          shortcut={{ keys: 'Enter', label: '' }}
          className={resultButton}
          idleTone={hitTone}
          pressedTone={hitPressedTone}
          flashBorder="border-(--color-text)"
        >
          <span className={resultLabel}>
            <CheckIcon />
            {pl.sniperHit(targetLabel)}
          </span>
          <span aria-hidden="true" className={caption}>
            {pl.sniperKeyEnter}
          </span>
        </KeypadKey>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <KeypadKey
          disabled={undoDisabled}
          ignorePress={busy}
          flashOnPress
          onPress={onUndo}
          className={secondaryButton}
          idleTone={secondaryTone}
        >
          <UndoIcon />
          {pl.undo}
        </KeypadKey>
        <KeypadKey disabled={skipDisabled} ignorePress={busy} onPress={onSkip} className={secondaryButton} idleTone={secondaryTone}>
          {pl.sniperSkip}
        </KeypadKey>
      </div>
    </div>
  );
}
