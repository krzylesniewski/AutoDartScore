import type { FinisherResult, FinisherSession, MatchSnapshot } from '@autoscore/schema';
import { createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { finisherPractice, finisherSession } from '../test/snapshots';
import { FinisherGameView, type FinisherGameViewProps } from './FinisherGameView';

function closed(attempts: number): FinisherResult {
  return { closed: true, attempts };
}

// Zakończenie 121: Anna zamknęła, Bartek pominął, Celina rzuca, Damian czeka.
function fourPlayers(overrides: Partial<FinisherSession> = {}): FinisherSession {
  return finisherSession({
    targets: [40, 121, 87, 170],
    targetIndex: 1,
    currentAttempts: 2,
    players: [
      { playerId: 'p1', results: [closed(3), closed(1)] },
      { playerId: 'p2', results: [closed(4), { closed: false, attempts: 5 }] },
      { playerId: 'p3', results: [closed(2)] },
      { playerId: 'p4', results: [closed(1)] },
    ],
    ...overrides,
  });
}

const playing = finisherPractice(fourPlayers(), { currentPlayerId: 'p3', eventSeq: 20 });

function withAttempts(currentAttempts: number): MatchSnapshot {
  return finisherPractice(fourPlayers({ currentAttempts }), { currentPlayerId: 'p3', eventSeq: 20 });
}

function view(state: MatchSnapshot = playing, overrides: Partial<FinisherGameViewProps> = {}) {
  const props: FinisherGameViewProps = {
    state,
    busy: false,
    connection: 'open',
    error: null,
    undoLocked: false,
    onAttempt: vi.fn(),
    onSkip: vi.fn(),
    onUndo: vi.fn(),
    onReorder: vi.fn(),
    ...overrides,
  };
  const { rerender } = render(<FinisherGameView {...props} />);
  return { ...props, rerender: (next: Partial<FinisherGameViewProps>) => rerender(<FinisherGameView {...props} {...next} />) };
}

function queueRow(name: string): HTMLElement {
  const queue = screen.getByRole('region', { name: 'Zakończenie 121 · kolejka' });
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

function button(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

describe('FinisherGameView', () => {
  it('shows the state of every player in the queue', () => {
    view();
    expect(queueRow('Anna').textContent).toContain('zamknięte 121');
    expect(queueRow('Bartek').textContent).toContain('pominięte');
    expect(queueRow('Celina').textContent).toContain('rzuca · 2 podejścia, bez zamknięcia');
    expect(queueRow('Celina').getAttribute('aria-current')).toBe('true');
    expect(queueRow('Damian').textContent).toContain('czeka');
  });

  it('says only rzuca before the first attempt', () => {
    view(withAttempts(0));
    expect(queueRow('Celina').textContent).toContain('rzuca');
    expect(queueRow('Celina').textContent).not.toContain('bez zamknięcia');
  });

  it('shows the bar of checkouts, the card and the counter', () => {
    view();
    expect(screen.getByRole('heading', { name: 'Finisher', level: 1 })).toBeTruthy();
    const chips = within(screen.getByRole('list', { name: 'Zakończenia' })).getAllByRole('listitem');
    expect(chips.map((chip) => chip.textContent)).toEqual(['40zrobione', '121teraz', '87następne', '170następne']);
    expect(chips[1]?.getAttribute('aria-current')).toBe('step');
    const card = screen.getByRole('region', { name: 'Zakończenie 2 z 4' });
    expect(within(card).getByText('121')).toBeTruthy();
    expect(within(card).getByText('Celina rzuca')).toBeTruthy();
    expect(within(card).getByText('Podejścia do tego zakończenia').nextElementSibling?.textContent).toBe('2');
  });

  it('shows the suggested route of the current checkout once', () => {
    view();
    const label = screen.getByText('Zamknięcie w 3 rzutkach');
    expect(label.nextElementSibling?.textContent).toBe('T20T7D20');
    expect(screen.getByRole('region', { name: 'Zakończenie 2 z 4' }).contains(label)).toBe(true);
  });

  it('names the next player, the next checkout or nothing after the thrower', () => {
    const { rerender } = view();
    expect(screen.getByText('Próbuje, aż zamknie 121. Następny: Damian.')).toBeTruthy();
    rerender({ state: finisherPractice(fourPlayers(), { currentPlayerId: 'p4' }) });
    expect(screen.getByText('Próbuje, aż zamknie 121. Następne zakończenie: 87.')).toBeTruthy();
    rerender({ state: finisherPractice(fourPlayers({ targetIndex: 3 }), { currentPlayerId: 'p4' }) });
    expect(screen.getByText('Próbuje, aż zamknie 170.')).toBeTruthy();
  });

  it('puts a colon after the checkout in the totals', () => {
    view();
    const rows = within(screen.getByRole('region', { name: 'Suma podejść' })).getAllByRole('listitem');
    expect(rows[1]?.textContent).toContain('40: 4 · 121: ✗ 5');
    expect(rows[2]?.textContent).toContain('40: 2 · 121: 2…');
    expect(rows[2]?.textContent).toMatch(/4$/);
  });

  it.each([
    [0, 'nieudanych'],
    [1, 'nieudane'],
    [3, 'nieudane'],
    [5, 'nieudanych'],
  ])('declines the heading for %i failed attempts', (failed, word) => {
    view(withAttempts(failed));
    expect(screen.getByRole('heading', { name: `Podejścia do zakończenia 121 · ${failed} ${word}` })).toBeTruthy();
  });

  it.each([
    [24, '+1', '1 wcześniejsze nieudane podejście', 2],
    [25, '+2', '2 wcześniejsze nieudane podejścia', 3],
    [30, '+7', '7 wcześniejszych nieudanych podejść', 8],
  ])('folds the start of a series of %i attempts', (failed, marker, hidden, first) => {
    view(withAttempts(failed));
    const row = screen.getByRole('list', { name: new RegExp(`^Podejścia do zakończenia 121 · ${failed} nieudan`) });
    expect(within(row).getByText(marker)).toBeTruthy();
    expect(within(row).getByText(hidden)).toBeTruthy();
    expect(within(row).queryByText(`podejście ${first - 1}: nieudane`)).toBeNull();
    expect(within(row).getByText(`podejście ${first}: nieudane`)).toBeTruthy();
    expect(within(row).getByText(`podejście ${failed + 1}: następne`)).toBeTruthy();
  });

  it('gives every attempt of a long series its own list item', () => {
    view(withAttempts(23));
    const row = screen.getByRole('list', { name: 'Podejścia do zakończenia 121 · 23 nieudane' });
    expect(within(row).getAllByRole('listitem')).toHaveLength(24);
  });

  it('sends a failed attempt on Space and a success on Enter', () => {
    const { onAttempt } = view();
    press(' ');
    press('Enter');
    expect(onAttempt).toHaveBeenCalledTimes(2);
    expect(onAttempt).toHaveBeenNthCalledWith(1, false);
    expect(onAttempt).toHaveBeenNthCalledWith(2, true);
  });

  it('sends both results from the buttons', () => {
    const { onAttempt } = view();
    fireEvent.click(button('Nie udało się'));
    fireEvent.click(button('Udało się 121'));
    expect(onAttempt).toHaveBeenNthCalledWith(1, false);
    expect(onAttempt).toHaveBeenNthCalledWith(2, true);
  });

  it('records one attempt for a held key', () => {
    const { onAttempt } = view();
    fireEvent.keyDown(window, { key: ' ' });
    fireEvent.keyDown(window, { key: ' ', repeat: true });
    fireEvent.keyDown(window, { key: ' ', repeat: true });
    expect(onAttempt).toHaveBeenCalledTimes(1);
  });

  it('has no Potrójne pudło and leaves T to the browser', () => {
    const { onAttempt } = view();
    expect(screen.queryByRole('button', { name: 'Potrójne pudło' })).toBeNull();
    const event = createEvent.keyDown(window, { key: 't' });
    fireEvent(window, event);
    expect(event.defaultPrevented).toBe(false);
    expect(onAttempt).not.toHaveBeenCalled();
  });

  it('ignores keys and clicks while busy', () => {
    const { onAttempt, onUndo } = view(playing, { busy: true });
    press(' ');
    press('Enter');
    fireEvent.click(button('Nie udało się'));
    fireEvent.click(button('Cofnij'));
    fireEvent.click(button('Pomiń zakończenie (✗)'));
    expect(onAttempt).not.toHaveBeenCalled();
    expect(onUndo).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('ignores Space and Enter while the skip dialog is open', () => {
    const { onAttempt, onSkip } = view();
    fireEvent.click(button('Pomiń zakończenie (✗)'));
    expect(screen.getByRole('dialog', { name: 'Pominąć zakończenie 121?' })).toBeTruthy();
    press(' ');
    press('Enter');
    expect(onAttempt).not.toHaveBeenCalled();
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('skips only after Pomiń zakończenie in the dialog', () => {
    const { onSkip } = view(withAttempts(4));
    fireEvent.click(button('Pomiń zakończenie (✗)'));
    expect(onSkip).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Pominąć zakończenie 121?' });
    expect(within(dialog).getByText('Celina pomija to zakończenie. W tabeli dostanie ono ✗ z liczbą nieudanych podejść (4).')).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Anuluj' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pomiń zakończenie' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes the dialog when another device moves the game to the next checkout', () => {
    const { rerender, onSkip } = view();
    fireEvent.click(button('Pomiń zakończenie (✗)'));
    rerender({ state: finisherPractice(fourPlayers({ targetIndex: 2, currentAttempts: 0 }), { currentPlayerId: 'p3', eventSeq: 21 }) });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onSkip).not.toHaveBeenCalled();
  });

  it('sends Cofnij once there is something to undo', () => {
    const { rerender, onUndo } = view(finisherPractice());
    expect(button('Cofnij').hasAttribute('disabled')).toBe(true);
    rerender({ state: playing });
    fireEvent.click(button('Cofnij'));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('blocks the results without a connection and says so', () => {
    const { onAttempt } = view(playing, { connection: 'closed' });
    expect(screen.getByRole('alert').textContent).toContain('Brak połączenia');
    expect(button('Udało się 121').hasAttribute('disabled')).toBe(true);
    press('Enter');
    expect(onAttempt).not.toHaveBeenCalled();
  });
});

describe('FinisherGameView reorder', () => {
  // Zakończenie 121: rzuca Bartek, a Celina, Damian, 87 i 170 jeszcze się nie zaczęły.
  const started = finisherPractice(
    fourPlayers({
      players: [
        { playerId: 'p1', results: [closed(3), closed(1)] },
        { playerId: 'p2', results: [closed(4)] },
        { playerId: 'p3', results: [closed(2)] },
        { playerId: 'p4', results: [closed(1)] },
      ],
      movablePlayers: [false, false, true, true],
      movableTargets: [false, false, true, true],
    }),
    { currentPlayerId: 'p2', eventSeq: 20 },
  );

  it('disables Zmień kolejność with a hint when nothing can move', () => {
    view();
    const toggle = button('Zmień kolejność');
    const hint = screen.getByText('Nie ma czego przesunąć. Gracze i zakończenia, które już się zaczęły, zostają na miejscu.');
    expect(toggle.hasAttribute('disabled')).toBe(true);
    expect(toggle.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('sends the full new list of players and of checkouts', () => {
    const { onReorder } = view(started);
    fireEvent.click(button('Zmień kolejność'));
    fireEvent.click(button('Przesuń w dół: Celina'));
    fireEvent.click(button('Przesuń 170 w lewo'));
    expect(onReorder).toHaveBeenNthCalledWith(1, { playerIds: ['p1', 'p2', 'p4', 'p3'] });
    expect(onReorder).toHaveBeenNthCalledWith(2, { targets: [40, 121, 170, 87] });
  });

  it('blocks the results, Space and Enter until Gotowe and keeps Cofnij', () => {
    const { onAttempt, onUndo } = view(started);
    fireEvent.click(button('Zmień kolejność'));
    expect(screen.getByText('„Nie udało się” i „Udało się” są wyłączone do „Gotowe”.')).toBeTruthy();
    expect(button('Nie udało się').hasAttribute('disabled')).toBe(true);
    expect(button('Udało się 121').hasAttribute('disabled')).toBe(true);
    press(' ');
    press('Enter');
    expect(onAttempt).not.toHaveBeenCalled();
    fireEvent.click(button('Cofnij'));
    expect(onUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(button('Gotowe'));
    press('Enter');
    expect(onAttempt).toHaveBeenCalledWith(true);
  });

  it('moves focus with a moved checkout', () => {
    const { rerender } = view(started);
    fireEvent.click(button('Zmień kolejność'));
    fireEvent.click(button('Przesuń 87 w prawo'));
    const session = started.finisher;
    if (!session) {
      throw new Error('no session');
    }
    rerender({ state: { ...started, eventSeq: 21, finisher: { ...session, targets: [40, 121, 170, 87] } } });
    expect(document.activeElement).toBe(button('Przesuń 87 w lewo'));
  });
});
