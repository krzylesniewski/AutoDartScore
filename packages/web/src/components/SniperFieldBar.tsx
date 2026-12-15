import { sniperTargetLabel, type SniperSession } from '@autoscore/schema';
import { sniperCanMove, sniperFieldStates, type SniperFieldState } from '../game/sniper-view';
import { pl } from '../i18n/pl';
import { CheckIcon } from './icons';
import { SniperMoveArrow } from './SniperMoveArrow';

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

export interface SniperFieldBarProps {
  session: SniperSession;
  editing?: boolean;
  onMove?(index: number, offset: -1 | 1): void;
  onArrowRef?(label: string, offset: -1 | 1, node: HTMLButtonElement | null): void;
}

// Pasek zawija się zamiast przewijać, więc sześć pól mieści się także w wąskiej kolumnie, również ze strzałkami.
// Klucz to etykieta pola, bo pola się nie powtarzają, a po zmianie kolejności React przenosi cały element.
export function SniperFieldBar({ session, editing = false, onMove, onArrowRef }: SniperFieldBarProps) {
  const states = sniperFieldStates(session);
  return (
    <ol aria-label={pl.sniperFields} className="flex flex-wrap gap-2">
      {session.targets.map((target, index) => {
        const state = states[index] ?? 'next';
        const label = sniperTargetLabel(target);
        const arrows = editing && onMove !== undefined && session.movableTargets[index] === true;
        return (
          <li
            key={label}
            aria-current={state === 'current' ? 'step' : undefined}
            className={`flex min-h-11 items-center gap-1.5 rounded-(--radius-button) border-(length:--border-width) font-display leading-tight ${arrows ? 'p-1' : 'px-3 py-1'} ${CHIP[state]}`}
          >
            {arrows && (
              <SniperMoveArrow
                direction="left"
                label={pl.sniperSetupMoveFieldLeft(label)}
                disabled={!sniperCanMove(session.movableTargets, index, -1)}
                buttonRef={(node) => onArrowRef?.(label, -1, node)}
                onClick={() => onMove?.(index, -1)}
              />
            )}
            <span className={`flex flex-col justify-center ${arrows ? 'px-1' : ''}`}>
              <span className="text-lg font-extrabold tabular-nums">{label}</span>
              <span className="flex items-center gap-1 text-xs font-semibold">
                {state === 'done' && <CheckIcon className="text-(--color-status-ok)" />}
                {editing ? lockedText(session, index, state) : STATE_TEXT[state]}
              </span>
            </span>
            {arrows && (
              <SniperMoveArrow
                direction="right"
                label={pl.sniperSetupMoveFieldRight(label)}
                disabled={!sniperCanMove(session.movableTargets, index, 1)}
                buttonRef={(node) => onArrowRef?.(label, 1, node)}
                onClick={() => onMove?.(index, 1)}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

// Pole bez strzałek mówi, dlaczego stoi. Inne zablokowane pole (kamera czeka) zostaje przy zwykłym tekście, bo powód podaje komunikat kamery.
function lockedText(session: SniperSession, index: number, state: SniperFieldState): string {
  if (index < session.targetIndex) {
    return pl.sniperFieldPlayed;
  }
  if (index === session.targetIndex && session.movableTargets[index] !== true) {
    return pl.sniperFieldStarted;
  }
  return STATE_TEXT[state];
}
