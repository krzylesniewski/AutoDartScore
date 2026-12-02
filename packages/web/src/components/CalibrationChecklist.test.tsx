import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalibrationChecklist, MAX_MM_PER_PIXEL } from './CalibrationChecklist';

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
    render(<CalibrationChecklist angle={angle} framePercent={40} precision={0.5} />);
    const angleItem = item('Kąt patrzenia na tarczę');
    expect(within(angleItem).getByText(`${angle}°`)).toBeTruthy();
    expect(within(angleItem).getByText(status)).toBeTruthy();
    expect(angleItem.querySelector('svg')).not.toBeNull();
  });

  it('shows the rounded angle on the meter', () => {
    render(<CalibrationChecklist angle={44.6} framePercent={40} precision={0.5} />);
    const meter = screen.getByRole('meter', { name: 'Kąt patrzenia na tarczę' });
    expect(meter.getAttribute('aria-valuenow')).toBe('45');
    expect(meter.getAttribute('aria-valuemin')).toBe('0');
    expect(meter.getAttribute('aria-valuemax')).toBe('90');
    expect(meter.getAttribute('aria-valuetext')).toBe('45°, cel 40–50°');
    expect(screen.getByText('płasko')).toBeTruthy();
    expect(screen.getByText('na wprost')).toBeTruthy();
  });

  it('asks to zoom in below 25 % of the frame', () => {
    const { rerender } = render(<CalibrationChecklist angle={45} framePercent={24} precision={0.5} />);
    expect(within(item('Tarcza w kadrze')).getByText('24%')).toBeTruthy();
    expect(within(item('Tarcza w kadrze')).getByText('przybliż kadr')).toBeTruthy();

    rerender(<CalibrationChecklist angle={45} framePercent={25} precision={0.5} />);
    expect(within(item('Tarcza w kadrze')).getByText('25%')).toBeTruthy();
    expect(within(item('Tarcza w kadrze')).getByText('w normie')).toBeTruthy();
  });

  it('hides the light item without a lighting assessment', () => {
    render(<CalibrationChecklist angle={45} framePercent={40} precision={0.5} />);
    expect(screen.queryByText('Światło')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it.each([
    ['ok', 120, 'w normie'],
    ['dark', 30, 'za ciemno'],
    ['overexposed', 200, 'prześwietlone'],
  ] as const)('rates the light %s as %s', (status, meanLuminance, text) => {
    render(<CalibrationChecklist angle={45} framePercent={40} precision={0.5} lighting={{ status, meanLuminance, clippedFraction: 0 }} />);
    const light = item('Światło');
    expect(within(light).getByText(`${Math.round((meanLuminance / 255) * 100)}%`)).toBeTruthy();
    expect(within(light).getByText(text)).toBeTruthy();
    expect(light.querySelector('svg')).not.toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('shows the reading precision with a decimal comma and asks to zoom in above MAX_MM_PER_PIXEL', () => {
    expect(MAX_MM_PER_PIXEL).toBe(1);
    const { rerender } = render(<CalibrationChecklist angle={45} framePercent={40} precision={0.42} />);
    expect(within(item('Dokładność odczytu')).getByText('0,4 mm/px')).toBeTruthy();
    expect(within(item('Dokładność odczytu')).getByText('w normie')).toBeTruthy();

    rerender(<CalibrationChecklist angle={45} framePercent={40} precision={1.04} />);
    expect(within(item('Dokładność odczytu')).getByText('1,0 mm/px')).toBeTruthy();
    expect(within(item('Dokładność odczytu')).getByText('w normie')).toBeTruthy();

    rerender(<CalibrationChecklist angle={45} framePercent={40} precision={1.06} />);
    expect(within(item('Dokładność odczytu')).getByText('1,1 mm/px')).toBeTruthy();
    expect(within(item('Dokładność odczytu')).getByText('przybliż kadr')).toBeTruthy();
    expect(item('Dokładność odczytu').querySelector('svg')).not.toBeNull();
  });
});
