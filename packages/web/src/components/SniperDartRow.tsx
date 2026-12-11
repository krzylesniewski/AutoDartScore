import { useId } from 'react';
import { sniperDartRow } from '../game/sniper-darts';
import { pl } from '../i18n/pl';
import { BustIcon } from './icons';

const CIRCLE = {
  large: 'size-8 text-base sm:size-10 sm:text-xl lg:size-11',
  small: 'size-5 text-[11px] sm:size-6 sm:text-xs lg:size-7 lg:text-sm',
} as const;

const NUMBER = {
  large: 'text-xs sm:text-sm',
  small: 'text-[10px] leading-none sm:text-[11px] lg:text-xs',
} as const;

export interface SniperDartRowProps {
  label: string; // etykieta bieżącego pola
  misses: number;
}

// Pudła bieżącego gracza w polu i następna rzutka. Licznik w nagłówku zawsze podaje dokładną liczbę, także gdy rząd chowa początek serii.
export function SniperDartRow({ label, misses }: SniperDartRowProps) {
  const id = useId();
  const row = sniperDartRow(misses);
  const next = misses + 1;
  const small = row.size === 'small';
  return (
    <section aria-labelledby={id} className="flex shrink-0 flex-col gap-2">
      <h2 id={id} className="font-display text-lg leading-tight font-bold tabular-nums lg:text-[21px]">
        {pl.sniperDartRowTitle(label, misses)}
      </h2>
      <ol
        aria-labelledby={id}
        className={
          small
            ? `grid w-fit ${row.hidden > 0 ? 'grid-cols-[auto_repeat(4,auto)]' : 'grid-cols-4'} items-start gap-x-2 gap-y-1.5 sm:gap-x-3 lg:gap-x-4`
            : 'flex flex-wrap items-start gap-1 sm:gap-2'
        }
      >
        {row.hidden > 0 && (
          <li className="row-span-2 flex h-5 items-center font-display text-sm font-bold text-(--color-text-sub) tabular-nums sm:h-6 lg:h-7 lg:text-base">
            <span aria-hidden="true">+{row.hidden}</span>
            <span className="sr-only">{pl.sniperHiddenMisses(row.hidden)}</span>
          </li>
        )}
        {small
          ? row.groups.map((group) => (
              <li key={group[0]} className="flex gap-0.5 sm:gap-1">
                {group.map((dart) => (
                  <Dart key={dart} dart={dart} next={dart === next} size="small" />
                ))}
              </li>
            ))
          : row.groups.flat().map((dart) => (
              <li key={dart} className="flex">
                <Dart dart={dart} next={dart === next} size="large" />
              </li>
            ))}
      </ol>
    </section>
  );
}

function Dart({ dart, next, size }: { dart: number; next: boolean; size: 'large' | 'small' }) {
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
        {dart}
      </span>
      <span className="sr-only">{next ? pl.sniperNextDart(dart) : pl.sniperMissedDart(dart)}</span>
    </span>
  );
}
