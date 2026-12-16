import type { MatchSnapshot, SniperFieldResult, SniperStanding } from '@autoscore/schema';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { player, sniperPractice, sniperSession } from '../test/snapshots';
import { SniperEndView, type SniperEndViewProps } from './SniperEndView';

const D20 = { segment: 20, multiplier: 2 } as const;
const D6 = { segment: 6, multiplier: 2 } as const;
const D11 = { segment: 11, multiplier: 2 } as const;
const BULL = { segment: 25, multiplier: 2 } as const;
const TARGETS = [D20, D6, D11, BULL];
const NAMES = ['Marek', 'Tomek', 'Ola'];

function hits(...darts: number[]): SniperFieldResult[] {
  return darts.map((count) => ({ hit: true, darts: count }));
}

function finished(results: SniperFieldResult[][], ranking: SniperStanding[], overrides: Partial<MatchSnapshot> = {}): MatchSnapshot {
  const session = sniperSession({
    targets: TARGETS,
    targetIndex: TARGETS.length - 1,
    players: results.map((fields, index) => ({ playerId: `p${index + 1}`, results: fields })),
    ranking,
  });
  return sniperPractice(session, {
    id: 'm_42',
    players: results.map((_, index) => player(`p${index + 1}`, NAMES[index] ?? '', { remaining: null })),
    startedAt: '2026-10-21T18:00:00.000Z',
    finishedAt: '2026-10-21T18:12:34.000Z',
    editableUntil: '2026-10-21T18:17:34.000Z',
    ...overrides,
  });
}

function standing(playerId: string, place: number, targetsHit: number, darts: number): SniperStanding {
  return { playerId, place, targetsHit, darts };
}

// Marek 21 w komplecie, Ola 24, Tomek 45 z pominiętym D6. W D20 Marek i Ola mają po 1 rzutce.
const won = finished(
  [hits(1, 5, 6, 9), [{ hit: true, darts: 3 }, { hit: false, darts: 21 }, ...hits(10, 11)], hits(1, 8, 9, 6)],
  [standing('p1', 1, 4, 21), standing('p3', 2, 4, 24), standing('p2', 3, 3, 45)],
);

interface Call {
  readonly url: string;
  readonly body: unknown;
}

let calls: Call[];
let respond: () => Promise<Response>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function view(state: MatchSnapshot = won, overrides: Partial<SniperEndViewProps> = {}) {
  const props: SniperEndViewProps = {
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
  render(<SniperEndView {...props} />);
  return props;
}

function rows(): HTMLElement[] {
  return within(screen.getByRole('table', { name: 'Wyniki gry' }))
    .getAllByRole('row')
    .slice(1);
}

function cells(row: HTMLElement | undefined): string[] {
  if (!row) {
    throw new Error('no row');
  }
  return within(row)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
}

function tile(term: string): string {
  const label = screen.getByText(term);
  return label.closest('dl')?.textContent?.slice(term.length) ?? '';
}

beforeEach(() => {
  calls = [];
  respond = () => Promise.resolve(json(201, sniperPractice(sniperSession(), { id: 'm_43' })));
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

describe('SniperEndView', () => {
  it('names the winner and the darts on all fields', () => {
    view();
    expect(screen.getByText('Snajper · koniec gry')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Marek wygrywa' })).toBeTruthy();
    expect(screen.getByText('21 rzutek na 4 pola.')).toBeTruthy();
  });

  it('lists the players in ranking order with the fields and the sum', () => {
    view();
    const table = screen.getByRole('table', { name: 'Wyniki gry' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Miejsce', 'Gracz', 'D20', 'D6', 'D11', 'Bull', 'Suma']);
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((header) => header.textContent),
    ).toEqual(['MMarek', 'OOla', 'TTomek']);
    expect(cells(rows()[0])).toEqual([
      '1.',
      '1 (najmniej rzutek w polu)',
      '5 (najmniej rzutek w polu)',
      '6 (najmniej rzutek w polu)',
      '9',
      '21',
    ]);
    expect(cells(rows()[1])).toEqual(['2.', '1 (najmniej rzutek w polu)', '8', '9', '6 (najmniej rzutek w polu)', '24']);
  });

  it('frames the best result of every field, also for two players with the same best', () => {
    view();
    const framed = screen.getAllByText('(najmniej rzutek w polu)').map((label) => label.parentElement);
    expect(framed).toHaveLength(5);
    for (const element of framed) {
      expect(element?.className).toContain('outline-(--color-accent)');
      expect(element?.className).toContain('font-extrabold');
    }
  });

  it('shows a skipped field with the misses and marks the sum', () => {
    view();
    expect(cells(rows()[2])).toEqual(['3.', '3', '✗ (21)', '10', '11', '45 ✗']);
    expect(screen.getByText(/^Ramka = najmniej rzutek w danym polu\./)).toBeTruthy();
  });

  it('shows the three tiles', () => {
    view();
    expect(tile('Najszybciej trafione pole')).toBe('Marek · D20 · 1 rzutka');
    expect(tile('Najtrudniejsze pole')).toBe('D6 · średnio 11,3 rzutki');
    expect(tile('Razem rzutek')).toBe('90Czas gry 12:34');
  });

  it('shows a dash for the fastest field when nothing was hit', () => {
    const missed = finished(
      [
        [
          { hit: false, darts: 2 },
          { hit: false, darts: 0 },
          { hit: false, darts: 1 },
          { hit: false, darts: 3 },
        ],
      ],
      [standing('p1', 1, 0, 6)],
    );
    view(missed);
    expect(tile('Najszybciej trafione pole')).toBe('—');
    expect(tile('Najtrudniejsze pole')).toBe('Bull · średnio 3,0 rzutki');
  });

  it('names a tie for first place', () => {
    const tie = finished(
      [hits(6, 6, 6, 6), hits(3, 9, 6, 6), hits(9, 9, 6, 6)],
      [standing('p1', 1, 4, 24), standing('p2', 1, 4, 24), standing('p3', 3, 4, 30)],
      { winnerId: null },
    );
    view(tie);
    expect(screen.getByRole('heading', { name: 'Marek i Tomek ex aequo' })).toBeTruthy();
    expect(screen.getByText('Po 24 rzutki na 4 pola. Remis: wspólne 1. miejsce.')).toBeTruthy();
    expect(cells(rows()[1])[0]).toBe('1.');
  });

  it('names three players sharing first place', () => {
    const tie = finished(
      [hits(6, 6, 6, 6), hits(6, 6, 6, 6), hits(6, 6, 6, 6)],
      [standing('p1', 1, 4, 24), standing('p2', 1, 4, 24), standing('p3', 1, 4, 24)],
      { winnerId: null },
    );
    view(tie);
    expect(screen.getByRole('heading', { name: 'Marek, Tomek i Ola ex aequo' })).toBeTruthy();
  });

  it('gives the name and the darts for a single player', () => {
    view(finished([hits(4, 5, 6, 6)], [standing('p1', 1, 4, 21)], { winnerId: 'p1' }));
    expect(screen.getByRole('heading', { name: 'Marek: 21 rzutek' })).toBeTruthy();
    expect(screen.getByText('21 rzutek na 4 pola.')).toBeTruthy();
  });

  it('counts the hit fields when first place has a skipped field', () => {
    const skipped = finished([[...hits(4, 5, 6), { hit: false, darts: 15 }]], [standing('p1', 1, 3, 30)], { winnerId: 'p1' });
    view(skipped);
    expect(screen.getByText('Trafione 3 z 4 pól · 30 rzutek.')).toBeTruthy();
  });

  it('sends Cofnij with the countdown while the undo window is open', () => {
    const { onUndo } = view();
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij (4:12)' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('keeps the table, the tiles, Na start and Jeszcze raz after the lock', () => {
    view(won, { undoLocked: true, undoCountdown: null });
    expect(screen.queryByRole('button', { name: /^Cofnij/ })).toBeNull();
    expect(screen.getByText('Mecz zamknięty, nie można go już zmienić')).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Wyniki gry' })).toBeTruthy();
    expect(screen.getByText('Razem rzutek')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Na start' }).getAttribute('href')).toBe('#/');
    expect(screen.getByRole('button', { name: 'Jeszcze raz: te same pola' })).toBeTruthy();
  });

  it('links Zamknij to the return screen instead of Na start', () => {
    view(won, { returnHref: '#/history' });
    expect(screen.getByRole('link', { name: 'Zamknij' }).getAttribute('href')).toBe('#/history');
    expect(screen.queryByRole('link', { name: 'Na start' })).toBeNull();
  });

  it('creates the same game again and opens it', async () => {
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Jeszcze raz: te same pola' }));
    await vi.waitFor(() => expect(window.location.hash).toBe('#/matches/m_43'));
    expect(calls).toEqual([
      {
        url: '/api/matches',
        body: { type: 'practice', practiceMode: 'sniper', playerIds: ['p1', 'p2', 'p3'], sniperTargets: TARGETS },
      },
    ]);
  });

  it('sends one request for a second click while the first is pending', async () => {
    let resolve: (response: Response) => void = () => undefined;
    respond = () => new Promise((done) => (resolve = done));
    view();
    const button = screen.getByRole('button', { name: 'Jeszcze raz: te same pola' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(calls).toHaveLength(1);
    expect(button.hasAttribute('disabled')).toBe(true);
    await act(async () => {
      resolve(json(201, sniperPractice(sniperSession(), { id: 'm_43' })));
      await Promise.resolve();
    });
    await vi.waitFor(() => expect(window.location.hash).toBe('#/matches/m_43'));
    expect(calls).toHaveLength(1);
  });

  it('shows an alert and stays when the new game fails', async () => {
    respond = () => Promise.resolve(json(500, { error: 'internal_error', message: 'Internal error' }));
    view();
    fireEvent.click(screen.getByRole('button', { name: 'Jeszcze raz: te same pola' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Nie udało się utworzyć nowej gry');
    expect(window.location.hash).toBe('');
    expect(screen.getByRole('button', { name: 'Jeszcze raz: te same pola' }).hasAttribute('disabled')).toBe(false);
  });
});
