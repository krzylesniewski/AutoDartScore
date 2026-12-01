import { CALIBRATION_BOARD_POINTS } from '@autoscore/vision';
import { fireEvent, render, screen } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_DRAFT, evaluateDraft, type CalibrationDraft } from '../camera/calibration-steps';
import { CalibrationEditor } from './CalibrationEditor';

// Zdjęcie 1000×1000 pokazane w skali 1/2. Tarcza na wprost, środek w (500, 500), 2 px na mm.
const IMAGE = { url: 'blob:photo/1', width: 1000, height: 1000 };
const TAPS = CALIBRATION_BOARD_POINTS.map(({ x, y }) => ({
  x: Math.round((500 + 2 * x) * 10) / 10,
  y: Math.round((500 - 2 * y) * 10) / 10,
}));

// Rodzic trzyma szkic i liczy wynik, jak ekran telefonu i ekran pliku.
function Harness({ initial, onChange }: { initial: CalibrationDraft; onChange(next: CalibrationDraft): void }) {
  const [draft, setDraft] = useState(initial);
  const result = useMemo(() => evaluateDraft(draft, IMAGE), [draft]);
  function change(next: CalibrationDraft): void {
    onChange(next);
    setDraft(next);
  }
  return <CalibrationEditor image={IMAGE} draft={draft} result={result} onDraftChange={change} />;
}

let initialDraft = EMPTY_DRAFT;
let changes = vi.fn<(next: CalibrationDraft) => void>();

function renderEditor(initial = EMPTY_DRAFT): void {
  initialDraft = initial;
  changes = vi.fn<(next: CalibrationDraft) => void>();
  render(<Harness initial={initial} onChange={changes} />);
}

function latestDraft(): CalibrationDraft {
  return changes.mock.calls.at(-1)?.[0] ?? initialDraft;
}

afterEach(() => {
  vi.restoreAllMocks();
});

function photo(): HTMLElement {
  const element = screen.getByTestId('calibration-photo');
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 500, height: 500 }));
  return element;
}

function tap(point: { x: number; y: number }, pointerType = 'touch'): void {
  const target = photo();
  fireEvent.pointerDown(target, { clientX: point.x / 2, clientY: point.y / 2, pointerId: 1, pointerType });
  fireEvent.pointerUp(target, { clientX: point.x / 2, clientY: point.y / 2, pointerId: 1, pointerType });
}

function pointButton(n: number): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(`^${n} · `) });
}

describe('CalibrationEditor', () => {
  it('asks for the points in order and advances the active point', () => {
    renderEditor();
    expect(screen.getByText('Punkt 1 z 4')).toBeTruthy();
    expect(screen.getByText('Granica 5 i 20')).toBeTruthy();
    expect(screen.getByText('na zewnętrznej krawędzi pierścienia double')).toBeTruthy();
    expect(pointButton(1).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('img', { name: 'Schemat tarczy: punkt 1 na granicy 5 i 20' })).toBeTruthy();

    tap(TAPS[0]!);
    expect(screen.getByText('Granica 13 i 6')).toBeTruthy();
    expect(pointButton(2).getAttribute('aria-pressed')).toBe('true');
    tap(TAPS[1]!);
    expect(screen.getByText('Granica 17 i 3')).toBeTruthy();
    tap(TAPS[2]!);
    expect(screen.getByText('Granica 8 i 11')).toBeTruthy();
    tap(TAPS[3]!);
    expect(screen.getByText('Wszystkie punkty ustawione. Wybierz punkt, żeby go poprawić.')).toBeTruthy();
    expect(latestDraft().points).toEqual(TAPS);
    expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0);
    expect(screen.getByTestId('calibration-overlay')).toBeTruthy();
    expect(screen.getByTestId('calibration-marker-3').textContent).toBe('3');
  });

  it('ignores a secondary mouse button', () => {
    renderEditor();
    const target = photo();
    fireEvent.pointerDown(target, { clientX: 100, clientY: 100, pointerId: 1, pointerType: 'mouse', button: 2 });
    expect(screen.queryByTestId('calibration-loupe')).toBeNull();
    fireEvent.pointerUp(target, { clientX: 100, clientY: 100, pointerId: 1, pointerType: 'mouse', button: 2 });
    expect(latestDraft().points[0]).toBeNull();
  });

  it('moves only point 2 when it is corrected through its button', () => {
    renderEditor({ points: TAPS, active: null, rotation: 0 });
    tap({ x: 900, y: 500 });
    expect(latestDraft().points).toEqual(TAPS);

    fireEvent.click(pointButton(2));
    expect(pointButton(2).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Granica 13 i 6')).toBeTruthy();
    tap({ x: 830.4, y: 447.2 });
    expect(latestDraft().points).toEqual([TAPS[0], { x: 830.4, y: 447.2 }, TAPS[2], TAPS[3]]);
    expect(latestDraft().active).toBeNull();
  });

  it('shows the shape error for swapped points', () => {
    renderEditor({ points: [TAPS[0]!, TAPS[3]!, TAPS[2]!, TAPS[1]!], active: null, rotation: 0 });
    expect(screen.getByRole('alert').textContent).toBe('Punkty nie układają się w tarczę. Wskaż je jeszcze raz w podanej kolejności.');
    expect(screen.queryByTestId('calibration-overlay')).toBeNull();
    expect(screen.getByRole('button', { name: '20 nie tutaj' }).hasAttribute('disabled')).toBe(true);
  });

  it('turns the numbering with „20 nie tutaj”', () => {
    renderEditor({ points: TAPS, active: null, rotation: 0 });
    expect(screen.getByText('Przesuwa 20 o jedno pole zgodnie z ruchem wskazówek zegara.')).toBeTruthy();
    const rotate = screen.getByRole('button', { name: '20 nie tutaj' });
    fireEvent.click(rotate);
    fireEvent.click(rotate);
    expect(latestDraft().rotation).toBe(2);
    expect(latestDraft().points).toEqual(TAPS);
  });

  it('keeps „20 nie tutaj” enabled when a rotation pushes a point outside', () => {
    // Tarcza obrócona o −9°: punkty mieszczą się w kadrze, a po jednym kroku punkt 1 trafia ponad górną krawędź.
    const radians = (-9 * Math.PI) / 180;
    const tilted = CALIBRATION_BOARD_POINTS.map(({ x, y }) => ({
      x: 500 + 2 * (x * Math.cos(radians) + y * Math.sin(radians)),
      y: 335 - 2 * (y * Math.cos(radians) - x * Math.sin(radians)),
    }));
    renderEditor({ points: tilted, active: null, rotation: 1 });
    expect(screen.getByRole('alert').textContent).toBe(
      'Część pierścienia double wypada poza kadr. Naciśnij „20 nie tutaj” jeszcze raz albo zmień kadr.',
    );
    fireEvent.click(screen.getByRole('button', { name: '20 nie tutaj' }));
    expect(latestDraft().rotation).toBe(2);
  });

  it('clears the points', () => {
    renderEditor({ points: TAPS, active: null, rotation: 3 });
    fireEvent.click(screen.getByRole('button', { name: 'Wyczyść punkty' }));
    expect(latestDraft()).toEqual(EMPTY_DRAFT);
    expect(screen.queryByTestId('calibration-marker-1')).toBeNull();
  });

  it('shows the loupe from pointer down to pointer up', () => {
    renderEditor();
    const target = photo();
    fireEvent.pointerDown(target, { clientX: 250, clientY: 100, pointerId: 1, pointerType: 'touch' });
    const loupe = screen.getByTestId('calibration-loupe');
    expect(loupe.getAttribute('aria-hidden')).toBe('true');
    const copy = loupe.querySelector('img');
    expect(copy?.getAttribute('src')).toBe(IMAGE.url);
    expect(copy?.style.width).toBe('1500px');
    expect(copy?.style.left).toBe(`${66 - 750}px`);

    fireEvent.pointerMove(target, { clientX: 260, clientY: 110, pointerId: 1, pointerType: 'touch' });
    expect(screen.getByTestId('calibration-loupe').querySelector('img')?.style.left).toBe(`${66 - 780}px`);
    fireEvent.pointerUp(target, { clientX: 260, clientY: 110, pointerId: 1, pointerType: 'touch' });
    expect(screen.queryByTestId('calibration-loupe')).toBeNull();
    expect(latestDraft().points[0]).toEqual({ x: 520, y: 220 });
  });

  it('places nothing on pointer cancel', () => {
    renderEditor();
    const target = photo();
    fireEvent.pointerDown(target, { clientX: 250, clientY: 100, pointerId: 1, pointerType: 'touch' });
    expect(screen.getByTestId('calibration-loupe')).toBeTruthy();
    fireEvent.pointerCancel(target, { pointerId: 1, pointerType: 'touch' });
    expect(screen.queryByTestId('calibration-loupe')).toBeNull();
    fireEvent.pointerUp(target, { clientX: 250, clientY: 100, pointerId: 1, pointerType: 'touch' });
    expect(latestDraft().points).toEqual([null, null, null, null]);
    expect(latestDraft().active).toBe(0);
  });
});
