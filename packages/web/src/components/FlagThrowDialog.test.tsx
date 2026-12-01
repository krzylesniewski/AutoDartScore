import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { reviewedThrow } from '../test/snapshots';
import { FlagThrowDialog } from './FlagThrowDialog';

const THROWS = [
  { dartNumber: 1, entry: reviewedThrow('t1', { value: { segment: 20, multiplier: 3 } }) },
  { dartNumber: 3, entry: reviewedThrow('t3', { value: { segment: 25, multiplier: 2 } }) },
];

function renderDialog() {
  const handlers = { onPick: vi.fn(), onCancel: vi.fn() };
  render(<FlagThrowDialog throws={THROWS} {...handlers} />);
  return handlers;
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: 'Którą lotkę oznaczyć do weryfikacji?' });
}

describe('FlagThrowDialog', () => {
  it('lists one button per dart with its number, field and a flag icon', () => {
    renderDialog();
    const options = within(dialog()).getAllByRole('button', { name: /^Lotka/ });
    expect(options.map((option) => option.textContent)).toEqual(['Lotka 1: T20', 'Lotka 3: Bull']);
    expect(options[0]?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('picks the id of the clicked dart', () => {
    const { onPick, onCancel } = renderDialog();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Lotka 3: Bull' }));
    expect(onPick).toHaveBeenCalledWith('t3');
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels on Anuluj and on Escape', () => {
    const { onPick, onCancel } = renderDialog();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Anuluj' }));
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onPick).not.toHaveBeenCalled();
  });
});
