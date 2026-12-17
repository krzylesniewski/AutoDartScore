import { useEffect, useRef } from 'react';
import { pl } from '../i18n/pl';

export interface TargetPlacesProps {
  labels: readonly string[]; // różne etykiety celów, w kolejności gry
  places: number;
  removeText(label: string): string;
  moveLeftText(label: string): string;
  moveRightText(label: string): string;
  onRemove(index: number): void;
  onMove(index: number, offset: -1 | 1): void;
}

const place = 'flex min-h-22 min-w-0 flex-col rounded-(--radius-card)';
const slotKey =
  'flex size-11 shrink-0 items-center justify-center rounded-(--radius-button) text-lg text-(--color-text-sub) disabled:cursor-not-allowed disabled:opacity-40';

// Rodzic musi być kontenerem (@container), bo od jego szerokości zależy liczba kolumn.
export function TargetPlaces({ labels, places, removeText, moveLeftText, moveRightText, onRemove, onMove }: TargetPlacesProps) {
  // Miejsca mają klucze po indeksie, więc bez tego fokus zostałby na starym miejscu.
  const leftArrows = useRef<(HTMLButtonElement | null)[]>([]);
  const rightArrows = useRef<(HTMLButtonElement | null)[]>([]);
  const moved = useRef<{ label: string; offset: -1 | 1 } | null>(null);

  useEffect(() => {
    const move = moved.current;
    if (!move) {
      return;
    }
    moved.current = null;
    const index = labels.indexOf(move.label);
    const left = leftArrows.current[index];
    const right = rightArrows.current[index];
    const [same, other] = move.offset < 0 ? [left, right] : [right, left];
    (same && !same.disabled ? same : other)?.focus();
  }, [labels]);

  function move(index: number, label: string, offset: -1 | 1): void {
    moved.current = { label, offset };
    onMove(index, offset);
  }

  return (
    // Sześć kolumn dopiero wtedy, gdy w miejscu mieszczą się dwie strzałki po 44 px.
    <ol className="grid grid-cols-3 gap-2.5 @min-[600px]:grid-cols-6">
      {Array.from({ length: places }, (_, index) => {
        const label = labels[index];
        // Numer miejsca widać na kafelku, a czytnik ekranu bierze go z listy numerowanej.
        const number = (
          <span aria-hidden="true" className="px-2.5 pt-2 font-display text-base font-bold text-(--color-text-muted)">
            {index + 1}
          </span>
        );
        if (label === undefined) {
          return (
            <li key={index} className={`${place} border border-dashed border-(--color-border)`}>
              {number}
              <span className="sr-only">{pl.targetsEmptyPlace}</span>
            </li>
          );
        }
        return (
          <li key={index} className={`${place} bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) shadow-(--shadow-card)`}>
            <span className="flex items-start justify-between">
              {number}
              <button type="button" aria-label={removeText(label)} onClick={() => onRemove(index)} className={slotKey}>
                ✕
              </button>
            </span>
            <span className="truncate px-1 pb-1 text-center font-display text-[32px] leading-none font-black">{label}</span>
            <span className="mt-auto flex justify-between">
              <button
                ref={(node) => {
                  leftArrows.current[index] = node;
                }}
                type="button"
                aria-label={moveLeftText(label)}
                disabled={index === 0}
                onClick={() => move(index, label, -1)}
                className={slotKey}
              >
                <span aria-hidden="true">←</span>
              </button>
              <button
                ref={(node) => {
                  rightArrows.current[index] = node;
                }}
                type="button"
                aria-label={moveRightText(label)}
                disabled={index === labels.length - 1}
                onClick={() => move(index, label, 1)}
                className={slotKey}
              >
                <span aria-hidden="true">→</span>
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
