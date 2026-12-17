import { useRef } from 'react';
import { pl } from '../i18n/pl';
import { BustIcon, CheckIcon, UndoIcon } from './icons';
import { KeypadKey, type KeypadKeyHandle, type KeypadKeyTone } from './KeypadKey';
import { useTargetGameShortcuts } from './use-target-game-shortcuts';

const raisedFill = 'bg-linear-to-b from-(--color-surface-raised) to-(--color-surface)';
// Od lg przyciski wyniku dostają resztę wysokości kolumny.
const resultButton =
  'flex min-h-22 flex-col items-center justify-center gap-1 rounded-(--radius-card) border-(length:--border-width) px-3 py-2 text-center font-display disabled:opacity-40 lg:min-h-20 lg:flex-1 lg:py-1';
const resultLabel =
  'flex items-center gap-2 text-[26px] leading-tight font-extrabold sm:text-[32px] lg:gap-3.5 lg:text-[length:clamp(32px,5.5dvh,48px)] lg:leading-none';
// Rzadszy wynik, więc jest niższy od „Pudło” i stoi pod nim, a „Trafione” zajmuje wysokość obu.
const tripleMissButton =
  'flex min-h-14 flex-wrap items-center justify-center gap-x-3 rounded-(--radius-card) border-(length:--border-width) px-3 py-2 text-center font-display text-xl leading-tight font-bold disabled:opacity-40 sm:text-2xl lg:text-[28px]';
// Tekst na akcencie musi mieć co najmniej 19 px i pogrubienie, więc podpis ma ten rozmiar na obu przyciskach.
const caption = 'text-[19px] leading-tight font-bold';
const failureTone: KeypadKeyTone = { fill: `${raisedFill} text-(--color-text) shadow-(--shadow-key)`, border: 'border-(--color-border)' };
const failurePressedTone: KeypadKeyTone = {
  fill: 'bg-(--color-surface-raised) text-(--color-text) shadow-(--shadow-key)',
  border: 'border-(--color-text)',
};
const successTone: KeypadKeyTone = {
  fill: 'bg-linear-to-br from-(--color-accent-hi) via-(--color-accent) to-(--color-accent-lo) text-(--color-on-accent) shadow-(--shadow-checkout)',
  border: 'border-(--color-accent)',
};
const successPressedTone: KeypadKeyTone = {
  fill: 'bg-(--color-accent-lo) text-(--color-on-accent) shadow-(--shadow-checkout)',
  border: 'border-(--color-text)',
};
// Jak przyciski drugiego rzędu „Końcówek”: przezroczysta ramka zostaje w spoczynku, żeby błysk akcentu nie przesuwał treści.
const secondaryButton =
  'flex min-h-12 items-center justify-center gap-2 rounded-(--radius-button) border-(length:--border-width) px-3 font-display text-lg leading-none font-semibold shadow-(--shadow-outline) disabled:opacity-40 sm:text-[22px] lg:min-h-16 lg:gap-2.5';
const secondaryTone: KeypadKeyTone = { fill: 'bg-transparent text-(--color-text)', border: 'border-transparent' };

export interface TargetGameActionsProps {
  failureLabel: string;
  successLabel: string;
  skipLabel: string;
  resultsDisabled: boolean;
  skipDisabled: boolean;
  undoDisabled: boolean;
  busy: boolean;
  onResult(success: boolean): void;
  onTripleMiss?: (() => void) | undefined; // bez tego propsa nie ma przycisku ani skrótu T
  onSkip(): void;
  onUndo(): void;
}

// Do odpowiedzi serwera widoczny cel i rzucający są nieaktualni, więc kliknięcia i skróty w trakcie komendy przepadają.
export function TargetGameActions({
  failureLabel,
  successLabel,
  skipLabel,
  resultsDisabled,
  skipDisabled,
  undoDisabled,
  busy,
  onResult,
  onTripleMiss,
  onSkip,
  onUndo,
}: TargetGameActionsProps) {
  const failureKey = useRef<KeypadKeyHandle>(null);
  const tripleMissKey = useRef<KeypadKeyHandle>(null);
  const successKey = useRef<KeypadKeyHandle>(null);

  useTargetGameShortcuts({
    enabled: !resultsDisabled,
    onSuccess: () => successKey.current?.press(),
    onFailure: () => failureKey.current?.press(),
    onTripleMiss: onTripleMiss && (() => tripleMissKey.current?.press()),
  });

  // Bez min-h-0: gdy okno jest za niskie, kolumna się przewija, zamiast nasuwać przyciski na „Cofnij”.
  return (
    <div data-shortcut-keys="" className="flex flex-col gap-3 lg:flex-1">
      <div className={`grid grid-cols-2 ${onTripleMiss ? 'grid-rows-[1fr_auto]' : ''} gap-3 lg:flex-1`}>
        <KeypadKey
          ref={failureKey}
          disabled={resultsDisabled}
          ignorePress={busy}
          flashOnPress
          onPress={() => onResult(false)}
          shortcut={{ keys: 'Space', label: '' }}
          className={resultButton}
          idleTone={failureTone}
          pressedTone={failurePressedTone}
          flashBorder="border-(--color-accent)"
        >
          <span className={resultLabel}>
            <BustIcon className="text-(--color-accent)" />
            {failureLabel}
          </span>
          <span aria-hidden="true" className={`${caption} text-(--color-text-sub)`}>
            {pl.sniperKeySpace}
          </span>
        </KeypadKey>
        {onTripleMiss && (
          <KeypadKey
            ref={tripleMissKey}
            disabled={resultsDisabled}
            ignorePress={busy}
            flashOnPress
            onPress={onTripleMiss}
            shortcut={{ keys: 'T', label: '' }}
            className={tripleMissButton}
            idleTone={failureTone}
            pressedTone={failurePressedTone}
            flashBorder="border-(--color-accent)"
          >
            <span className="flex items-center gap-2">
              <BustIcon className="text-(--color-accent)" />
              {pl.sniperTripleMiss}
            </span>
            <span aria-hidden="true" className={`${caption} text-(--color-text-sub)`}>
              {pl.sniperKeyT}
            </span>
          </KeypadKey>
        )}
        <KeypadKey
          ref={successKey}
          disabled={resultsDisabled}
          ignorePress={busy}
          flashOnPress
          onPress={() => onResult(true)}
          shortcut={{ keys: 'Enter', label: '' }}
          className={`${resultButton} ${onTripleMiss ? 'col-start-2 row-span-2 row-start-1' : ''}`}
          idleTone={successTone}
          pressedTone={successPressedTone}
          flashBorder="border-(--color-text)"
        >
          <span className={resultLabel}>
            <CheckIcon />
            {successLabel}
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
          {skipLabel}
        </KeypadKey>
      </div>
    </div>
  );
}
