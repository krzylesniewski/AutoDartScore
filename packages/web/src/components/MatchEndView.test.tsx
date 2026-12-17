import '../theme.css';
import type { MatchSnapshot } from '@autoscore/schema';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatCountdown } from '../game/undo-window';
import { useUndoWindow } from '../game/use-undo-window';
import { pl } from '../i18n/pl';
import { casual, legProgress, legTurn, matchLeg, matchLegs, player, snapshot, summary, summaryPlayer } from '../test/snapshots';
import { LockIcon } from './icons';
import { MatchEndView, type MatchEndViewProps } from './MatchEndView';

interface Call {
  readonly url: string;
  readonly body: unknown;
}

let calls: Call[];
let respond: () => Promise<Response>;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const finished = snapshot({
  eventSeq: 9,
  finished: true,
  currentPlayerId: null,
  winnerId: 'p2',
  players: [player('p1', 'Anna', { legsWon: 1 }), player('p2', 'Bartek', { remaining: 0, legsWon: 2 })],
});

const current = summary({
  finished: true,
  eventSeq: 9,
  players: [
    summaryPlayer('p1', { dartsThrown: 30, average: 50, legsWon: 1 }),
    summaryPlayer('p2', { dartsThrown: 33, average: 60, legsWon: 2 }),
  ],
  legs: [{ legIndex: 0, winnerId: 'p1', checkout: 121, dartsThrown: 6, averages: [], durationMs: 252_000 }],
});

function view(overrides: Partial<MatchEndViewProps> = {}) {
  const props: MatchEndViewProps = {
    state: finished,
    summary: current,
    summaryError: false,
    error: null,
    connectionLost: false,
    busy: false,
    undoLocked: false,
    undoCountdown: null,
    onUndo: vi.fn(),
    voiceEnabled: true,
    onVoiceChange: vi.fn(),
    effectsEnabled: true,
    onEffectsChange: vi.fn(),
    returnHref: '#/',
    ...overrides,
  };
  render(<MatchEndView {...props} />);
  return props;
}

// Ekran z prawdziwym odliczaniem, tak jak składa go GameScreen.
function CountingView({ state }: { state: MatchSnapshot }) {
  const undo = useUndoWindow(state);
  return (
    <MatchEndView
      state={state}
      summary={current}
      summaryError={false}
      error={null}
      connectionLost={false}
      busy={false}
      undoLocked={undo.locked}
      undoCountdown={undo.secondsLeft === null ? null : formatCountdown(undo.secondsLeft)}
      onUndo={vi.fn()}
      voiceEnabled
      onVoiceChange={vi.fn()}
      effectsEnabled
      onEffectsChange={vi.fn()}
      returnHref="#/"
    />
  );
}

function lockPath(): string | null | undefined {
  const { container, unmount } = render(<LockIcon />);
  const d = container.querySelector('path')?.getAttribute('d');
  unmount();
  return d;
}

function undoButton(name: string | RegExp = /^Cofnij/): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function rematchButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: 'Rewanż' });
}

beforeEach(() => {
  calls = [];
  respond = () => Promise.resolve(json(201, snapshot({ id: 'm_43' })));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      return respond();
    }),
  );
});

afterEach(() => {
  window.location.hash = '';
  vi.unstubAllGlobals();
});

describe('MatchEndView', () => {
  it('shows the winner, the score, the setup, the legs and the comparison table', () => {
    view();
    expect(screen.getByText('Mecz zakończony')).toBeTruthy();
    expect(screen.getByText('Bartek wygrywa')).toBeTruthy();
    expect(screen.getByText('2 : 1')).toBeTruthy();
    expect(screen.getByText('501 · Double-out · Best of 3')).toBeTruthy();
    expect(screen.getByText('Leg 1')).toBeTruthy();
    expect(screen.getByText('Anna · 6 rzutek · zamknięcie 121')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Podsumowanie meczu' });
    const rowHeaders = within(table).getAllByRole('rowheader');
    expect(rowHeaders).toHaveLength(10);
    expect(rowHeaders.map((header) => header.textContent)).toContain('Wygrane legi');
    const columns = within(table).getAllByRole('columnheader');
    expect(columns).toEqual([
      within(table).getByRole('columnheader', { name: 'Bartek' }),
      within(table).getByRole('columnheader', { name: 'Anna' }),
    ]);
  });

  it('shows a first to 4 match as Do 4 legów in the setup line', () => {
    view({ state: { ...finished, legsToWin: 4 } });
    expect(screen.getByText('501 · Double-out · Do 4 legów')).toBeTruthy();
  });

  it('shows the achievement notices in a status region and keeps Cofnij working', () => {
    const props = view({
      achievements: [
        {
          playerName: 'Bartek',
          achievement: {
            type: 'achievement',
            matchId: 'm_1',
            eventSeq: 9,
            playerId: 'p2',
            kind: 'checkout_record',
            value: 121,
            previous: 100,
          },
        },
      ],
    });
    const status = screen.getByRole('status');
    expect(within(status).getByRole('list', { name: pl.achievements }).textContent).toBe('Bartek Rekord zamknięcia: 121 (było 100)');
    fireEvent.click(screen.getByRole('button', { name: pl.undo }));
    expect(props.onUndo).toHaveBeenCalledOnce();
  });

  it('keeps an empty status overlay without achievements', () => {
    view();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it("gives the avatars the players' own colors, not the list position", () => {
    const players = [
      player('p1', 'Anna', { legsWon: 1, avatar: '🦊', color: 12 }),
      player('p2', 'Bartek', { remaining: 0, legsWon: 2, avatar: '🎯', color: 7 }),
    ];
    view({ state: { ...finished, players } });
    const table = screen.getByRole('table', { name: 'Podsumowanie meczu' });
    // Stały kolor awatara gracza widać tylko w klasie tokenu. Anna stoi pierwsza, ale ma kolor 12.
    expect(within(table).getByText('🦊').className).toContain('bg-(--color-avatar-12)');
  });

  const times = { startedAt: '2026-10-21T18:00:00.000Z', finishedAt: '2026-10-21T19:03:05.000Z', pausedMs: 60_000 };

  it('shows Czas gry without the pauses in the winner card and only the settings in the setup line', () => {
    view({ state: { ...finished, ...times } });
    const card = screen.getByText('Bartek wygrywa').closest('section') as HTMLElement;
    expect(within(card).getByText('501 · Double-out · Best of 3')).toBeTruthy();
    expect(within(card).getByText('Czas gry')).toBeTruthy();
    expect(within(card).getByText('1:02:05')).toBeTruthy();
  });

  it.each([
    ['a start time', { startedAt: null }],
    ['a finish time', { finishedAt: null }],
  ])('shows no Czas gry without %s', (_name, missing) => {
    view({ state: { ...finished, ...times, ...missing } });
    expect(screen.getByText('501 · Double-out · Best of 3')).toBeTruthy();
    expect(screen.queryByText(/Czas gry/)).toBeNull();
  });

  it('shows the duration of each leg in its card', () => {
    const legs = [
      { legIndex: 0, winnerId: 'p1', checkout: 121, dartsThrown: 6, averages: [], durationMs: 252_900 },
      { legIndex: 1, winnerId: 'p2', checkout: 40, dartsThrown: 15, averages: [], durationMs: 61_000 },
    ];
    view({ summary: { ...current, legs } });
    const first = screen.getByText('Leg 1').closest('li') as HTMLElement;
    expect(within(first).getByText('4:12')).toBeTruthy();
    expect(within(first).getByText('Czas lega 4 min 12 s')).toBeTruthy();
    const second = screen.getByText('Leg 2').closest('li') as HTMLElement;
    expect(within(second).getByText('1:01')).toBeTruthy();
    expect(within(second).getByText('Czas lega 1 min 1 s')).toBeTruthy();
  });

  it('shows the checkout and the averages of each player in a leg card', () => {
    view({
      summary: {
        ...current,
        legs: [
          {
            legIndex: 0,
            winnerId: 'p1',
            checkout: 121,
            dartsThrown: 6,
            averages: [
              { playerId: 'p1', average: 74.2 },
              { playerId: 'p2', average: null },
            ],
            durationMs: 252_000,
          },
        ],
      },
    });
    const legList = screen.getByRole('list', { name: 'Legi' });
    expect(within(legList).getByText('Leg 1')).toBeTruthy();
    expect(within(legList).getByText('Anna · 6 rzutek · zamknięcie 121')).toBeTruthy();
    expect(within(legList).getByText('Anna 74,20 · Bartek —')).toBeTruthy();
  });

  it('shows no averages in a leg card without them', () => {
    view();
    const legList = screen.getByRole('list', { name: 'Legi' });
    expect(within(legList).queryByText(/\d\.\d{2}|—/)).toBeNull();
  });

  it('waits for a summary as new as the state and keeps the winner card', () => {
    view({ summary: { ...current, eventSeq: 8 } });
    expect(screen.getByText('Ładowanie…')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('Leg 1')).toBeNull();
    expect(screen.getByText('Bartek wygrywa')).toBeTruthy();
  });

  it('shows a failed summary and keeps the winner card', () => {
    view({ summary: null, summaryError: true });
    expect(screen.getByText('Nie udało się pobrać podsumowania')).toBeTruthy();
    expect(screen.getByText('Bartek wygrywa')).toBeTruthy();
  });

  it('links Zamknij, Zapisz i wyjdź and Nowy mecz to the start screen', () => {
    view();
    for (const name of ['Zamknij', 'Zapisz i wyjdź', 'Nowy mecz']) {
      expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('#/');
    }
  });

  it('links Zamknij and Zapisz i wyjdź to the return screen and keeps Nowy mecz on the start screen', () => {
    view({ returnHref: '#/history' });
    expect(screen.getByRole('link', { name: 'Zamknij' }).getAttribute('href')).toBe('#/history');
    expect(screen.getByRole('link', { name: 'Zapisz i wyjdź' }).getAttribute('href')).toBe('#/history');
    expect(screen.getByRole('link', { name: 'Nowy mecz' }).getAttribute('href')).toBe('#/');
  });

  it('creates a rematch with the same players and settings and opens it', async () => {
    view();
    fireEvent.click(rematchButton());
    await vi.waitFor(() => expect(window.location.hash).toBe('#/matches/m_43'));
    expect(calls).toEqual([{ url: '/api/matches', body: { type: 'match', playerIds: ['p1', 'p2'], startingScore: 501, bestOf: 3 } }]);
  });

  it('sends 701 and best of 5 for a match to three legs', async () => {
    const state: MatchSnapshot = { ...finished, startingScore: 701, legsToWin: 3 };
    view({ state });
    fireEvent.click(rematchButton());
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ type: 'match', playerIds: ['p1', 'p2'], startingScore: 701, bestOf: 5 });
  });

  it('sends one request for two quick clicks and stays disabled while it is pending', async () => {
    let resolve: (response: Response) => void = () => {};
    respond = () =>
      new Promise((done) => {
        resolve = done;
      });
    view();
    fireEvent.click(rematchButton());
    fireEvent.click(rematchButton());
    await vi.waitFor(() => expect(rematchButton().disabled).toBe(true));
    expect(calls).toHaveLength(1);
    resolve(json(201, snapshot({ id: 'm_43' })));
    await vi.waitFor(() => expect(window.location.hash).toBe('#/matches/m_43'));
    expect(calls).toHaveLength(1);
  });

  it('shows a failed rematch, keeps the hash and enables the button again', async () => {
    respond = () => Promise.resolve(json(500, { error: 'internal', message: 'boom' }));
    window.location.hash = '#/matches/m1';
    view();
    fireEvent.click(rematchButton());
    expect(await screen.findByText('Nie udało się utworzyć rewanżu')).toBeTruthy();
    expect((await screen.findByRole('alert')).textContent).toContain('Nie udało się utworzyć rewanżu');
    expect(window.location.hash).toBe('#/matches/m1');
    expect(rematchButton().disabled).toBe(false);
  });

  it('calls onUndo from Cofnij', () => {
    const props = view();
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij' }));
    expect(props.onUndo).toHaveBeenCalledTimes(1);
  });

  it('disables Cofnij while busy', () => {
    view({ busy: true });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cofnij' }).disabled).toBe(true);
  });

  it('counts down on Cofnij and then disables it with the lock notice', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-21T20:00:48.000Z'));
    try {
      render(<CountingView state={{ ...finished, finishedAt: '2026-10-21T20:00:00.000Z', editableUntil: '2026-10-21T20:05:00.000Z' }} />);
      const button = undoButton('Cofnij (4:12)');
      expect(button.disabled).toBe(false);
      expect(screen.queryByText('Mecz zamknięty, nie można go już zmienić')).toBeNull();

      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(undoButton('Cofnij (4:11)').disabled).toBe(false);

      act(() => {
        vi.advanceTimersByTime(251_000);
      });
      expect(undoButton('Cofnij').disabled).toBe(true);
      const notice = screen.getByText('Mecz zamknięty, nie można go już zmienić');
      expect(notice.querySelector('path')?.getAttribute('d')).toBe(lockPath());
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the lock notice once next to a locked Cofnij', () => {
    view({ undoLocked: true });
    expect(undoButton().disabled).toBe(true);
    expect(screen.getAllByText('Mecz zamknięty, nie można go już zmienić')).toHaveLength(1);
  });

  it('offers to save a guest but not a saved player', () => {
    view({
      state: {
        ...finished,
        players: [player('p1', 'Anna', { legsWon: 1, guest: true }), player('p2', 'Bartek', { remaining: 0, legsWon: 2 })],
      },
    });
    expect(screen.getByRole('button', { name: 'Zapisz gracza: Anna' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Zapisz gracza: Bartek' })).toBeNull();
  });

  it('shows the connection and error notices', () => {
    view({ connectionLost: true, error: 'Nie udało się cofnąć rzutki' });
    expect(screen.getByText('Brak połączenia z serwerem. Łączę ponownie…')).toBeTruthy();
    expect(screen.getByText('Nie udało się cofnąć rzutki')).toBeTruthy();
  });
});

describe('MatchEndView: score progress chart', () => {
  const withProgress = summary({ ...current, lastLegProgress: legProgress({ p1: [241, 181], p2: [281, 221] }, { legIndex: 2 }) });

  it('shows the chart of the last leg after the leg cards', () => {
    view({ summary: withProgress });
    const legs = screen.getByRole('list', { name: pl.legs });
    const chart = screen.getByRole('img', { name: /^Zejście z wyniku w legu 3/ });
    expect(screen.getByRole('heading', { name: 'Leg 3 · zejście z wyniku' })).toBeTruthy();
    expect(legs.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows no chart without the progress of the last leg', () => {
    view();
    expect(screen.queryByRole('img', { name: /^Zejście z wyniku/ })).toBeNull();
  });

  it('shows the turn table of the last leg next to the chart', () => {
    view({ summary: withProgress });
    expect(screen.getByRole('heading', { name: `Historia tur · Leg ${finished.legIndex + 1}` })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('lets the leg tabs switch the chart and the turn table', () => {
    const legs = matchLegs(
      [
        matchLeg({ legIndex: 0, winnerId: 'p1', checkout: 40, dartsThrown: 3, turns: [legTurn('p1')] }),
        matchLeg({ legIndex: 1, winnerId: 'p2', checkout: 40, dartsThrown: 3, turns: [legTurn('p2')] }),
      ],
      { matchId: finished.id, finished: true, eventSeq: finished.eventSeq },
    );
    view({ summary: withProgress, legs });
    expect(screen.getAllByRole('tab').map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    fireEvent.click(screen.getAllByRole('tab')[0] as HTMLElement);
    expect(screen.getByRole('heading', { name: 'Historia tur · Leg 1' })).toBeTruthy();
    expect(screen.getByRole('img', { name: /^Zejście z wyniku w legu 1/ })).toBeTruthy();
  });

  it('ignores a leg history older than the state', () => {
    const legs = matchLegs([matchLeg({ legIndex: 0, turns: [legTurn('p1')] }), matchLeg({ legIndex: 1, turns: [legTurn('p2')] })], {
      matchId: finished.id,
      eventSeq: finished.eventSeq - 1,
    });
    view({ summary: withProgress, legs });
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('img', { name: /^Zejście z wyniku w legu 3/ })).toBeTruthy();
  });

  it('shows no chart from a summary older than the state', () => {
    view({ summary: { ...withProgress, eventSeq: 8 } });
    expect(screen.queryByRole('img', { name: /^Zejście z wyniku/ })).toBeNull();
  });
});

// Tekst bez avatarów, bo ich inicjały są ukryte przed czytnikami ekranu.
function visibleText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
  return copy.textContent ?? '';
}

describe('MatchEndView: winner glow', () => {
  const players = [player('p1', 'Anna', { legsWon: 1, avatar: '🦊' }), player('p2', 'Bartek', { remaining: 0, legsWon: 2, avatar: '🎯' })];

  it('names only the winner in the winner card', () => {
    view({ state: { ...finished, players } });
    const card = screen.getByText('Mecz zakończony').closest('section') as HTMLElement;
    expect(within(card).getByText('Bartek wygrywa')).toBeTruthy();
    expect(within(card).queryByText('Anna wygrywa')).toBeNull();
  });
});

describe('MatchEndView: tournament match', () => {
  const inTournament = { ...finished, tournament: { id: 't1', name: 'Liga czwartkowa', fixtureId: 'g-7', label: 'Grupa, mecz 7' } };

  it('offers Wróć do turnieju instead of Rewanż', () => {
    view({ state: inTournament });
    const back = screen.getByRole('link', { name: 'Wróć do turnieju' });
    expect(back.getAttribute('href')).toBe('#/tournaments/t1');
    expect(screen.queryByRole('button', { name: 'Rewanż' })).toBeNull();
    expect(screen.getByRole('link', { name: /Zapisz i wyjdź/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Nowy mecz' })).toBeTruthy();
    expect(undoButton()).toBeTruthy();
  });

  it('keeps Wróć do turnieju on the tournament when the game was opened from the history', () => {
    view({ state: inTournament, returnHref: '#/history' });
    expect(screen.getByRole('link', { name: 'Wróć do turnieju' }).getAttribute('href')).toBe('#/tournaments/t1');
  });

  it('shows the fixture label with the setup next to the title', () => {
    view({ state: inTournament });
    expect(screen.getByText('Grupa, mecz 7 · 501 · Double-out · Best of 3')).toBeTruthy();
  });

  it('keeps Rewanż and no tournament link in a plain 1v1', () => {
    view();
    expect(rematchButton()).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Wróć do turnieju' })).toBeNull();
    expect(screen.queryByText(/Grupa, mecz/)).toBeNull();
  });
});

describe('MatchEndView: casual', () => {
  const finishedCasual = casual(['Anna', 'Bartek', 'Celina'], {
    eventSeq: 12,
    finished: true,
    currentPlayerId: null,
    players: [player('p1', 'Anna', { remaining: 0 }), player('p2', 'Bartek', { remaining: 40 }), player('p3', 'Celina', { remaining: 0 })],
    placements: [
      { playerId: 'p3', place: 1 },
      { playerId: 'p1', place: 2 },
      { playerId: 'p2', place: 3 },
    ],
    startedAt: '2026-10-21T18:00:00.000Z',
    finishedAt: '2026-10-21T18:12:30.000Z',
  });

  const casualSummary = summary({
    type: 'casual',
    finished: true,
    eventSeq: 12,
    players: [
      summaryPlayer('p1', { dartsThrown: 33, average: 44.27, highestCheckout: 16 }),
      summaryPlayer('p2', { dartsThrown: 36, average: 38.08, highestCheckout: null }),
      summaryPlayer('p3', { dartsThrown: 27, average: 55.67, highestCheckout: 40 }),
    ],
  });

  function casualView(overrides: Partial<MatchEndViewProps> = {}) {
    return view({ state: finishedCasual, summary: casualSummary, ...overrides });
  }

  function ranking(): HTMLElement {
    return screen.getByRole('region', { name: 'Zabawa zakończona · ranking miejsc' });
  }

  it('shows the first place with a trophy above the other places', () => {
    casualView();
    const card = ranking();
    expect(within(card).getByRole('heading', { name: 'Zabawa zakończona · ranking miejsc' })).toBeTruthy();
    const pill = within(card).getByText('1. miejsce');
    expect(pill.querySelector('svg')).not.toBeNull();
    const others = within(card).getByRole('list', { name: 'Pozostałe miejsca' });
    const first = within(card).getByText('Celina');
    expect(others.contains(first)).toBe(false);
    expect(first.compareDocumentPosition(others) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getByText('27 rzutek · zamknięcie 40 · śr. 55,67')).toBeTruthy();
  });

  it('lists the other places in order with their details and averages', () => {
    casualView();
    const items = within(screen.getByRole('list', { name: 'Pozostałe miejsca' })).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    const [second, third] = items as [HTMLElement, HTMLElement];
    expect(within(second).getByText('2.')).toBeTruthy();
    expect(within(second).getByText('Anna')).toBeTruthy();
    expect(within(second).getByText(/· zamknięcie 16$/)).toBeTruthy();
    expect(within(second).getByText('44,27')).toBeTruthy();
    expect(within(third).getByText('3.')).toBeTruthy();
    expect(within(third).getByText('Bartek')).toBeTruthy();
    expect(within(third).getByText(/· zostało 40$/)).toBeTruthy();
    expect(within(third).getByText('36 rzutek · zostało 40')).toBeTruthy();
  });

  it('shows Czas gry in the ranking card', () => {
    casualView();
    expect(within(ranking()).getByText('Czas gry')).toBeTruthy();
    expect(within(ranking()).getByText('12:30')).toBeTruthy();
  });

  it('shows the game type and setup in the header', () => {
    casualView();
    expect(within(screen.getByRole('banner')).getByText('Zabawa · 501 · Double-out')).toBeTruthy();
  });

  it('orders the table columns by place and leaves out Wygrane legi', () => {
    casualView();
    const table = screen.getByRole('table', { name: 'Podsumowanie meczu' });
    const columns = within(table).getAllByRole('columnheader');
    expect(columns.map(visibleText)).toEqual(['1.Celina', '2.Anna', '3.Bartek']);
    const rowHeaders = within(table)
      .getAllByRole('rowheader')
      .map((header) => header.textContent);
    expect(rowHeaders).toHaveLength(9);
    expect(rowHeaders).not.toContain('Wygrane legi');
  });

  it('shows the chart of the leg', () => {
    casualView({ summary: { ...casualSummary, lastLegProgress: legProgress({ p1: [241, 181], p2: [281, 221], p3: [261, 201] }) } });
    expect(screen.getByRole('img', { name: /^Zejście z wyniku w legu 1/ })).toBeTruthy();
  });

  it('offers Cofnij and Nowa gra but no Rewanż, Zapisz i wyjdź or Nowy mecz', () => {
    const props = casualView();
    expect(screen.queryByRole('button', { name: 'Rewanż' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Zapisz i wyjdź' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Nowy mecz' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Nowa gra' }).getAttribute('href')).toBe('#/');
    fireEvent.click(screen.getByRole('button', { name: 'Cofnij' }));
    expect(props.onUndo).toHaveBeenCalledOnce();
  });

  it('links Zamknij to the return screen and keeps Nowa gra on the start screen', () => {
    casualView({ returnHref: '#/history' });
    expect(screen.getByRole('link', { name: 'Zamknij' }).getAttribute('href')).toBe('#/history');
    expect(screen.getByRole('link', { name: 'Nowa gra' }).getAttribute('href')).toBe('#/');
  });

  it('shows the places without details while the summary is older than the state', () => {
    casualView({ summary: { ...casualSummary, eventSeq: 11 } });
    const items = within(screen.getByRole('list', { name: 'Pozostałe miejsca' })).getAllByRole('listitem');
    expect(items.map(visibleText)).toEqual(['2.Anna', '3.Bartek']);
    expect(screen.queryByText(/zamknięcie|zostało/)).toBeNull();
    expect(screen.getByText('Ładowanie…')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('offers to save a guest', () => {
    const players = finishedCasual.players.map((entry) => (entry.id === 'p2' ? { ...entry, guest: true } : entry));
    casualView({ state: { ...finishedCasual, players } });
    expect(screen.getByRole('button', { name: 'Zapisz gracza: Bartek' })).toBeTruthy();
  });
});
