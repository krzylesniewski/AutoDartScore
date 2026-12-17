import { render, screen } from '@testing-library/react';
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { UNAUTHORIZED_EVENT } from './api/session';
import { publicMatch, publicTournamentMatch, publicTournamentView, snapshot, statLine, tournamentView } from './test/snapshots';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function stageLight(): string | null | undefined {
  return document.querySelector('[data-stage-light]')?.getAttribute('data-stage-light');
}

const createdAt = '2026-10-15T18:30:00.000Z';
const phoneCamera = { id: '0123456789abcdef', name: null, pairedAt: createdAt, lastSeenAt: createdAt, liveHits: true };
let urls: string[];

class FakeWebSocket extends EventTarget {
  static instances: FakeWebSocket[] = [];

  constructor() {
    super();
    FakeWebSocket.instances.push(this);
  }

  close(): void {}

  send(): void {}
}

// jsdom nie odtwarza mediów, a ekran gry tworzy Audio przy montowaniu.
class FakeAudio {
  currentTime = 0;
  preload = '';

  play(): Promise<void> {
    return Promise.resolve();
  }

  pause(): void {}

  load(): void {}

  addEventListener(): void {}
}

// Pierwszy import ekranu z React.lazy przekształca jego moduły w trakcie testu. Na obciążonym CI trwa to dłużej niż
// domyślna sekunda findBy, więc moduły wczytują się raz przed testami, a lazy dostaje je już z pamięci.
beforeAll(async () => {
  await Promise.all([
    import('./screens/StatsScreen'),
    import('./screens/HistoryScreen'),
    import('./screens/SettingsScreen'),
    import('./screens/TournamentsScreen'),
    import('./screens/TournamentScreen'),
    import('./screens/TournamentMatchScreen'),
    import('./screens/TournamentTvScreen'),
    import('./screens/PublicTournamentScreen'),
    import('./screens/PublicMatchScreen'),
    import('./screens/CameraScreen'),
    import('./screens/CalibrationFileScreen'),
  ]);
}, 60_000);

beforeEach(() => {
  urls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      urls.push(url);
      if (url === '/api/players' || url === '/api/players?archived=include') {
        return Promise.resolve(
          json(200, [
            { id: 'p1', name: 'Anna', avatar: null, color: 1, guest: false, archivedAt: null, createdAt },
            { id: 'p 2', name: 'Bartek', avatar: null, color: 7, guest: false, archivedAt: null, createdAt },
          ]),
        );
      }
      if (url === '/api/matches?status=unfinished' || url === '/api/matches' || url === '/api/tournaments') {
        return Promise.resolve(json(200, []));
      }
      if (url === '/api/tournaments/t%201') {
        return Promise.resolve(json(200, tournamentView({ id: 't 1', name: 'Liga klubowa' })));
      }
      if (url === '/api/cameras') {
        return Promise.resolve(json(200, []));
      }
      if (url === '/api/cameras/pair') {
        return Promise.resolve(json(201, { token: 'cam-1', camera: phoneCamera }));
      }
      if (url === '/api/cameras/me') {
        return Promise.resolve(json(200, phoneCamera));
      }
      if (url.startsWith('/api/stats/rankings')) {
        return Promise.resolve(
          json(200, {
            filter: 'all',
            period: 'all',
            games: 0,
            legs: 0,
            players: [],
            bestLegAverage: [],
            highestCheckout: [],
            shortestLeg: [],
            highestTurn: [],
            winRate: [],
            t20Hits: [],
            t19Hits: [],
            t18Hits: [],
            t5Hits: [],
            t1Hits: [],
            bullHits: [],
            outerBullHits: [],
            doublesPercent: [],
            longestLeg: [],
          }),
        );
      }
      return Promise.resolve(
        json(200, { ...statLine(), playerId: 'p1', filter: 'all', period: 'all', matchesPlayed: 0, matchesWon: 0, winRate: null }),
      );
    }),
  );
});

afterEach(() => {
  window.location.hash = '';
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('renders the start screen at #/', async () => {
    window.location.hash = '#/';
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Nowa gra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start gry' })).toBeTruthy();
    expect(await screen.findByText('Brak gier do dokończenia.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Statystyki' }).getAttribute('href')).toBe('#/stats');
    expect(screen.getByRole('link', { name: 'Historia' }).getAttribute('href')).toBe('#/history');
    expect(stageLight()).toBe('game');
  });

  it('opens the settings on #/settings', async () => {
    window.location.hash = '#/settings';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustawienia' })).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Ustawienia' });
    expect(link.getAttribute('href')).toBe('#/settings');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(stageLight()).toBe('game');
  });

  it('opens the match history on #/history', async () => {
    window.location.hash = '#/history';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Historia' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Historia' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByText('Brak gier w historii.')).toBeTruthy();
    expect(urls).toContain('/api/matches');
    expect(stageLight()).toBe('list');
  });

  it('renders the start screen without a hash', async () => {
    window.location.hash = '';
    render(<App />);
    expect(await screen.findByText('Brak gier do dokończenia.')).toBeTruthy();
  });

  it('redirects #/new to #/', async () => {
    window.location.hash = '#/new';
    render(<App />);
    await vi.waitFor(() => expect(window.location.hash).toBe('#/'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Nowa gra' })).toBeTruthy();
  });

  it('opens the ranking on #/stats', async () => {
    window.location.hash = '#/stats';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Statystyki' })).toBeTruthy();
    await vi.waitFor(() => expect(urls).toContain('/api/stats/rankings?type=all&period=all'));
    expect(stageLight()).toBe('list');
  });

  it('opens the tournaments on #/tournaments', async () => {
    window.location.hash = '#/tournaments';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Turnieje' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Turniej' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByText('Brak zakończonych turniejów.')).toBeTruthy();
    expect(urls).toContain('/api/tournaments');
    expect(stageLight()).toBe('list');
  });

  it('opens the wizard with Turniej selected on #/tournaments/new', async () => {
    window.location.hash = '#/tournaments/new';
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Nowa gra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turniej' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Rozpocznij turniej' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start gry' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Nowa gra' }).getAttribute('aria-current')).toBe('page');
    expect(await screen.findByText('Brak gier do dokończenia.')).toBeTruthy();
    expect(urls.some((url) => url.startsWith('/api/tournaments/'))).toBe(false);
    expect(stageLight()).toBe('game');
  });

  it('starts a fresh wizard when moving between #/ and #/tournaments/new', async () => {
    window.location.hash = '#/tournaments/new';
    render(<App />);
    expect(screen.getByRole('button', { name: 'Turniej' }).getAttribute('aria-pressed')).toBe('true');
    act(() => {
      window.location.hash = '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('button', { name: 'Mecz 1v1' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Start gry' })).toBeTruthy();
    expect(await screen.findByText('Brak gier do dokończenia.')).toBeTruthy();
  });

  it('opens the tournament in #/tournaments/:id', async () => {
    // Ekran turnieju otwiera kanał na żywo, a jsdom nie ma WebSocketa.
    vi.stubGlobal(
      'WebSocket',
      class extends EventTarget {
        close(): void {}

        send(): void {}
      },
    );
    window.location.hash = `#/tournaments/${encodeURIComponent('t 1')}`;
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Liga klubowa' })).toBeTruthy();
    expect(urls).toContain('/api/tournaments/t%201');
    expect(screen.getByRole('link', { name: 'Turniej' }).getAttribute('aria-current')).toBe('page');
    expect(stageLight()).toBe('list');
  });

  it('opens the TV view in #/tournaments/:id/tv without the main navigation', async () => {
    vi.stubGlobal(
      'WebSocket',
      class extends EventTarget {
        close(): void {}

        send(): void {}
      },
    );
    window.location.hash = `#/tournaments/${encodeURIComponent('t 1')}/tv`;
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Liga klubowa' })).toBeTruthy();
    expect(urls).toContain('/api/tournaments/t%201');
    expect(window.location.hash).toBe('#/tournaments/t%201/tv');
    expect(screen.queryByRole('navigation', { name: 'Główna nawigacja' })).toBeNull();
    expect(stageLight()).toBe('game');
  });

  it('opens the tournament match page in #/tournaments/:id/matches/:matchId', async () => {
    const sockets: string[] = [];
    vi.stubGlobal(
      'WebSocket',
      class extends EventTarget {
        constructor(url: string) {
          super();
          sockets.push(url);
        }

        close(): void {}

        send(): void {}
      },
    );
    window.location.hash = `#/tournaments/${encodeURIComponent('t 1')}/matches/${encodeURIComponent('m/2')}`;
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Turniej' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Turniej' }).getAttribute('aria-current')).toBe('page');
    await vi.waitFor(() => expect(urls).toContain('/api/tournaments/t%201'));
    expect(sockets.some((url) => url.endsWith('/api/matches/m%2F2/live'))).toBe(true);
    expect(screen.getByText('Ładowanie…')).toBeTruthy();
    expect(stageLight()).toBe('list');
  });

  it('opens the statistics of the player in #/stats/:playerId', async () => {
    window.location.hash = `#/stats/${encodeURIComponent('p 2')}`;
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Statystyki' })).toBeTruthy();
    await vi.waitFor(() => expect(urls).toContain('/api/players/p%202/stats?type=all&period=all'));
    expect((await screen.findByRole('button', { name: 'Bartek' })).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('match return screen', () => {
  beforeEach(() => {
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('Audio', FakeAudio);
  });

  function stored(): string | null {
    return sessionStorage.getItem('autoscore.matchReturn');
  }

  function open(hash: string): void {
    act(() => {
      window.location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
  }

  it.each([
    '#/history',
    '#/stats',
    '#/stats/p%202',
    '#/settings',
    '#/calibration',
    '#/tournaments',
    '#/tournaments/t%201',
    '#/tournaments/t%201/matches/m%2F2',
    '#/tournaments/t%201/tv',
    '#/spectator',
    '#/spectator/m%2F2',
  ])('remembers %s with its exact hash', (hash) => {
    window.location.hash = hash;
    render(<App />);
    expect(stored()).toBe(hash);
  });

  it.each(['', '#/', '#/tournaments/new'])('remembers the start screen for %j', (hash) => {
    sessionStorage.setItem('autoscore.matchReturn', '#/history');
    window.location.hash = hash;
    render(<App />);
    expect(stored()).toBe('#/');
  });

  it.each(['#/matches/m1', '#/camera', '#/t/t%201', '#/t/t%201/matches/m%2F2'])('leaves the stored screen alone on %s', (hash) => {
    sessionStorage.setItem('autoscore.matchReturn', '#/history');
    window.location.hash = hash;
    render(<App />);
    expect(stored()).toBe('#/history');
  });

  it('keeps the history when moving to a game and from that game to another', () => {
    window.location.hash = '#/history';
    render(<App />);
    open('#/matches/m1');
    expect(stored()).toBe('#/history');
    open('#/matches/m2');
    expect(stored()).toBe('#/history');
    open('#/stats');
    expect(stored()).toBe('#/stats');
  });
});

describe('login', () => {
  interface Request {
    readonly url: string;
    readonly init: RequestInit | undefined;
  }

  let requests: Request[];

  function authorization(request: Request | undefined): string | null {
    return new Headers(request?.init?.headers).get('authorization');
  }

  beforeEach(() => {
    requests = [];
    FakeWebSocket.instances = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const request = { url, init };
        requests.push(request);
        if (url === '/api/auth/login') {
          return Promise.resolve(json(200, { token: 't1', expiresAt: '2027-04-18T00:00:00.000Z' }));
        }
        if (authorization(request) !== 'Bearer t1') {
          return Promise.resolve(json(401, { error: 'unauthorized', message: 'Missing or invalid token' }));
        }
        return Promise.resolve(json(200, []));
      }),
    );
  });

  afterEach(() => {
    localStorage.clear();
  });

  function logIn(password: string): void {
    fireEvent.change(screen.getByLabelText('Hasło'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Zaloguj' }));
  }

  it('shows the login screen on 401 unauthorized', async () => {
    window.location.hash = '#/';
    render(<App />);
    expect(await screen.findByLabelText('Hasło')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zaloguj' })).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1, name: 'Nowa gra' })).toBeNull();
    expect(stageLight()).toBe('center');
  });

  it('brings back the same screen after login and sends the token', async () => {
    window.location.hash = '#/';
    render(<App />);
    await screen.findByLabelText('Hasło');
    const before = requests.length;
    logIn('secret');
    expect(await screen.findByRole('heading', { level: 1, name: 'Nowa gra' })).toBeTruthy();
    expect(localStorage.getItem('autoscore.token')).toBe('t1');
    expect(window.location.hash).toBe('#/');
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(before + 1));
    const after = requests.slice(before + 1);
    expect(after.map((request) => authorization(request))).toEqual(after.map(() => 'Bearer t1'));
  });

  it('posts the typed password without an Authorization header', async () => {
    window.location.hash = '#/';
    render(<App />);
    await screen.findByLabelText('Hasło');
    logIn(' secret ');
    await vi.waitFor(() => expect(requests.some((request) => request.url === '/api/auth/login')).toBe(true));
    const login = requests.find((request) => request.url === '/api/auth/login');
    expect(login?.init?.method).toBe('POST');
    expect(JSON.parse(login?.init?.body as string)).toEqual({ password: ' secret ' });
    expect(authorization(login)).toBeNull();
  });

  it('removes an expired token and shows the login screen', async () => {
    localStorage.setItem('autoscore.token', 'old');
    window.location.hash = '#/';
    render(<App />);
    expect(await screen.findByLabelText('Hasło')).toBeTruthy();
    expect(authorization(requests[0])).toBe('Bearer old');
    expect(localStorage.getItem('autoscore.token')).toBeNull();
  });

  it('shows the login screen when the live socket closes with 4401', () => {
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.stubGlobal('Audio', FakeAudio);
    window.location.hash = '#/matches/m1';
    render(<App />);
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    act(() => {
      FakeWebSocket.instances.at(-1)?.dispatchEvent(new CloseEvent('close', { code: 4401 }));
    });
    expect(screen.getByLabelText('Hasło')).toBeTruthy();
  });
});

describe('public routes', () => {
  let requests: { url: string; init: RequestInit | undefined }[];
  let sockets: number;

  beforeEach(() => {
    requests = [];
    sockets = 0;
    localStorage.clear();
    vi.stubGlobal(
      'WebSocket',
      class extends EventTarget {
        constructor() {
          super();
          sockets += 1;
        }

        close(): void {}

        send(): void {}
      },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        requests.push({ url, init });
        if (url === '/api/public/tournaments/t%201') {
          return Promise.resolve(json(200, publicTournamentView(tournamentView({ id: 't 1', name: 'Liga klubowa' }))));
        }
        if (url === '/api/public/tournaments/t%201/matches/m%2F2') {
          return Promise.resolve(json(200, publicTournamentMatch({ tournamentId: 't 1', match: publicMatch(snapshot({ id: 'm/2' })) })));
        }
        if (url === '/api/public/live') {
          return Promise.resolve(json(200, { matches: [] }));
        }
        if (url === '/api/public/live/m%2F2') {
          return Promise.resolve(json(404, { error: 'not_found', message: 'Not found' }));
        }
        // Każde inne zapytanie wymaga logowania, więc prywatny ekran pokazałby tu logowanie.
        return Promise.resolve(json(401, { error: 'unauthorized', message: 'Missing or invalid token' }));
      }),
    );
  });

  afterEach(() => {
    localStorage.clear();
  });

  function expectPublicOnly(): void {
    expect(requests.length).toBeGreaterThan(0);
    expect(requests.every((request) => request.url.startsWith('/api/public/'))).toBe(true);
    expect(requests.map((request) => new Headers(request.init?.headers).get('authorization'))).toEqual(requests.map(() => null));
    expect(sockets).toBe(0);
  }

  it('renders the public tournament on #/t/:id without login and without the app navigation', async () => {
    window.location.hash = `#/t/${encodeURIComponent('t 1')}`;
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Liga klubowa' })).toBeTruthy();
    expect(screen.getByText('podgląd publiczny')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Główna nawigacja' })).toBeNull();
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expect(stageLight()).toBe('list');
    expectPublicOnly();

    act(() => {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    });
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Liga klubowa' })).toBeTruthy();
  });

  it('renders the public match on #/t/:id/matches/:matchId without login and without the app navigation', async () => {
    window.location.hash = `#/t/${encodeURIComponent('t 1')}/matches/${encodeURIComponent('m/2')}`;
    render(<App />);
    const back = await screen.findByRole('link', { name: 'Wróć do turnieju Liga klubowa' });
    expect(back.getAttribute('href')).toBe('#/t/t%201');
    expect(screen.queryByRole('navigation', { name: 'Główna nawigacja' })).toBeNull();
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expect(stageLight()).toBe('list');
    expectPublicOnly();

    act(() => {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    });
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expect(screen.getByRole('link', { name: 'Wróć do turnieju Liga klubowa' })).toBe(back);
  });

  it('renders the spectator list on #/spectator without login and without the app navigation', async () => {
    window.location.hash = '#/spectator';
    render(<App />);
    // Leniwy ekran przy pełnym przebiegu testów wczytuje się dłużej niż domyślna sekunda.
    expect(await screen.findByText('Teraz nikt nie gra', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Główna nawigacja' })).toBeNull();
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expect(stageLight()).toBe('list');
    expectPublicOnly();

    act(() => {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    });
    expect(screen.queryByLabelText('Hasło')).toBeNull();
  });

  it('renders the spectator match on #/spectator/:matchId without login', async () => {
    window.location.hash = `#/spectator/${encodeURIComponent('m/2')}`;
    render(<App />);
    expect(await screen.findByText('Ten mecz już się skończył albo nie istnieje.', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expectPublicOnly();
  });

  it('redirects other #/spectator/ shapes to #/', async () => {
    window.location.hash = '#/spectator/m1/stats';
    render(<App />);
    await vi.waitFor(() => expect(window.location.hash).toBe('#/'));
  });

  it('redirects other #/t/ shapes to #/', async () => {
    window.location.hash = '#/t/t1/stats';
    render(<App />);
    await vi.waitFor(() => expect(window.location.hash).toBe('#/'));
  });
});

describe('camera route', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('renders the phone screen on #/camera without an app token, login or the app navigation', async () => {
    window.location.hash = '#/camera';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Kamera nie jest sparowana' })).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Główna nawigacja' })).toBeNull();
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expect(stageLight()).toBe('center');
    expect(urls).toEqual([]);

    act(() => {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    });
    expect(screen.queryByLabelText('Hasło')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Kamera nie jest sparowana' })).toBeTruthy();
  });

  it('pairs from #/camera?code=… and keeps the same screen after the code leaves the address', async () => {
    window.location.hash = '#/camera?code=abc';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustaw kamerę' })).toBeTruthy();
    expect(window.location.hash).toBe('#/camera');
    expect(urls.filter((url) => url === '/api/cameras/pair')).toHaveLength(1);
    expect(localStorage.getItem('autoscore.cameraToken')).toBe('cam-1');
    expect(localStorage.getItem('autoscore.token')).toBeNull();
    expect(screen.queryByLabelText('Hasło')).toBeNull();
  });
});

describe('calibration route', () => {
  it('opens the calibration from a file on #/calibration under the settings tab', async () => {
    window.location.hash = '#/calibration';
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Kalibracja z pliku' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ustawienia' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByLabelText('Wczytaj zdjęcie (JPEG)')).toBeTruthy();
    expect(stageLight()).toBe('game');
  });

  it('shows the login screen after an unauthorized response', async () => {
    window.location.hash = '#/calibration';
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Kalibracja z pliku' });
    act(() => {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    });
    expect(screen.getByLabelText('Hasło')).toBeTruthy();
    expect(screen.queryByRole('heading', { level: 1, name: 'Kalibracja z pliku' })).toBeNull();
  });
});
