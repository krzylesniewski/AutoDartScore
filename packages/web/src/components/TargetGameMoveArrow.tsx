import type { Ref } from 'react';

const ARROWS = {
  left: '←',
  right: '→',
  up: '↑',
  down: '↓',
} as const;

const arrowKey =
  'flex size-11 shrink-0 items-center justify-center rounded-(--radius-button) text-xl text-(--color-text-sub) shadow-(--shadow-outline) disabled:cursor-not-allowed disabled:opacity-40';

export interface TargetGameMoveArrowProps {
  direction: keyof typeof ARROWS;
  label: string;
  disabled: boolean;
  buttonRef?: Ref<HTMLButtonElement> | undefined;
  onClick(): void;
}

// Strzałka trybu „Zmień kolejność” na ekranie gry. Nazwę niesie aria-label, a znak strzałki jest tylko dla oka.
export function TargetGameMoveArrow({ direction, label, disabled, buttonRef, onClick }: TargetGameMoveArrowProps) {
  return (
    <button ref={buttonRef} type="button" aria-label={label} disabled={disabled} onClick={onClick} className={arrowKey}>
      <span aria-hidden="true">{ARROWS[direction]}</span>
    </button>
  );
}
