import { BULL_SEGMENT, MAX_SNIPER_TARGETS, sniperTargetLabel, type SniperTarget } from '@autoscore/schema';
import { useId, useState } from 'react';
import { addSniperTarget, drawSniperTargets, removeSniperTarget, sameTarget, sniperDrawCount } from '../game/sniper-setup';
import { pl } from '../i18n/pl';
import { ShuffleIcon } from './icons';

export interface SniperTargetPickerProps {
  targets: readonly SniperTarget[];
  onChange(targets: readonly SniperTarget[]): void;
  random?: () => number;
}

type Multiplier = SniperTarget['multiplier'];

const MULTIPLIERS: readonly { value: Multiplier; label: string; longLabel: string }[] = [
  { value: 1, label: pl.multiplierSingle, longLabel: pl.multiplierSingleLong },
  { value: 2, label: pl.multiplierDouble, longLabel: pl.multiplierDoubleLong },
  { value: 3, label: pl.multiplierTreble, longLabel: pl.multiplierTrebleLong },
];

const SEGMENTS = Array.from({ length: 20 }, (_, index) => index + 1);
const PLACES = Array.from({ length: MAX_SNIPER_TARGETS }, (_, index) => index);
// 25 i Bull nie zależą od wybranego mnożnika.
const OUTER_BULL: SniperTarget = { segment: BULL_SEGMENT, multiplier: 1 };
const BULL: SniperTarget = { segment: BULL_SEGMENT, multiplier: 2 };

const label = 'font-display text-(length:--text-label) font-bold uppercase tracking-[0.18em] text-(--color-text-muted)';
const place = 'flex min-h-22 min-w-0 flex-col rounded-(--radius-card)';
const addKey =
  'h-12 min-w-0 rounded-(--radius-button) bg-(--color-surface-soft) font-display text-xl font-bold disabled:cursor-not-allowed disabled:opacity-40';

export function SniperTargetPicker({ targets, onChange, random = Math.random }: SniperTargetPickerProps) {
  const headingId = useId();
  // Mnożnik zostaje po dodaniu pola, żeby kilka doubli z rzędu wymagało jednego przełączenia.
  const [multiplier, setMultiplier] = useState<Multiplier>(1);
  const full = targets.length >= MAX_SNIPER_TARGETS;

  function addButton(target: SniperTarget) {
    const text = sniperTargetLabel(target);
    return (
      <button
        key={text}
        type="button"
        disabled={full || targets.some((listed) => sameTarget(listed, target))}
        onClick={() => onChange(addSniperTarget(targets, target))}
        className={addKey}
      >
        {text}
      </button>
    );
  }

  return (
    // Między lg a xl kontener ustawień jest już panelem, więc tam karta nie ma drugiego tła ani cienia.
    <section
      aria-labelledby={headingId}
      className="sc-panel w-full px-4.5 py-4 sm:px-5.5 sm:py-5 lg:max-xl:overflow-visible lg:max-xl:rounded-none lg:max-xl:bg-none lg:max-xl:p-0 lg:max-xl:shadow-none"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={headingId} className={label}>
          {pl.sniperTargets}
        </h2>
        <span className="font-display text-xl font-bold text-(--color-text-sub)">
          {pl.sniperTargetsCount(targets.length, MAX_SNIPER_TARGETS)}
        </span>
      </div>
      <p className="text-[15px] text-(--color-text-muted) sm:text-[17px]">{pl.sniperIntro}</p>

      <ol className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
        {PLACES.map((index) => {
          const target = targets[index];
          // Numer miejsca widać na kafelku, a czytnik ekranu bierze go z listy numerowanej.
          const number = (
            <span aria-hidden="true" className="px-2.5 pt-2 font-display text-base font-bold text-(--color-text-muted)">
              {index + 1}
            </span>
          );
          if (!target) {
            return (
              <li key={index} className={`${place} border border-dashed border-(--color-border)`}>
                {number}
                <span className="sr-only">{pl.sniperEmptyPlace}</span>
              </li>
            );
          }
          const text = sniperTargetLabel(target);
          return (
            <li key={index} className={`${place} bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) shadow-(--shadow-card)`}>
              <span className="flex items-start justify-between">
                {number}
                <button
                  type="button"
                  aria-label={pl.sniperRemoveTarget(text)}
                  onClick={() => onChange(removeSniperTarget(targets, index))}
                  className="flex size-11 shrink-0 items-center justify-center rounded-(--radius-button) text-lg text-(--color-text-sub)"
                >
                  ✕
                </button>
              </span>
              <span className="truncate px-1 pb-2.5 text-center font-display text-[32px] leading-none font-black">{text}</span>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => onChange(drawSniperTargets(sniperDrawCount(targets.length), random))}
          className="sc-btn sc-btn--outline h-12"
        >
          <ShuffleIcon />
          {pl.sniperDraw}
        </button>
        <button
          type="button"
          disabled={targets.length === 0}
          onClick={() => onChange([])}
          className="sc-btn sc-btn--outline sc-btn--quiet h-12"
        >
          {pl.sniperClear}
        </button>
        <div role="group" aria-label={pl.multiplier} className="sc-seg w-full sm:ml-auto sm:w-auto">
          {MULTIPLIERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={multiplier === option.value}
              onClick={() => setMultiplier(option.value)}
              className="flex-1"
            >
              {/* Od lg pełne słowo, ale nazwa dostępna zostaje literą, tak jak na klawiaturze rzutek. */}
              <span className="lg:sr-only">{option.label}</span>
              <span aria-hidden="true" className="hidden lg:inline">
                {option.longLabel}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-5 gap-2 sm:grid-cols-8 xl:grid-cols-11">
        {SEGMENTS.map((segment) => addButton({ segment, multiplier }))}
        {addButton(OUTER_BULL)}
        {addButton(BULL)}
      </div>
    </section>
  );
}
