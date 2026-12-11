import type { SpectatorMatch } from '@autoscore/schema';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPECTATOR_MATCH_POLL_MS } from '../api/use-public-poll';
import { legTurn, player, publicMatch, snapshot, summary, summaryPlayer } from '../test/snapshots';
import { SpectatorMatchScreen } from './SpectatorMatchScreen';

const audio = vi.hoisted(() => ({ announce: vi.fn(), stop: vi.fn(), created: 0 }));

vi.mock('@autoscore/audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@autoscore/audio')>()),
  createAnnouncer: () => {
    audio.created++;
    return { handle: vi.fn(), announce: audio.announce, stop: audio.stop };
  },
}));

// Bez prawdziwych nagrań: jsdom nie ładuje plików audio.
vi.mock('../audio/recorded-speaker', () => ({
  createRecordedSpeaker: () => ({ speak: vi.fn(), cancel: vi.fn(), preload: vi.fn(), setVoice: vi.fn() }),
}));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const T20 = { segment: 20, multiplier: 3 } as const;
const S5 = { segment: 5, multiplier: 1 } as const;
const D16 = { segment: 16, multiplier: 2 } as const;
const MISS = { segment: 0, multiplier: 0 } as const;

// Leg 1 wygrała Anna zamknięciem D16. W legu 2 Bartek ma bust, a Anna rzuciła dwie rzutki otwartej tury.
function liveMatch(overrides: Partial<SpectatorMatch> = {}): SpectatorMatch {
  return {
    type: 'match',
    tournamentLabel: null,
    match: publicMatch(
      snapshot({
        id: 'm1',
        startingScore: 301,
        legsToWin: 2,
        currentPlayerId: 'p1',
        players: [player('p1', 'Anna', { legsWon: 1, remaining: 241 }), player('p2', 'Bartek', { legsWon: 0, remaining: 121 })],
      }),
    ),
    placements: [],
    legIndex: 1,
    currentDarts: [T20, S5],
    legs: [
      {
        legIndex: 0,
        winnerId: 'p1',
        turns: [
          legTurn('p1', { turnIndex: 0, darts: [T20, T20, T20], points: 180, remainingAfter: 121 }),
          legTurn('p2', { turnIndex: 1, darts: [MISS, MISS, MISS], points: 0, remainingAfter: 301 }),
          legTurn('p1', { turnIndex: 2, darts: [T20, { segment: 17, multiplier: 3 }, D16], points: 143, remainingAfter: 0 }),
        ],
      },
      {
        legIndex: 1,
        winnerId: null,
        turns: [
          legTurn('p2', { turnIndex: 0, darts: [T20, T20, T20], points: 180, remainingAfter: 121 }),
          legTurn('p1', { turnIndex: 1, darts: [T20, MISS, MISS], points: 60, remainingAfter: 241 }),
          legTurn('p2', { turnIndex: 2, darts: [T20, T20], points: 0, remainingAfter: 121, bust: true }),
        ],
      },
    ],
    summary: summary({
      matchId: 'm1',
      players: [
        summaryPlayer('p1', { average: 76.5, dartsThrown: 9, highestCheckout: 143 }),
        summaryPlayer('p2', { average: 60, dartsThrown: 8 }),
      ],
    }),
    ...overrides,
  };
}

let requests: { url: string; init: RequestInit | undefined }[];
let reply: () => Response;

beforeEach(() => {
  localStorage.clear();
  audio.announce.mockClear();
  audio.stop.mockClear();
  audio.created = 0;
  requests = [];
  reply = () => json(200, liveMatch());
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      requests.push({ url, init });
      return Promise.resolve(reply());
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderPage(): Promise<void> {
  render(<SpectatorMatchScreen matchId="m1" />);
  await screen.findByRole('heading', { level: 1 });
}

describe('SpectatorMatchScreen', () => {
  it('shows the board with the open turn of the player throwing now', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Anna kontra Bartek');
    expect(screen.getByText('Mecz 1v1 · 301 · double-out · best of 3')).toBeTruthy();
    expect(screen.getByText('Na żywo')).toBeTruthy();
    const throwing = screen.getAllByText('rzuca')[0]!.closest('li')!;
    expect(within(throwing).getByText('Anna')).toBeTruthy();
    expect(within(throwing).getByText('241')).toBeTruthy();
    expect(throwing.textContent).toContain('legi 1');
    const waiting = screen.getAllByText('czeka')[0]!.closest('li')!;
    expect(within(waiting).getByText('Bartek')).toBeTruthy();
    const turn = screen.getByRole('region', { name: 'Bieżąca tura' });
    expect(within(turn).getByText('Anna · rzutka 3 z 3')).toBeTruthy();
    expect(within(turn).getByText('Suma 65')).toBeTruthy();
    expect(
      within(turn)
        .getAllByRole('listitem')
        .map((slot) => slot.textContent),
    ).toEqual(['T20', 'S5', 'teraz']);
    expect(within(turn).getByText('Zostało 241')).toBeTruthy();
    expect(requests[0]?.url).toBe('/api/public/live/m1');
  });

  it('suggests the checkout route when the player throwing can finish', async () => {
    reply = () =>
      json(
        200,
        liveMatch({
          match: publicMatch(
            snapshot({
              id: 'm1',
              startingScore: 301,
              legsToWin: 2,
              currentPlayerId: 'p1',
              players: [player('p1', 'Anna', { legsWon: 1, remaining: 8 }), player('p2', 'Bartek', { legsWon: 0, remaining: 121 })],
            }),
          ),
          currentDarts: [{ segment: 8, multiplier: 1 }],
        }),
      );
    await renderPage();
    const turn = screen.getByRole('region', { name: 'Bieżąca tura' });
    expect(within(turn).getByText('Anna · rzutka 2 z 3')).toBeTruthy();
    expect(within(turn).getByText('Zostało 8 · zamknięcie: D4')).toBeTruthy();
  });

  it('shows who threw what in the current leg, oldest round first, with the bust and the open turn last', async () => {
    await renderPage();
    const table = screen.getByRole('table', { name: 'Kto co rzucił' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('rowheader').textContent)).toEqual(['kolejka 11', 'kolejka 22']);
    expect(rows[0]?.textContent).toContain('T20 · Miss · Miss');
    expect(rows[0]?.textContent).toContain('zostaje 241');
    expect(rows[0]?.textContent).toContain('180');
    expect(rows[1]?.textContent).toContain('T20 · S5 · …');
    expect(rows[1]?.textContent).toContain('w trakcie');
    expect(rows[1]?.textContent).toContain('Bust');
    expect(screen.getByRole('button', { name: 'Leg 2 · teraz' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('marks the waiting player in the open round', async () => {
    reply = () =>
      json(
        200,
        liveMatch({
          legs: [liveMatch().legs[0]!, { legIndex: 1, winnerId: null, turns: [] }],
          currentDarts: [T20],
        }),
      );
    await renderPage();
    const table = screen.getByRole('table', { name: 'Kto co rzucił' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain('w trakcie');
    expect(within(rows[0]!).getByText('czeka')).toBeTruthy();
  });

  it('switches to a finished leg and marks its checkout', async () => {
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Leg 1 · Anna D16' }));
    expect(screen.getByRole('button', { name: 'Leg 1 · Anna D16' }).getAttribute('aria-pressed')).toBe('true');
    const table = screen.getByRole('table', { name: 'Kto co rzucił' });
    expect(within(table).getByText('zamknięcie')).toBeTruthy();
    expect(within(table).queryByText('w trakcie')).toBeNull();
    expect(within(table).getByText('T20 · T17 · D16')).toBeTruthy();
    expect(screen.getByRole('img', { name: /Wykres pozostałego wyniku w legu 1: Anna z 301 do 0, Bartek z 301 do 301/ })).toBeTruthy();
  });

  it('shows the match stats of every player', async () => {
    await renderPage();
    const table = screen.getByRole('table', { name: 'Statystyki meczu' });
    const row = (name: string) => within(table).getByRole('rowheader', { name }).closest('tr')?.textContent;
    expect(row('Średnia (3 rzutki)')).toBe('Średnia (3 rzutki)76,5060,00');
    expect(row('Rzutki')).toBe('Rzutki98');
    expect(row('Najwyższa tura')).toBe('Najwyższa tura180180');
    expect(row('Najwyższe zamknięcie')).toBe('Najwyższe zamknięcie143—');
    expect(row('180 · 140+ · 100+')).toBe('180 · 140+ · 100+0 · 0 · 00 · 0 · 0');
    expect(screen.getByText('Z zamkniętych tur całego meczu · odświeża się co 3 s')).toBeTruthy();
  });

  it('shows the winner banner after the last dart', async () => {
    reply = () =>
      json(
        200,
        liveMatch({
          match: publicMatch(
            snapshot({
              id: 'm1',
              status: 'finished',
              finished: true,
              legsToWin: 2,
              currentPlayerId: null,
              winnerId: 'p1',
              players: [player('p1', 'Anna', { legsWon: 2, remaining: 0 }), player('p2', 'Bartek', { legsWon: 0, remaining: 121 })],
            }),
          ),
          currentDarts: [],
        }),
      );
    await renderPage();
    expect(screen.getByRole('status').textContent).toBe('Wygrywa Anna');
    expect(screen.queryByText('rzuca')).toBeNull();
    expect(screen.getByText('Koniec')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Bieżąca tura' })).toBeNull();
  });

  it('says the match is gone on 404 and links back to the list', async () => {
    reply = () => json(404, { error: 'not_found', message: 'Not found' });
    render(<SpectatorMatchScreen matchId="m1" />);
    expect(await screen.findByText('Ten mecz już się skończył albo nie istnieje.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Wszystkie mecze/ }).getAttribute('href')).toBe('#/spectator');
  });

  describe('voice', () => {
    const nextTurn = () =>
      liveMatch({
        legs: [
          liveMatch().legs[0]!,
          {
            legIndex: 1,
            winnerId: null,
            turns: [
              ...liveMatch().legs[1]!.turns,
              legTurn('p1', { turnIndex: 3, darts: [T20, T20, S5], points: 125, remainingAfter: 116 }),
            ],
          },
        ],
      });

    async function poll(): Promise<void> {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(SPECTATOR_MATCH_POLL_MS);
      });
    }

    it('is off by default and does not load the announcer', async () => {
      await renderPage();
      const toggle = screen.getAllByRole('button', { name: 'Głos' })[0]!;
      expect(toggle.getAttribute('aria-pressed')).toBe('false');
      expect(toggle.textContent).toContain('Włącz głos');
      expect(audio.created).toBe(0);
    });

    it('reads a turn thrown after switching it on, and remembers the choice', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      await renderPage();
      fireEvent.click(screen.getAllByRole('button', { name: 'Głos' })[0]!);
      expect(localStorage.getItem('autoscore.spectatorVoice')).toBe('on');
      expect(screen.getAllByRole('button', { name: 'Głos' })[0]!.getAttribute('aria-pressed')).toBe('true');
      expect(audio.created).toBe(1);
      expect(audio.announce).not.toHaveBeenCalled();
      reply = () => json(200, nextTurn());
      await poll();
      expect(audio.announce).toHaveBeenCalledTimes(1);
      expect(audio.announce.mock.calls[0]?.[0]).toEqual([
        { type: 'turn_completed', playerId: 'p1', legIndex: 1, turnIndex: 3, darts: [T20, T20, S5], total: 125, remaining: 116 },
      ]);
      await poll();
      expect(audio.announce).toHaveBeenCalledTimes(1);
    });

    it('stays silent while off, and switching off stops the announcer', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      localStorage.setItem('autoscore.spectatorVoice', 'on');
      await renderPage();
      fireEvent.click(screen.getAllByRole('button', { name: 'Głos' })[0]!);
      expect(localStorage.getItem('autoscore.spectatorVoice')).toBe('off');
      expect(audio.stop).toHaveBeenCalled();
      reply = () => json(200, nextTurn());
      await poll();
      expect(audio.announce).not.toHaveBeenCalled();
    });

    it('hides the switch after the match ends', async () => {
      reply = () => json(200, liveMatch({ match: { ...liveMatch().match, status: 'finished', winnerId: 'p1', currentPlayerId: null } }));
      await renderPage();
      expect(screen.queryByRole('button', { name: 'Głos' })).toBeNull();
    });
  });

  it('polls every 3 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await renderPage();
    expect(requests).toHaveLength(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPECTATOR_MATCH_POLL_MS);
    });
    expect(requests).toHaveLength(2);
  });
});
