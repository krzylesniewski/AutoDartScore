import type { SpectatorListItem } from '@autoscore/schema';
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SPECTATOR_LIST_POLL_MS } from '../api/use-public-poll';
import { SpectatorScreen } from './SpectatorScreen';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function item(overrides: Partial<SpectatorListItem> = {}): SpectatorListItem {
  return {
    id: 'm1',
    type: 'match',
    startingScore: 501,
    legsToWin: 2,
    startedAt: '2026-12-08T18:06:00.000Z',
    lastActivityAt: '2026-12-08T18:10:00.000Z',
    currentPlayerId: 'p2',
    legIndex: 1,
    tournamentLabel: null,
    players: [
      { id: 'p1', name: 'Anna', avatar: '🎯', color: 1, legsWon: 1, remaining: 121 },
      { id: 'p2', name: 'Bartek', avatar: null, color: 7, legsWon: 0, remaining: 340 },
    ],
    placements: [],
    ...overrides,
  };
}

let requests: { url: string; init: RequestInit | undefined }[];
let reply: () => Response;

beforeEach(() => {
  requests = [];
  reply = () => json(200, { matches: [item()] });
  localStorage.setItem('autoscore.token', 'organizer-token');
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
  localStorage.clear();
});

describe('SpectatorScreen', () => {
  it('lists games in progress with the player throwing now, remaining scores and legs, without a token', async () => {
    render(<SpectatorScreen />);
    const link = await screen.findByRole('link', { name: /Anna/ });
    expect(link.getAttribute('href')).toBe('#/spectator/m1');
    expect(within(link).getByText('Mecz 1v1 · 501 · bo3')).toBeTruthy();
    expect(within(link).getByText('Leg 2')).toBeTruthy();
    expect(within(link).getByText('rzuca teraz · legi 0').closest('li')?.textContent).toContain('Bartek');
    expect(within(link).getByText('legi 1').closest('li')?.textContent).toContain('Anna');
    expect(within(link).getByText('121')).toBeTruthy();
    expect(within(link).getByText(/^Od \d\d:\d\d · ostatni rzut /)).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Na żywo');
    expect(screen.getByText('1 gra w trakcie · odświeża się samo')).toBeTruthy();
    expect(screen.getByText('Kibic')).toBeTruthy();
    expect(screen.queryByText('podgląd publiczny')).toBeNull();
    expect(requests[0]?.url).toBe('/api/public/live');
    expect(new Headers(requests[0]?.init?.headers).get('authorization')).toBeNull();
  });

  it('shows casual play with places and the tournament label', async () => {
    reply = () =>
      json(200, {
        matches: [
          item({
            type: 'casual',
            legsToWin: null,
            startedAt: null,
            players: [
              { id: 'p1', name: 'Anna', avatar: null, color: 1, legsWon: null, remaining: 0 },
              { id: 'p2', name: 'Bartek', avatar: null, color: 7, legsWon: null, remaining: 80 },
              { id: 'p3', name: 'Celina', avatar: null, color: 3, legsWon: null, remaining: 40 },
            ],
            placements: [{ playerId: 'p1', place: 1 }],
          }),
          item({ id: 'm2', tournamentLabel: 'Finał' }),
        ],
      });
    render(<SpectatorScreen />);
    const links = await screen.findAllByRole('link');
    expect(within(links[0]!).getByText('Zabawa · 501 · 3 graczy')).toBeTruthy();
    expect(within(links[0]!).queryByText(/^Leg/)).toBeNull();
    expect(within(links[0]!).getByText('1. miejsce').closest('li')?.textContent).toContain('Anna');
    expect(within(links[0]!).getByText('Czeka na pierwszą rzutkę')).toBeTruthy();
    expect(within(links[1]!).getByText('Finał · 501 · bo3')).toBeTruthy();
    expect(screen.getByText('2 gry w trakcie · odświeża się samo')).toBeTruthy();
  });

  it('says right after a throw that the last one was a moment ago', async () => {
    reply = () => json(200, { matches: [item({ lastActivityAt: new Date().toISOString() })] });
    render(<SpectatorScreen />);
    const link = await screen.findByRole('link', { name: /Anna/ });
    expect(within(link).getByText(/ostatni rzut przed chwilą$/)).toBeTruthy();
  });

  it('counts the minutes since the last throw', async () => {
    reply = () => json(200, { matches: [item({ lastActivityAt: new Date(Date.now() - 7 * 60_000 - 1000).toISOString() })] });
    render(<SpectatorScreen />);
    const link = await screen.findByRole('link', { name: /Anna/ });
    expect(within(link).getByText(/ostatni rzut 7 min temu$/)).toBeTruthy();
  });

  it('says nobody plays and picks up a new game on the next poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    reply = () => json(200, { matches: [] });
    render(<SpectatorScreen />);
    expect(await screen.findByText('Teraz nikt nie gra')).toBeTruthy();
    expect(screen.getByText(/Nie trzeba odświeżać strony/)).toBeTruthy();
    reply = () => json(200, { matches: [item()] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SPECTATOR_LIST_POLL_MS);
    });
    expect(screen.getByRole('link', { name: /Anna/ })).toBeTruthy();
    expect(screen.queryByText('Teraz nikt nie gra')).toBeNull();
  });

  it('shows an error when the list cannot be loaded', async () => {
    reply = () => json(500, { error: 'internal', message: 'x' });
    render(<SpectatorScreen />);
    expect(await screen.findByText('Nie udało się pobrać listy gier.')).toBeTruthy();
  });
});
