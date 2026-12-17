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
    onReorder: vi.fn(),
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
    expect(onDart).toHaveBeenNthCalledWith(1, false, false);
    expect(onDart).toHaveBeenNthCalledWith(2, true, false);
  });

  it('sends a miss and a hit from the buttons', () => {
    const { onDart } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Pudło' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trafione D6' }));
    expect(onDart).toHaveBeenNthCalledWith(1, false, false);
    expect(onDart).toHaveBeenNthCalledWith(2, true, false);
  });

  it('sends one triple miss from the button and on T', () => {
    const { onDart } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Potrójne pudło' }));
    press('t');
    expect(onDart).toHaveBeenCalledTimes(2);
    expect(onDart).toHaveBeenNthCalledWith(1, false, true);
    expect(onDart).toHaveBeenNthCalledWith(2, false, true);
  });

  it('ignores Space, Enter, T and clicks while busy', () => {
    const { onDart, onUndo } = view(playing, { busy: true });
    press(' ');
    press('Enter');
    press('t');
    fireEvent.click(screen.getByRole('button', { name: 'Pudło' }));
    fireEvent.click(screen.getByRole('button', { name: 'Potrójne pudło' }));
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

// Pole D6: Anna trafiła, Bartek rzuca po dwóch pudłach. Celina i Damian oraz pola D11 i Bull jeszcze się nie zaczęły.
function startedSession(overrides: Partial<SniperSession> = {}): SniperSession {
  return sniperSession({
    targets: [D20, D6, D11, BULL],
    targetIndex: 1,
    currentDarts: 2,
    players: [
      { playerId: 'p1', results: [hit(12), hit(3)] },
      { playerId: 'p2', results: [hit(4)] },
      { playerId: 'p3', results: [hit(2)] },
      { playerId: 'p4', results: [hit(1)] },
    ],
    movablePlayers: [false, false, true, true],
    movableTargets: [false, false, true, true],
    ...overrides,
  });
}

const started = sniperPractice(startedSession(), { currentPlayerId: 'p2', eventSeq: 20 });

// Ta sama gra w nowej kolejności graczy. Imiona idą za graczami, a flagi zostają przy miejscach.
function withPlayers(ids: readonly string[], overrides: Partial<SniperSession> = {}): MatchSnapshot {
  const session = startedSession(overrides);
  return {
    ...started,
    eventSeq: started.eventSeq + 1,
    players: ids.flatMap((id) => started.players.filter((player) => player.id === id)),
    sniper: { ...session, players: ids.flatMap((id) => session.players.filter((progress) => progress.playerId === id)) },
  };
}

function arrow(name: string): HTMLElement | null {
  return screen.queryByRole('button', { name });
}

function chip(label: string): HTMLElement {
  const found = within(screen.getByRole('list', { name: 'Pola' }))
    .getAllByRole('listitem')
    .find((item) => item.textContent.includes(label));
  if (!found) {
    throw new Error(`no chip for ${label}`);
  }
  return found;
}

function startEditing(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Zmień kolejność' }));
}

describe('SniperGameView reorder', () => {
  it('disables Zmień kolejność with a hint when nothing can move', () => {
    view();
    const toggle = screen.getByRole('button', { name: 'Zmień kolejność' });
    const hint = screen.getByText('Nie ma czego przesunąć. Gracze i pola, które już się zaczęły, zostają na miejscu.');
    expect(toggle.hasAttribute('disabled')).toBe(true);
    expect(toggle.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('disables Zmień kolejność without the hint when disconnected', () => {
    view(started, { connection: 'closed' });
    expect(screen.getByRole('button', { name: 'Zmień kolejność' }).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByText(/Nie ma czego przesunąć/)).toBeNull();
  });

  it('shows arrows only in the edit mode and only for players and fields that have not started', () => {
    view(started);
    expect(arrow('Przesuń w dół: Celina')).toBeNull();
    expect(arrow('Przesuń D11 w lewo')).toBeNull();
    expect(chip('D20').textContent).toBe('D20zrobione');
    startEditing();
    expect(screen.getByRole('button', { name: 'Gotowe' })).toBeTruthy();
    expect(screen.getByText('Pudła i Trafione są wyłączone do „Gotowe”.')).toBeTruthy();
    for (const name of ['Celina', 'Damian']) {
      expect(arrow(`Przesuń w górę: ${name}`)).toBeTruthy();
      expect(arrow(`Przesuń w dół: ${name}`)).toBeTruthy();
    }
    for (const name of ['Anna', 'Bartek']) {
      expect(arrow(`Przesuń w górę: ${name}`)).toBeNull();
      expect(arrow(`Przesuń w dół: ${name}`)).toBeNull();
    }
    expect(queueRow('Bartek').textContent).toContain('rzuca · 2 rzutki, bez trafienia');
    for (const label of ['D11', 'Bull']) {
      expect(arrow(`Przesuń ${label} w lewo`)).toBeTruthy();
      expect(arrow(`Przesuń ${label} w prawo`)).toBeTruthy();
    }
    expect(arrow('Przesuń D20 w lewo')).toBeNull();
    expect(arrow('Przesuń D6 w prawo')).toBeNull();
    expect(chip('D20').textContent).toBe('D20rozegrane');
    expect(chip('D6').textContent).toBe('D6zaczęte');
    expect(chip('D11').textContent).toContain('następne');
    fireEvent.click(screen.getByRole('button', { name: 'Gotowe' }));
    expect(arrow('Przesuń w dół: Celina')).toBeNull();
    expect(chip('D6').textContent).toBe('D6teraz');
  });

  it('disables the outer arrows of the movable run', () => {
    view(started);
    startEditing();
    expect(arrow('Przesuń w górę: Celina')?.hasAttribute('disabled')).toBe(true);
    expect(arrow('Przesuń w dół: Celina')?.hasAttribute('disabled')).toBe(false);
    expect(arrow('Przesuń w górę: Damian')?.hasAttribute('disabled')).toBe(false);
    expect(arrow('Przesuń w dół: Damian')?.hasAttribute('disabled')).toBe(true);
    expect(arrow('Przesuń D11 w lewo')?.hasAttribute('disabled')).toBe(true);
    expect(arrow('Przesuń D11 w prawo')?.hasAttribute('disabled')).toBe(false);
    expect(arrow('Przesuń Bull w prawo')?.hasAttribute('disabled')).toBe(true);
  });

  it('sends the full new list of players and of fields', () => {
    const { onReorder } = view(started);
    startEditing();
    fireEvent.click(screen.getByRole('button', { name: 'Przesuń w dół: Celina' }));
    fireEvent.click(screen.getByRole('button', { name: 'Przesuń Bull w lewo' }));
    expect(onReorder).toHaveBeenNthCalledWith(1, { playerIds: ['p1', 'p2', 'p4', 'p3'] });
    expect(onReorder).toHaveBeenNthCalledWith(2, { targets: [D20, D6, BULL, D11] });
  });

  it('blocks Pudło, Trafione, Space and Enter in the edit mode and keeps Cofnij', () => {
    const { onDart, onUndo } = view(started);
    startEditing();
    expect(screen.getByRole('button', { name: 'Pudło' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Potrójne pudło' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Trafione D6' }).hasAttribute('disabled')).toBe(true);
    press(' ');
    press('Enter');
    press('t');
    expect(onDart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Gotowe' }));
    expect(screen.getByRole('button', { name: 'Pudło' }).hasAttribute('disabled')).toBe(false);
    press('Enter');
    expect(onDart).toHaveBeenCalledWith(true, false);
  });

  it('enables Cofnij for a reorder before the first dart', () => {
    const fresh = sniperPractice(sniperSession({ movablePlayers: [true, true], movableTargets: [true, true] }));
    const { rerender } = view(fresh);
    expect(screen.getByRole('button', { name: 'Cofnij' }).hasAttribute('disabled')).toBe(true);
    rerender({ state: { ...fresh, eventSeq: 1 } });
    expect(screen.getByRole('button', { name: 'Cofnij' }).hasAttribute('disabled')).toBe(false);
  });

  it('stays in the edit mode when nothing can move any more', () => {
    const { rerender } = view(started);
    startEditing();
    const locked = startedSession({ movablePlayers: [false, false, false, false], movableTargets: [false, false, false, false] });
    rerender({ state: { ...started, eventSeq: 21, awaitingReview: true, sniper: locked } });
    expect(arrow('Przesuń w dół: Celina')).toBeNull();
    expect(chip('D11').textContent).toContain('następne');
    expect(screen.getByRole('button', { name: 'Gotowe' }).hasAttribute('disabled')).toBe(false);
  });

  it('shows the error text', () => {
    view(started, { error: 'Nie udało się zmienić kolejności' });
    expect(screen.getByRole('alert').textContent).toContain('Nie udało się zmienić kolejności');
  });

  it('ignores arrow clicks while busy', () => {
    const { onReorder } = view(started, { busy: true });
    startEditing();
    const down = screen.getByRole('button', { name: 'Przesuń w dół: Celina' });
    expect(down.hasAttribute('disabled')).toBe(false);
    fireEvent.click(down);
    expect(onReorder).not.toHaveBeenCalled();
  });

  it('keeps focus on the arrow of the moved player in the same direction', () => {
    const { rerender } = view(started);
    startEditing();
    fireEvent.click(screen.getByRole('button', { name: 'Przesuń w górę: Damian' }));
    // Damian jest teraz trzeci, a drugi gracz w tym stanie też jeszcze nie rzucał, więc Damian może dalej iść w górę.
    rerender({ state: withPlayers(['p1', 'p2', 'p4', 'p3'], { movablePlayers: [false, true, true, true] }) });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Przesuń w górę: Damian' }));
  });

  it('moves focus to the other arrow when the same direction is now disabled', () => {
    const { rerender } = view(started);
    startEditing();
    fireEvent.click(screen.getByRole('button', { name: 'Przesuń w dół: Celina' }));
    rerender({ state: withPlayers(['p1', 'p2', 'p4', 'p3']) });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Przesuń w górę: Celina' }));
  });

  it('moves focus with a moved field', () => {
    const { rerender } = view(started);
    startEditing();
    fireEvent.click(screen.getByRole('button', { name: 'Przesuń D11 w prawo' }));
    rerender({ state: sniperPractice(startedSession({ targets: [D20, D6, BULL, D11] }), { currentPlayerId: 'p2', eventSeq: 21 }) });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Przesuń D11 w lewo' }));
  });

  it('leaves focus alone after an error and on a later snapshot', () => {
    const { rerender } = view(started);
    startEditing();
    const done = screen.getByRole('button', { name: 'Gotowe' });
    done.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Przesuń w dół: Celina' }));
    rerender({ error: 'Nie udało się zmienić kolejności' });
    rerender({ state: withPlayers(['p1', 'p2', 'p4', 'p3']), error: null });
    expect(document.activeElement).toBe(done);
  });
});
