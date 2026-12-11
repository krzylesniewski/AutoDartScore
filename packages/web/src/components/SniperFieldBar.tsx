import { sniperTargetLabel, type SniperSession } from '@autoscore/schema';
import { sniperFieldStates, type SniperFieldState } from '../game/sniper-view';
import { pl } from '../i18n/pl';
import { CheckIcon } from './icons';

const STATE_TEXT: Record<SniperFieldState, string> = {
  done: pl.sniperFieldDone,
  current: pl.sniperFieldCurrent,
  next: pl.sniperFieldNext,
};

const CHIP: Record<SniperFieldState, string> = {
  done: 'border-transparent bg-(--color-surface-soft) text-(--color-text-sub)',
  current: 'border-(--color-accent) bg-(--color-surface-raised) text-(--color-text) shadow-(--shadow-key)',
  next: 'border-transparent bg-(--color-surface-softer) text-(--color-text-muted)',
};

// Pasek zawija się zamiast przewijać, więc sześć pól mieści się także w wąskiej kolumnie.
export function SniperFieldBar({ session }: { session: SniperSession }) {
  const states = sniperFieldStates(session);
  return (
    <ol aria-label={pl.sniperFields} className="flex flex-wrap gap-2">
      {session.targets.map((target, index) => {
        const state = states[index] ?? 'next';
        return (
          <li
            key={index}
            aria-current={state === 'current' ? 'step' : undefined}
            className={`flex min-h-11 flex-col justify-center rounded-(--radius-button) border-(length:--border-width) px-3 py-1 font-display leading-tight ${CHIP[state]}`}
          >
            <span className="text-lg font-extrabold tabular-nums">{sniperTargetLabel(target)}</span>
            <span className="flex items-center gap-1 text-xs font-semibold">
              {state === 'done' && <CheckIcon className="text-(--color-status-ok)" />}
              {STATE_TEXT[state]}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
