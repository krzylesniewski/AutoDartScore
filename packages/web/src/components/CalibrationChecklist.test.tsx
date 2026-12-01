import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalibrationChecklist } from './CalibrationChecklist';

function item(label: string): HTMLElement {
  const element = screen.getByText(label).closest('li');
  if (!element) {
    throw new Error(`No item ${label}`);
  }
  return element;
}

describe('CalibrationChecklist', () => {
  it.each([
    [45, 'w normie'],
    [40, 'w normie'],
    [50, 'w normie'],
    [30, 'za płasko'],
    [90, 'za bardzo na wprost'],
  ])('rates the angle %i° as %s', (angle, status) => {
    render(<CalibrationChecklist angle={angle} framePercent={40} />);
    const angleItem = item('Kąt patrzenia na tarczę');
    expect(within(angleItem).getByText(`${angle}°`)).toBeTruthy();
    expect(within(angleItem).getByText(status)).toBeTruthy();
    expect(angleItem.querySelector('svg')).not.toBeNull();
  });

  it('shows the rounded angle on the meter', () => {
    render(<CalibrationChecklist angle={44.6} framePercent={40} />);
    const meter = screen.getByRole('meter', { name: 'Kąt patrzenia na tarczę' });
    expect(meter.getAttribute('aria-valuenow')).toBe('45');
    expect(meter.getAttribute('aria-valuemin')).toBe('0');
    expect(meter.getAttribute('aria-valuemax')).toBe('90');
    expect(meter.getAttribute('aria-valuetext')).toBe('45°, cel 40–50°');
    expect(screen.getByText('płasko')).toBeTruthy();
    expect(screen.getByText('na wprost')).toBeTruthy();
  });

  it('asks to zoom in below 25 % of the frame', () => {
    const { rerender } = render(<CalibrationChecklist angle={45} framePercent={24} />);
    expect(within(item('Tarcza w kadrze')).getByText('24%')).toBeTruthy();
    expect(within(item('Tarcza w kadrze')).getByText('przybliż kadr')).toBeTruthy();

    rerender(<CalibrationChecklist angle={45} framePercent={25} />);
    expect(within(item('Tarcza w kadrze')).getByText('25%')).toBeTruthy();
    expect(within(item('Tarcza w kadrze')).getByText('w normie')).toBeTruthy();
  });
});
