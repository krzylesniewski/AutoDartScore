import { SniperTarget, sniperTargetLabel } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { SniperTargetPicker } from './SniperTargetPicker';

const D20 = { segment: 20, multiplier: 2 } as const;
const S6 = { segment: 6, multiplier: 1 } as const;
const T19 = { segment: 19, multiplier: 3 } as const;
const BULL = { segment: 25, multiplier: 2 } as const;

const changes = vi.fn<(targets: readonly SniperTarget[]) => void>();

// Trzyma listę w stanie jak HomeScreen, a każdą zmianę zapisuje w spy.
function Harness({ initial, random }: { initial: readonly SniperTarget[]; random: () => number }) {
  const [targets, setTargets] = useState(initial);
  return (
    <SniperTargetPicker
      targets={targets}
      random={random}
      onChange={(next) => {
        changes(next);
        setTargets(next);
      }}
    />
  );
}

function renderPicker(initial: readonly SniperTarget[] = [], random: () => number = Math.random) {
  changes.mockClear();
  render(<Harness initial={initial} random={random} />);
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function lastChange(): string[] {
  return (changes.mock.lastCall?.[0] ?? []).map(sniperTargetLabel);
}

// Etykiety pól na liście miejsc, w kolejności.
function placed(): string[] {
  return within(screen.getByRole('list'))
    .queryAllByRole('button', { name: /^Usuń pole / })
    .map((remove) => (remove.getAttribute('aria-label') ?? '').replace('Usuń pole ', ''));
}

function addButtons(): HTMLButtonElement[] {
  return within(screen.getByRole('region', { name: 'Pola do trafienia' }))
    .getAllByRole<HTMLButtonElement>('button')
    .filter((key) => /^([SDT]\d+|25|Bull)$/.test(key.textContent ?? ''));
}

describe('SniperTargetPicker', () => {
  it('shows the heading, the count, the intro and 6 places', () => {
    renderPicker([D20]);
    const card = screen.getByRole('region', { name: 'Pola do trafienia' });
    expect(within(card).getByText('1 z 6')).toBeTruthy();
    expect(
      within(card).getByText('Wybierz 2–6 pól. Każdy gracz rzuca w pole, aż trafi. Wygrywa ten, kto potrzebował najmniej rzutek.'),
    ).toBeTruthy();
    const places = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(places).toHaveLength(6);
    expect(places[0]?.textContent).toContain('D20');
    expect(within(screen.getByRole('list')).getAllByText('wolne miejsce')).toHaveLength(5);
  });

  it('adds S, D and T fields with the current prefix and keeps the multiplier after adding', () => {
    renderPicker();
    expect(
      addButtons()
        .slice(0, 3)
        .map((key) => key.textContent),
    ).toEqual(['S1', 'S2', 'S3']);
    fireEvent.click(button('S7'));
    expect(lastChange()).toEqual(['S7']);
    const group = screen.getByRole('group', { name: 'Mnożnik' });
    fireEvent.click(within(group).getByRole('button', { name: 'D' }));
    expect(within(group).getByRole('button', { name: 'D' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(group).getByRole('button', { name: 'S' }).getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(button('D7'));
    fireEvent.click(button('D16'));
    fireEvent.click(within(group).getByRole('button', { name: 'T' }));
    fireEvent.click(button('T7'));
    expect(placed()).toEqual(['S7', 'D7', 'D16', 'T7']);
  });

  it('shows the long multiplier names from lg with the letter as the name', () => {
    renderPicker();
    const group = screen.getByRole('group', { name: 'Mnożnik' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((key) => key.textContent),
    ).toEqual(['SSingle', 'DDouble', 'TTreble']);
  });

  it.each(['S', 'D', 'T'])('adds 25 and Bull whatever the multiplier (%s)', (letter) => {
    renderPicker();
    fireEvent.click(within(screen.getByRole('group', { name: 'Mnożnik' })).getByRole('button', { name: letter }));
    fireEvent.click(button('25'));
    fireEvent.click(button('Bull'));
    expect(changes.mock.calls.map(([targets]) => targets.at(-1))).toEqual([
      { segment: 25, multiplier: 1 },
      { segment: 25, multiplier: 2 },
    ]);
  });

  it('disables the button of a chosen field', () => {
    renderPicker([S6, BULL]);
    expect(button('S6').disabled).toBe(true);
    expect(button('Bull').disabled).toBe(true);
    expect(button('S7').disabled).toBe(false);
    expect(button('25').disabled).toBe(false);
    fireEvent.click(within(screen.getByRole('group', { name: 'Mnożnik' })).getByRole('button', { name: 'D' }));
    expect(button('D6').disabled).toBe(false);
  });

  it('disables every add button with 6 fields', () => {
    renderPicker([D20, S6, T19, BULL, { segment: 1, multiplier: 1 }, { segment: 2, multiplier: 1 }]);
    expect(addButtons()).toHaveLength(22);
    expect(addButtons().every((key) => key.disabled)).toBe(true);
    expect(screen.getByText('6 z 6')).toBeTruthy();
    expect(screen.queryByText('wolne miejsce')).toBeNull();
  });

  it('removes the 2nd of 4 fields and moves the rest up', () => {
    renderPicker([D20, S6, T19, BULL]);
    fireEvent.click(button('Usuń pole S6'));
    expect(placed()).toEqual(['D20', 'T19', 'Bull']);
    expect(button('S6').disabled).toBe(false);
  });

  it('gives arrows only to filled places and keeps the remove button', () => {
    renderPicker([D20, S6, T19, BULL]);
    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('button', { name: /^Przesuń .+ w lewo$/ })).toHaveLength(4);
    expect(within(list).getAllByRole('button', { name: /^Przesuń .+ w prawo$/ })).toHaveLength(4);
    const empty = within(list)
      .getAllByRole('listitem')
      .filter((place) => place.textContent?.includes('wolne miejsce'));
    expect(empty).toHaveLength(2);
    for (const place of empty) {
      expect(within(place).queryAllByRole('button')).toEqual([]);
    }
    for (const text of ['D20', 'S6', 'T19', 'Bull']) {
      expect(button(`Usuń pole ${text}`)).toBeTruthy();
    }
  });

  it('disables the left arrow of the first field and the right arrow of the last', () => {
    renderPicker([D20, S6, T19, BULL]);
    expect(button('Przesuń D20 w lewo').disabled).toBe(true);
    expect(button('Przesuń D20 w prawo').disabled).toBe(false);
    expect(button('Przesuń S6 w lewo').disabled).toBe(false);
    expect(button('Przesuń Bull w lewo').disabled).toBe(false);
    expect(button('Przesuń Bull w prawo').disabled).toBe(true);
  });

  it('moves the 2nd of 4 fields left and the 1st right', () => {
    renderPicker([D20, S6, T19, BULL]);
    fireEvent.click(button('Przesuń S6 w lewo'));
    expect(placed()).toEqual(['S6', 'D20', 'T19', 'Bull']);
    expect(lastChange()).toEqual(['S6', 'D20', 'T19', 'Bull']);
    fireEvent.click(button('Przesuń S6 w prawo'));
    expect(placed()).toEqual(['D20', 'S6', 'T19', 'Bull']);
    expect(lastChange()).toEqual(['D20', 'S6', 'T19', 'Bull']);
  });

  it('keeps the focus on the moved field', () => {
    renderPicker([D20, S6, T19, BULL]);
    const right = button('Przesuń S6 w prawo');
    right.focus();
    fireEvent.click(right);
    expect(placed()).toEqual(['D20', 'T19', 'S6', 'Bull']);
    expect(document.activeElement).toBe(button('Przesuń S6 w prawo'));
    fireEvent.click(button('Przesuń S6 w lewo'));
    expect(placed()).toEqual(['D20', 'S6', 'T19', 'Bull']);
    expect(document.activeElement).toBe(button('Przesuń S6 w lewo'));
  });

  it('focuses the other arrow when the field reaches an edge', () => {
    renderPicker([D20, S6, T19, BULL]);
    fireEvent.click(button('Przesuń S6 w lewo'));
    expect(placed()).toEqual(['S6', 'D20', 'T19', 'Bull']);
    expect(button('Przesuń S6 w lewo').disabled).toBe(true);
    expect(document.activeElement).toBe(button('Przesuń S6 w prawo'));
    fireEvent.click(button('Przesuń T19 w prawo'));
    expect(placed()).toEqual(['S6', 'D20', 'Bull', 'T19']);
    expect(button('Przesuń T19 w prawo').disabled).toBe(true);
    expect(document.activeElement).toBe(button('Przesuń T19 w lewo'));
  });

  it('draws 4 fields into an empty list', () => {
    renderPicker([], () => 0);
    fireEvent.click(button('Losuj'));
    expect(lastChange()).toEqual(['S1', 'S2', 'S3', 'S4']);
  });

  it('draws as many distinct valid fields as are chosen', () => {
    renderPicker([D20, S6, T19]);
    fireEvent.click(button('Losuj'));
    const drawn = changes.mock.lastCall?.[0] ?? [];
    expect(drawn).toHaveLength(3);
    expect(new Set(drawn.map(sniperTargetLabel)).size).toBe(3);
    expect(drawn.every((target) => SniperTarget.safeParse(target).success)).toBe(true);
  });

  it('clears the list and is disabled when the list is empty', () => {
    renderPicker([D20, S6]);
    expect(button('Wyczyść').disabled).toBe(false);
    fireEvent.click(button('Wyczyść'));
    expect(lastChange()).toEqual([]);
    expect(placed()).toEqual([]);
    expect(button('Wyczyść').disabled).toBe(true);
    expect(screen.getByText('0 z 6')).toBeTruthy();
  });
});
