import type { FinisherResult, FinisherStanding, MatchSnapshot } from '@autoscore/schema';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finisherPractice, finisherSession, player } from '../test/snapshots';
import { FinisherEndView, type FinisherEndViewProps } from './FinisherEndView';

const TARGETS = [121, 40, 87, 170];
const NAMES = ['Marek', 'Tomek', 'Ola'];
const REMATCH = 'Jeszcze raz: te same zakończenia';

function closed(...attempts: number[]): FinisherResult[] {
  return attempts.map((count) => ({ closed: true, attempts: count }));
}

function standing(playerId: string, place: number, targetsClosed: number, attempts: number): FinisherStanding {
  return { playerId, place, targetsClosed, attempts };
}

function finished(results: FinisherResult[][], ranking: FinisherStanding[]): MatchSnapshot {
  const session = finisherSession({
    targets: TARGETS,
    targetIndex: TARGETS.length - 1,
    players: results.map((targets, index) => ({ playerId: `p${index + 1}`, results: targets })),
    ranking,
  });
  return finisherPractice(session, {
    id: 'm_42',
    players: results.map((_, index) => player(`p${index + 1}`, NAMES[index] ?? '', { remaining: null })),
    startedAt: '2026-10-21T18:00:00.000Z',
    finishedAt: '2026-10-21T18:12:34.000Z',
    editableUntil: '2026-10-21T18:17:34.000Z',
  });
}

// Marek 7 w komplecie, Ola 9, Tomek 8 z pominiętym 40. W 121 Marek i Ola mają po 1 podejściu.
const won = finished(
  [closed(1, 2, 2, 2), [...closed(2), { closed: false, attempts: 4 }, ...closed(1, 1)], closed(1, 3, 3, 2)],
  [standing('p1', 1, 4, 7), standing('p3', 2, 4, 9), standing('p2', 3, 3, 8)],
);

let calls: { url: string; body: unknown }[];
let respond: () => Promise<Response>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function view(state: MatchSnapshot = won, overrides: Partial<FinisherEndViewProps> = {}) {
  const props: FinisherEndViewProps = {
    state,
    busy: false,
    connectionLost: false,
    error: null,
    undoLocked: false,
    undoCountdown: '4:12',
    onUndo: vi.fn(),
    returnHref: '#/',
    ...overrides,
  };
  render(<FinisherEndView {...props} />);
  return props;
}

function cells(name: string): string[] {
  const row = within(screen.getByRole('table', { name: 'Wyniki gry' }))
    .getAllByRole('row')
    .find((candidate) => candidate.textContent.includes(name));
  if (!row) {
    throw new Error(`no row for ${name}`);
  }
  return within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

function tile(term: string): string {
  return screen.getByText(term).closest('dl')?.textContent?.slice(term.length) ?? '';
}

beforeEach(() => {
  calls = [];
  respond = () => Promise.resolve(json(201, finisherPractice(finisherSession(), { id: 'm_43' })));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined });
      return respond();
    }),
  );
});

afterEach(() => {
  window.location.hash = '';
  vi.unstubAllGlobals();
});

describe('FinisherEndView', () => {
  it('names the winner and the attempts on all checkouts', () => {
    view();
    expect(screen.getByText('Finisher · koniec gry')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Marek wygrywa' })).toBeTruthy();
    expect(screen.getByText('7 podejść na 4 zakończenia.')).toBeTruthy();
  });

  it('lists a column for every checkout and the players in ranking order', () => {
    view();
    const table = screen.getByRole('table', { name: 'Wyniki gry' });
    const texts = (role: 'columnheader' | 'rowheader') =>
      within(table)
        .getAllByRole(role)
        .map((header) => header.textContent);
    expect(texts('columnheader')).toEqual(['Miejsce', 'Gracz', '121', '40', '87', '170', 'Suma']);
    expect(texts('rowheader')).toEqual(['MMarek', 'OOla', 'TTomek']);
  });

  it('marks the fewest attempts of every checkout, also for two players with the same number', () => {
    view();
    const best = (attempts: number) => `${attempts} (najmniej podejść do zakończenia)`;
    expect(cells('Marek')).toEqual(['1.', best(1), best(2), '2', '2', '7']);
    expect(cells('Ola')).toEqual(['2.', best(1), '3', '3', '2', '9']);
  });

  it('shows a skipped checkout with the failed attempts and marks the sum', () => {
    view();
    const best = '1 (najmniej podejść do zakończenia)';
    expect(cells('Tomek')).toEqual(['3.', '2', '✗ (4)', best, best, '8 ✗']);
    expect(
      screen.getByText(
        'Ramka = najmniej podejść do danego zakończenia. ✗ = zakończenie pominięte (w nawiasie nieudane podejścia przed pominięciem). Gracz z ✗ jest za wszystkimi z kompletem zamknięć.',
      ),
    ).toBeTruthy();
  });

  it('shows the three tiles', () => {
    view();
    expect(tile('Najszybciej zamknięte')).toBe('Marek · 121 · 1 podejście');
    expect(tile('Najtrudniejsze zakończenie')).toBe('40 · średnio 3,0 podejścia');
    expect(tile('Razem podejść')).toBe('24Czas gry 12:34');
  });

  it('names a tie for first place', () => {
    view(
      finished(
        [closed(1, 2, 1, 2), closed(2, 1, 2, 1), closed(3, 3, 3, 3)],
        [standing('p1', 1, 4, 6), standing('p2', 1, 4, 6), standing('p3', 3, 4, 12)],
      ),
    );
    expect(screen.getByRole('heading', { name: 'Marek i Tomek ex aequo' })).toBeTruthy();
    expect(screen.getByText('Po 6 podejść na 4 zakończenia. Remis: wspólne 1. miejsce.')).toBeTruthy();
  });

  it('gives the name and the attempts for a single player', () => {
    view(finished([closed(1, 2, 2, 2)], [standing('p1', 1, 4, 7)]));
    expect(screen.getByRole('heading', { name: 'Marek: 7 podejść' })).toBeTruthy();
  });

  it('counts the closed checkouts and shows 7 ✗ when first place has a skip', () => {
    view(finished([[...closed(1, 1, 1), { closed: false, attempts: 4 }]], [standing('p1', 1, 3, 7)]));
    expect(screen.getByText('Zamknięte 3 z 4 zakończeń · 7 podejść.')).toBeTruthy();
    expect(screen.getByText('7 ✗')).toBeTruthy();
  });

  it('sends Cofnij with the countdown while the undo window is open', () => {
    const { onUndo } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij (4:12)' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('creates the same game again and opens it', async () => {
    view();
    fireEvent.click(screen.getByRole('button', { name: REMATCH }));
    await vi.waitFor(() => expect(window.location.hash).toBe('#/matches/m_43'));
    expect(calls).toEqual([
      {
        url: '/api/matches',
        body: { type: 'practice', practiceMode: 'finisher', playerIds: ['p1', 'p2', 'p3'], finisherTargets: TARGETS },
      },
    ]);
  });

  it('sends one request for a double click', async () => {
    let resolve: (response: Response) => void = () => undefined;
    respond = () => new Promise((done) => (resolve = done));
    view();
    const button = screen.getByRole('button', { name: REMATCH });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(calls).toHaveLength(1);
    expect(button.hasAttribute('disabled')).toBe(true);
    await act(async () => {
      resolve(json(201, finisherPractice(finisherSession(), { id: 'm_43' })));
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(window.location.hash).toBe('#/matches/m_43'));
    expect(calls).toHaveLength(1);
  });

  it('shows an alert and stays when the new game fails', async () => {
    respond = () => Promise.resolve(json(500, { error: 'internal_error', message: 'Internal error' }));
    view();
    fireEvent.click(screen.getByRole('button', { name: REMATCH }));
    expect((await screen.findByRole('alert')).textContent).toBe('Nie udało się utworzyć nowej gry');
    expect(window.location.hash).toBe('');
    expect(screen.getByRole('button', { name: REMATCH }).hasAttribute('disabled')).toBe(false);
  });
});
