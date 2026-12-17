import { isThreeDartCheckout, type FinisherTarget } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FinisherTargetPicker } from './FinisherTargetPicker';

const changes = vi.fn<(targets: readonly FinisherTarget[]) => void>();

// Trzyma listę w stanie jak HomeScreen, a każdą zmianę zapisuje w spy.
function Harness({ initial, random }: { initial: readonly FinisherTarget[]; random: () => number }) {
  const [targets, setTargets] = useState(initial);
  return (
    <FinisherTargetPicker
      targets={targets}
      random={random}
      onChange={(next) => {
        changes(next);
        setTargets(next);
      }}
    />
  );
}

function renderPicker(initial: readonly FinisherTarget[] = [], random: () => number = Math.random) {
  changes.mockClear();
  render(<Harness initial={initial} random={random} />);
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Zakończenie (2–170)' });
}

function type(text: string): void {
  fireEvent.change(field(), { target: { value: text } });
}

function add(text: string): void {
  type(text);
  fireEvent.click(button('Dodaj'));
}

// Zakończenia na liście miejsc, w kolejności.
function placed(): number[] {
  return within(screen.getByRole('list'))
    .queryAllByRole('button', { name: /^Usuń zakończenie / })
    .map((remove) => Number((remove.getAttribute('aria-label') ?? '').replace('Usuń zakończenie ', '')));
}

describe('FinisherTargetPicker', () => {
  it('shows the heading, the count, the intro and 6 places', () => {
    renderPicker([121]);
    const card = screen.getByRole('region', { name: 'Zakończenia' });
    expect(within(card).getByText('1 z 6')).toBeTruthy();
    expect(
      within(card).getByText('Wybierz 2–6 zakończeń. Każdy gracz próbuje, aż zamknie. Wygrywa ten, kto potrzebował najmniej podejść.'),
    ).toBeTruthy();
    const places = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(places).toHaveLength(6);
    expect(places[0]?.textContent).toContain('121');
    expect(within(screen.getByRole('list')).getAllByText('wolne miejsce')).toHaveLength(5);
  });

  it('opens the numeric keyboard for the field', () => {
    renderPicker();
    expect(field().inputMode).toBe('numeric');
    expect(field().autocomplete).toBe('off');
  });

  it('adds with the button, empties the field and focuses it', () => {
    renderPicker();
    add('121');
    expect(placed()).toEqual([121]);
    expect(field().value).toBe('');
    expect(document.activeElement).toBe(field());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('adds with a form submit, empties the field and focuses it', () => {
    renderPicker([121]);
    type(' 40 ');
    const form = field().form;
    // fireEvent zwraca false, gdy zdarzenie ma preventDefault, więc strona się nie przeładuje.
    expect(form && fireEvent.submit(form)).toBe(false);
    expect(placed()).toEqual([121, 40]);
    expect(field().value).toBe('');
    expect(document.activeElement).toBe(field());
  });

  it('submits only with the add button', () => {
    renderPicker([121, 40]);
    const submits = screen.getAllByRole<HTMLButtonElement>('button').filter((key) => key.type === 'submit');
    expect(submits).toEqual([button('Dodaj')]);
  });

  it('ignores an empty field', () => {
    renderPicker();
    add('');
    add('   ');
    expect(changes).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['1', 'Podaj liczbę od 2 do 170.'],
    ['171', 'Podaj liczbę od 2 do 170.'],
    ['12,5', 'Podaj liczbę od 2 do 170.'],
    ['159', '159 nie da się zamknąć trzema rzutkami.'],
    ['121', '121 jest już na liście.'],
  ])('shows why %s cannot be added and keeps the text', (text, message) => {
    renderPicker([121]);
    add(text);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(message);
    expect(alert.querySelector('svg')).toBeTruthy();
    expect(changes).not.toHaveBeenCalled();
    expect(field().value).toBe(text);
    expect(document.activeElement).toBe(field());
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(field().getAttribute('aria-describedby')).toBe(alert.id);

    type(`${text}0`);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field().hasAttribute('aria-invalid')).toBe(false);
    expect(field().hasAttribute('aria-describedby')).toBe(false);
  });

  it.each(['Usuń zakończenie 121', 'Przesuń 121 w prawo', 'Losuj', 'Wyczyść'])('hides the error after „%s”', (name) => {
    renderPicker([121, 40]);
    add('159');
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(button(name));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field().value).toBe('159');
  });

  it('disables adding with 6 checkouts and moves the focus to the heading', () => {
    renderPicker([10, 20, 30, 40, 50]);
    add('60');
    expect(placed()).toEqual([10, 20, 30, 40, 50, 60]);
    expect(screen.getByText('6 z 6')).toBeTruthy();
    expect(field().disabled).toBe(true);
    expect(button('Dodaj').disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Zakończenia' }));
    fireEvent.click(button('Usuń zakończenie 20'));
    expect(field().disabled).toBe(false);
    expect(button('Dodaj').disabled).toBe(false);
  });

  it('removes the 2nd of 4 checkouts and moves the rest up', () => {
    renderPicker([121, 40, 87, 32]);
    fireEvent.click(button('Usuń zakończenie 40'));
    expect(placed()).toEqual([121, 87, 32]);
  });

  it('moves a checkout with the arrows and keeps the focus on it', () => {
    renderPicker([121, 40, 87, 32]);
    expect(button('Przesuń 121 w lewo').disabled).toBe(true);
    expect(button('Przesuń 32 w prawo').disabled).toBe(true);
    fireEvent.click(button('Przesuń 121 w prawo'));
    expect(placed()).toEqual([40, 121, 87, 32]);
    expect(document.activeElement).toBe(button('Przesuń 121 w prawo'));
    fireEvent.click(button('Przesuń 121 w lewo'));
    expect(placed()).toEqual([121, 40, 87, 32]);
    expect(button('Przesuń 121 w lewo').disabled).toBe(true);
    expect(document.activeElement).toBe(button('Przesuń 121 w prawo'));
  });

  it('offers 4 draw ranges with Wszystkie preselected', () => {
    renderPicker([121]);
    const ranges = within(screen.getByRole('group', { name: 'Zakres losowania' })).getAllByRole('button');
    expect(ranges.map((range) => [range.textContent, range.getAttribute('aria-pressed')])).toEqual([
      ['2–50', 'false'],
      ['51–100', 'false'],
      ['101–170', 'false'],
      ['Wszystkie', 'true'],
    ]);
    fireEvent.click(button('51–100'));
    expect(button('51–100').getAttribute('aria-pressed')).toBe('true');
    expect(button('Wszystkie').getAttribute('aria-pressed')).toBe('false');
    expect(changes).not.toHaveBeenCalled();
  });

  it.each([
    ['2–50', 2, 50],
    ['51–100', 51, 100],
    ['101–170', 101, 170],
    ['Wszystkie', 2, 170],
  ])('draws different closable scores in %s', (range, from, to) => {
    renderPicker([2, 60, 170]);
    fireEvent.click(button(range));
    for (let round = 0; round < 20; round += 1) {
      fireEvent.click(button('Losuj'));
      const drawn = changes.mock.lastCall?.[0] ?? [];
      expect(drawn).toHaveLength(3);
      expect(new Set(drawn).size).toBe(3);
      expect(drawn.every((score) => score >= from && score <= to && isThreeDartCheckout(score))).toBe(true);
    }
  });

  it('draws 4 checkouts into an empty list and 2 in place of 1', () => {
    renderPicker([], () => 0);
    fireEvent.click(button('Losuj'));
    expect(placed()).toEqual([2, 3, 4, 5]);
    for (const score of [2, 3, 4]) {
      fireEvent.click(button(`Usuń zakończenie ${score}`));
    }
    fireEvent.click(button('Losuj'));
    expect(placed()).toEqual([2, 3]);
  });

  it('clears the list and is disabled when the list is empty', () => {
    renderPicker([121, 40]);
    fireEvent.click(button('Wyczyść'));
    expect(changes.mock.lastCall?.[0]).toEqual([]);
    expect(placed()).toEqual([]);
    expect(button('Wyczyść').disabled).toBe(true);
    expect(screen.getByText('0 z 6')).toBeTruthy();
  });
});
