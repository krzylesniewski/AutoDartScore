import type { ReactNode } from 'react';
import { pl } from '../i18n/pl';
import { CheckIcon, WarningIcon } from './icons';

export interface CalibrationChecklistItemProps {
  label: string;
  value: string;
  // null, gdy wartość jest w normie.
  problem: string | null;
  children?: ReactNode;
}

export function CalibrationChecklistItem({ label, value, problem, children }: CalibrationChecklistItemProps) {
  return (
    <li className="flex flex-col gap-2 rounded-(--radius-card) bg-(--color-surface-softer) px-4 py-3 shadow-(--shadow-inset-line)">
      <div className="flex min-w-0 items-center gap-3">
        {problem === null ? (
          <CheckIcon className="shrink-0 text-xl text-(--color-text-sub)" />
        ) : (
          <WarningIcon className="shrink-0 text-xl text-(--color-accent)" />
        )}
        <span className="min-w-0 flex-1 text-[17px] text-(--color-text-sub)">{label}</span>
        <span className="font-display text-2xl font-extrabold tabular-nums">{value}</span>
      </div>
      <p className="pl-8 font-display text-lg font-semibold">{problem ?? pl.calibrationOk}</p>
      {children}
    </li>
  );
}
