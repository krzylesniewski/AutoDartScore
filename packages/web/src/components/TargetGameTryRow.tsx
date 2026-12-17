import { useId } from 'react';
import { tryRow, type TryGroupSize } from '../game/target-game-row';
import type { TargetGameTexts } from '../game/target-game-texts';
import { BustIcon } from './icons';

const CIRCLE = {
  large: 'size-8 text-base sm:size-10 sm:text-xl lg:size-11',
  small: 'size-5 text-[11px] sm:size-6 sm:text-xs lg:size-7 lg:text-sm',
} as const;

const NUMBER = {
  large: 'text-xs sm:text-sm',
  small: 'text-[10px] leading-none sm:text-[11px] lg:text-xs',
} as const;

// Kolumny małych kółek, bez znacznika „+N” i z nim. Dwanaście pojedynczych kółek mieści się przy 375 px tylko z mniejszym odstępem.
const GRID: Record<TryGroupSize, { gap: string; plain: string; folded: string }> = {
  1: { gap: 'gap-x-1 sm:gap-x-2 lg:gap-x-3', plain: 'grid-cols-12', folded: 'grid-cols-[auto_repeat(12,auto)]' },
  3: { gap: 'gap-x-2 sm:gap-x-3 lg:gap-x-4', plain: 'grid-cols-4', folded: 'grid-cols-[auto_repeat(4,auto)]' },
};

export interface TargetGameTryRowProps {
  label: string; // etykieta bieżącego celu
  failed: number;
  groupSize: TryGroupSize;
  texts: TargetGameTexts;
}

// Nieudane próby rzucającego w celu i następna próba. Nagłówek zawsze podaje dokładną liczbę, także gdy rząd chowa początek serii.
export function TargetGameTryRow({ label, failed, groupSize, texts }: TargetGameTryRowProps) {
  const id = useId();
  const row = tryRow(failed, groupSize);
  const grid = GRID[groupSize];
  const next = failed + 1;
  const small = row.size === 'small';
  return (
    <section aria-labelledby={id} className="flex shrink-0 flex-col gap-2">
      <h2 id={id} className="font-display text-lg leading-tight font-bold tabular-nums lg:text-[21px]">
        {texts.rowTitle(label, failed)}
      </h2>
      <ol
        aria-labelledby={id}
        className={
          small
            ? `grid w-fit ${row.hidden > 0 ? grid.folded : grid.plain} items-start ${grid.gap} gap-y-1.5`
            : 'flex flex-wrap items-start gap-1 sm:gap-2'
        }
      >
        {row.hidden > 0 && (
          <li className="row-span-2 flex h-5 items-center font-display text-sm font-bold text-(--color-text-sub) tabular-nums sm:h-6 lg:h-7 lg:text-base">
            <span aria-hidden="true">+{row.hidden}</span>
            <span className="sr-only">{texts.hiddenTries(row.hidden)}</span>
          </li>
        )}
        {small
          ? row.groups.map((group) => (
              <li key={group[0]} className="flex gap-0.5 sm:gap-1">
                {group.map((number) => (
                  <Circle key={number} number={number} next={number === next} size="small" texts={texts} />
                ))}
              </li>
            ))
          : row.groups.flat().map((number) => (
              <li key={number} className="flex">
                <Circle number={number} next={number === next} size="large" texts={texts} />
              </li>
            ))}
      </ol>
    </section>
  );
}

interface CircleProps {
  number: number;
  next: boolean;
  size: 'large' | 'small';
  texts: TargetGameTexts;
}

function Circle({ number, next, size, texts }: CircleProps) {
  return (
    <span className="flex flex-col items-center gap-0.5">
      <span
        aria-hidden="true"
        className={`flex items-center justify-center rounded-full ${CIRCLE[size]} ${
          next
            ? 'border-(length:--border-width) border-(--color-accent) bg-(--color-surface-softer)'
            : 'bg-(--color-surface-soft) text-(--color-text-muted)'
        }`}
      >
        {!next && <BustIcon />}
      </span>
      <span aria-hidden="true" className={`font-display font-semibold text-(--color-text-sub) tabular-nums ${NUMBER[size]}`}>
        {number}
      </span>
      <span className="sr-only">{next ? texts.nextTry(number) : texts.failedTry(number)}</span>
    </span>
  );
}
