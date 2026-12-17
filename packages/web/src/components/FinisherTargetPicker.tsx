import { MAX_FINISHER_TARGETS, MIN_FINISHER_TARGETS, type FinisherTarget } from '@autoscore/schema';
import { useId, useRef, useState, type FormEvent } from 'react';
import { addFinisherTarget, checkFinisherTarget, drawFinisherTargets, type FinisherDrawRange } from '../game/finisher-setup';
import { moveItem } from '../game/move-item';
import { drawCount, removeTarget } from '../game/target-list';
import { pl } from '../i18n/pl';
import { ShuffleIcon, WarningIcon } from './icons';
import { TargetPlaces } from './TargetPlaces';

export interface FinisherTargetPickerProps {
  targets: readonly FinisherTarget[];
  onChange(targets: readonly FinisherTarget[]): void;
  random?: () => number;
}

const DRAW_RANGES: readonly FinisherDrawRange[] = ['2-50', '51-100', '101-170', 'all'];

const label = 'font-display text-(length:--text-label) font-bold uppercase tracking-[0.18em] text-(--color-text-muted)';

export function FinisherTargetPicker({ targets, onChange, random = Math.random }: FinisherTargetPickerProps) {
  const headingId = useId();
  const errorId = useId();
  const rangeId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [range, setRange] = useState<FinisherDrawRange>('all');
  // Błąd pamięta listę, której dotyczy, więc każda zmiana listy go chowa.
  const [failure, setFailure] = useState<{ message: string; targets: readonly FinisherTarget[] } | null>(null);
  const error = failure?.targets === targets ? failure.message : null;
  const full = targets.length >= MAX_FINISHER_TARGETS;

  function fail(message: string): void {
    setFailure({ message, targets });
    input.current?.focus();
  }

  function add(event: FormEvent): void {
    event.preventDefault();
    const check = checkFinisherTarget(text, targets);
    switch (check.status) {
      case 'empty':
        return;
      case 'out_of_range':
        return fail(pl.finisherOutOfRange);
      case 'impossible':
        return fail(pl.finisherImpossible(check.score));
      case 'duplicate':
        return fail(pl.finisherDuplicate(check.score));
      case 'ok': {
        const next = addFinisherTarget(targets, check.target);
        onChange(next);
        setText('');
        // Pełna lista wyłącza pole, a wyłączone pole gubi fokus. Na nagłówku kolejny Enter nic nie usunie.
        (next.length >= MAX_FINISHER_TARGETS ? heading : input).current?.focus();
      }
    }
  }

  return (
    // Między lg a xl kontener ustawień jest już panelem, więc tam karta nie ma drugiego tła ani cienia.
    <section
      aria-labelledby={headingId}
      className="sc-panel @container w-full px-4.5 py-4 sm:px-5.5 sm:py-5 lg:max-xl:overflow-visible lg:max-xl:rounded-none lg:max-xl:bg-none lg:max-xl:p-0 lg:max-xl:shadow-none"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 ref={heading} id={headingId} tabIndex={-1} className={`rounded-xs outline-hidden focus-visible:shadow-(--focus-ring) ${label}`}>
          {pl.finisherTargets}
        </h2>
        <span className="font-display text-xl font-bold text-(--color-text-sub)">
          {pl.targetsCount(targets.length, MAX_FINISHER_TARGETS)}
        </span>
      </div>
      <p className="text-[15px] text-(--color-text-muted) sm:text-[17px]">{pl.finisherIntro}</p>

      <TargetPlaces
        labels={targets.map(String)}
        places={MAX_FINISHER_TARGETS}
        removeText={pl.finisherRemoveTarget}
        moveLeftText={pl.finisherMoveTargetLeft}
        moveRightText={pl.finisherMoveTargetRight}
        onRemove={(index) => onChange(removeTarget(targets, index))}
        onMove={(index, offset) => onChange(moveItem(targets, index, offset))}
      />

      <form noValidate onSubmit={add} className="flex flex-col gap-2.5">
        <div className="flex items-end gap-3">
          <label className="flex min-w-0 flex-1 flex-col gap-2">
            <span className={label}>{pl.finisherTargetField}</span>
            <input
              ref={input}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={text}
              disabled={full}
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? errorId : undefined}
              onChange={(event) => {
                setText(event.target.value);
                setFailure(null);
              }}
              className="h-14 w-full rounded-(--radius-button) border-0 bg-(--color-bg)/55 px-4 text-[22px] shadow-(--shadow-outline) disabled:cursor-not-allowed disabled:opacity-40 aria-invalid:inset-ring-2 aria-invalid:inset-ring-(--color-accent)"
            />
          </label>
          <button type="submit" disabled={full} className="sc-btn h-14 shrink-0">
            {pl.finisherAdd}
          </button>
        </div>
        {error && (
          <p id={errorId} role="alert" className="flex items-center gap-2.5 font-display text-xl font-bold text-(--color-text)">
            <WarningIcon className="shrink-0 text-(--color-accent)" />
            {error}
          </p>
        )}
      </form>

      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-labelledby={rangeId} className="flex w-full flex-col gap-2 sm:w-auto">
          <span id={rangeId} className={label}>
            {pl.finisherDrawRange}
          </span>
          <div className="sc-seg grid grid-cols-2 sm:flex">
            {DRAW_RANGES.map((option) => (
              <button key={option} type="button" aria-pressed={range === option} onClick={() => setRange(option)} className="sm:px-4">
                {pl.finisherDrawRanges[option]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => onChange(drawFinisherTargets(range, drawCount(targets.length, MIN_FINISHER_TARGETS), random))}
            className="sc-btn sc-btn--outline h-14"
          >
            <ShuffleIcon />
            {pl.targetsDraw}
          </button>
          <button
            type="button"
            disabled={targets.length === 0}
            onClick={() => onChange([])}
            className="sc-btn sc-btn--outline sc-btn--quiet h-14"
          >
            {pl.targetsClear}
          </button>
        </div>
      </div>
    </section>
  );
}
