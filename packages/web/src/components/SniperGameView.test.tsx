import type { MatchSnapshot, SniperFieldResult, SniperSession } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { sniperPractice, sniperSession } from '../test/snapshots';
import { SniperGameView, type SniperGameViewProps } from './SniperGameView';

const D20 = { segment: 20, multiplier: 2 } as const;
const D6 = { segment: 6, multiplier: 2 } as const;
const D11 = { segment: 11, multiplier: 2 } as const;
const BULL = { segment: 25, multiplier: 2 } as const;

function hit(darts: number): SniperFieldResult {
  return { hit: true, darts };
}

// Pole D6: Anna trafiła, Bartek pominął, Celina rzuca, Damian czeka.
function fourPlayers(overrides: Partial<SniperSession> = {}): SniperSession {
  return sniperSession({
    targets: [D20, D6, D11, BULL],
    targetIndex: 1,
    currentDarts: 7,
    players: [
      { playerId: 'p1', results: [hit(12), hit(3)] },
      { playerId: 'p2', results: [hit(4), { hit: false, darts: 5 }] },
      { playerId: 'p3', results: [hit(2)] },
      { playerId: 'p4', results: [hit(1)] },
    ],
    ...overrides,
  });
}

const playing = sniperPractice(fourPlayers(), { currentPlayerId: 'p3', eventSeq: 20 });

function view(state: MatchSnapshot = playing, overrides: Partial<SniperGameViewProps> = {}) {
  const props: SniperGameViewProps = {
    state,
    busy: false,
    connection: 'open',
    error: null,
    undoLocked: false,
    onDart: vi.fn(),
    onSkip: vi.fn(),
    onUndo: vi.fn(),
    ...overrides,
  };
  const { rerender } = render(<SniperGameView {...props} />);
  return { ...props, rerender: (next: Partial<SniperGameViewProps>) => rerender(<SniperGameView {...props} {...next} />) };
}

function queueRow(name: string): HTMLElement {
  const queue = screen.getByRole('region', { name: 'Pole D6 · kolejka' });
  const row = within(queue)
    .getAllByRole('listitem')
    .find((item) => item.textContent.includes(name));
  if (!row) {
    throw new Error(`no queue row for ${name}`);
  }
  return row;
}

function press(key: string): void {
  fireEvent.keyDown(window, { key });
  fireEvent.keyUp(window, { key });
}

describe('SniperGameView', () => {
  it('shows the state of every player in the field queue', () => {
    view();
    expect(queueRow('Anna').textContent).toContain('trafione D6');
    expect(queueRow('Bartek').textContent).toContain('pominięte');
    expect(queueRow('Celina').textContent).toContain('rzuca · 7 rzutek, bez trafienia');
    expect(queueRow('Celina').getAttribute('aria-current')).toBe('true');
    expect(queueRow('Damian').textContent).toContain('czeka');
  });

  it('says only rzuca before the first dart in the field', () => {
    view(sniperPractice(fourPlayers({ currentDarts: 0 }), { currentPlayerId: 'p3' }));
    expect(queueRow('Celina').textContent).toContain('rzuca');
    expect(queueRow('Celina').textContent).not.toContain('bez trafienia');
  });

  it('shows the field bar, the field card and the dart counter', () => {
    view();
    const bar = screen.getByRole('list', { name: 'Pola' });
    const chips = within(bar).getAllByRole('listitem');
    expect(chips.map((chip) => chip.textContent)).toEqual(['D20zrobione', 'D6teraz', 'D11następne', 'Bullnastępne']);
    expect(chips[1]?.getAttribute('aria-current')).toBe('step');
    const card = screen.getByRole('region', { name: 'Pole 2 z 4' });
    expect(within(card).getByText('D6')).toBeTruthy();
    expect(within(card).getByText('Celina rzuca')).toBeTruthy();
    expect(within(card).getByText('7')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Rzutki w polu D6 · 7 pudeł' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trafione D6' })).toBeTruthy();
  });

  it('names the next player, the next field or nothing after the thrower', () => {
    const { rerender } = view();
    expect(screen.getByText('Rzuca, aż trafi D6. Następny: Damian.')).toBeTruthy();
    rerender({ state: sniperPractice(fourPlayers(), { currentPlayerId: 'p4' }) });
    expect(screen.getByText('Rzuca, aż trafi D6. Następne pole: D11.')).toBeTruthy();
    rerender({ state: sniperPractice(fourPlayers({ targetIndex: 3 }), { currentPlayerId: 'p4' }) });
    expect(screen.getByText('Rzuca, aż trafi Bull.')).toBeTruthy();
  });

  it('shows the dart totals with the skipped field and the field in progress', () => {
    view();
    const totals = screen.getByRole('region', { name: 'Suma rzutek' });
    const rows = within(totals).getAllByRole('listitem');
    expect(rows[1]?.textContent).toContain('D20 4 · D6 ✗ 5');
    expect(rows[2]?.textContent).toContain('D20 2 · D6 7…');
    expect(rows[2]?.textContent).toMatch(/9$/);
  });

  it.each([
    [1, 'pudło'],
    [3, 'pudła'],
    [5, 'pudeł'],
  ])('declines the miss counter for %i', (misses, word) => {
    view(sniperPractice(fourPlayers({ currentDarts: misses }), { currentPlayerId: 'p3' }));
    expect(screen.getByRole('heading', { name: `Rzutki w polu D6 · ${misses} ${word}` })).toBeTruthy();
  });

  it.each([
    [37, '+15', '15 wcześniejszych pudeł', 16],
    [70, '+48', '48 wcześniejszych pudeł', 49],
  ])('hides the start of a long series at %i misses', (misses, marker, hidden, first) => {
    view(sniperPractice(fourPlayers({ currentDarts: misses }), { currentPlayerId: 'p3' }));
    const row = screen.getByRole('list', { name: `Rzutki w polu D6 · ${misses} pudeł` });
    expect(within(row).getByText(marker)).toBeTruthy();
    expect(within(row).getByText(hidden)).toBeTruthy();
    expect(within(row).getByText(`rzutka ${first}: pudło`)).toBeTruthy();
    expect(within(row).queryByText(`rzutka ${first - 1}: pudło`)).toBeNull();
    expect(within(row).getByText(`rzutka ${misses + 1}: następna`)).toBeTruthy();
  });

  it('sends a miss on Space and a hit on Enter', () => {
    const { onDart } = view();
    press(' ');
    press('Enter');
    expect(onDart).toHaveBeenNthCalledWith(1, false);
    expect(onDart).toHaveBeenNthCalledWith(2, true);
  });

  it('sends a miss and a hit from the buttons', () => {
    const { onDart } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Pudło' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trafione D6' }));
    expect(onDart).toHaveBeenNthCalledWith(1, false);
    expect(onDart).toHaveBeenNthCalledWith(2, true);
  });

  it('ignores Space, Enter and clicks while busy', () => {
    const { onDart, onUndo } = view(playing, { busy: true });
    press(' ');
    press('Enter');
    fireEvent.click(screen.getByRole('button', { name: 'Pudło' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij' }));
    expect(onDart).not.toHaveBeenCalled();
    expect(onUndo).not.toHaveBeenCalled();
  });

  it('ignores Space and Enter while the skip dialog is open', () => {
    const { onDart, onSkip } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Pomiń pole (✗)' }));
    expect(screen.getByRole('dialog', { name: 'Pominąć pole D6?' })).toBeTruthy();
    press(' ');
    press('Enter');
    expect(onDart).not.toHaveBeenCalled();
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('skips only after Pomiń pole in the dialog', () => {
    const { onSkip } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Pomiń pole (✗)' }));
    expect(onSkip).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Pominąć pole D6?' });
    expect(
      within(dialog).getByText('Celina kończy to pole bez trafienia. W tabeli pole dostanie ✗ z liczbą oddanych rzutek (7).'),
    ).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Anuluj' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pomiń pole' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends nothing on Anuluj', () => {
    const { onSkip, onDart } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Pomiń pole (✗)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onSkip).not.toHaveBeenCalled();
    expect(onDart).not.toHaveBeenCalled();
  });

  it('closes the dialog when another device changes the thrower', () => {
    const { rerender, onSkip } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Pomiń pole (✗)' }));
    rerender({ state: sniperPractice(fourPlayers({ currentDarts: 0 }), { currentPlayerId: 'p4', eventSeq: 21 }) });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('disables Cofnij with no step to undo', () => {
    view(sniperPractice());
    expect(screen.getByRole('button', { name: 'Cofnij' }).hasAttribute('disabled')).toBe(true);
  });

  it('sends Cofnij after a miss', () => {
    const { onUndo } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('shows the camera notice while a camera hit waits', () => {
    view({ ...playing, awaitingReview: true });
    expect(screen.getByRole('status').textContent).toBe(
      'Trafienie z kamery czeka na potwierdzenie. Pudło, Trafione albo Cofnij je zastąpi.',
    );
  });

  it('blocks the results without a connection and says so', () => {
    const { onDart } = view(playing, { connection: 'closed' });
    expect(screen.getByRole('alert').textContent).toContain('Brak połączenia');
    expect(screen.getByRole('button', { name: 'Pudło' }).hasAttribute('disabled')).toBe(true);
    press('Enter');
    expect(onDart).not.toHaveBeenCalled();
  });

  it('shows an abandoned game read-only with a link home', () => {
    view({ ...playing, status: 'abandoned' });
    expect(screen.getByText('Mecz porzucony. Tylko do odczytu.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ekran startowy' }).getAttribute('href')).toBe('#/');
    expect(screen.getByRole('button', { name: 'Pomiń pole (✗)' }).hasAttribute('disabled')).toBe(true);
  });
});
