import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraSettings } from './CameraSettings';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const PAGE = { hostname: 'dart.example', origin: 'https://dart.example', pathname: '/', protocol: 'https:' };

function camera(id: string, name: string | null) {
  return { id, name, pairedAt: '2026-10-15T18:30:00.000Z', lastSeenAt: '2026-10-16T09:05:00.000Z' };
}

let calls: { url: string; method: string }[];
let lists: unknown[];
let deleteReply: () => Promise<Response>;

beforeEach(() => {
  calls = [];
  lists = [[camera('aaaaaaaaaaaaaaaa', null), camera('bbbbbbbbbbbbbbbb', 'iPhone przy tarczy')]];
  deleteReply = () => Promise.resolve(new Response(null, { status: 204 }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ url, method });
      if (url === '/api/cameras') {
        const list = lists.length > 1 ? lists.shift() : lists[0];
        return Promise.resolve(json(200, list));
      }
      if (method === 'DELETE') {
        return deleteReply();
      }
      if (url === '/api/cameras/pairing') {
        return Promise.resolve(json(201, { code: 'c1', expiresAt: '2099-01-01T00:00:00.000Z' }));
      }
      return Promise.resolve(json(404, { error: 'not_found', message: 'Not found' }));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function listRequests(): number {
  return calls.filter((call) => call.url === '/api/cameras' && call.method === 'GET').length;
}

describe('CameraSettings', () => {
  it('lists the phones with a fallback name, the pairing date and the last contact', async () => {
    render(<CameraSettings page={PAGE} />);
    const list = await screen.findByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain('Telefon');
    expect(rows[0]?.textContent).toContain('sparowany 15.10');
    expect(rows[0]?.textContent).toContain('ostatni kontakt 16.10');
    expect(rows[1]?.textContent).toContain('iPhone przy tarczy');
    expect(within(rows[0] as HTMLElement).getByRole('button', { name: 'Odłącz: Telefon' }).textContent).toBe('Odłącz');
    expect(within(list).queryByText(/kalibr/i)).toBeNull();
  });

  it('links to the calibration of a photo from a file', async () => {
    render(<CameraSettings page={PAGE} />);
    await screen.findByRole('list');
    const link = screen.getByRole('link', { name: 'Kalibracja zdjęcia z pliku' });
    expect(link.getAttribute('href')).toBe('#/calibration');
    expect(link.className).toContain('min-h-11');
  });

  it('shows the empty state', async () => {
    lists = [[]];
    render(<CameraSettings page={PAGE} />);
    expect(await screen.findByText('Brak sparowanych telefonów')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dodaj telefon' })).toBeTruthy();
  });

  it('shows the loading state and then an error with an icon', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    render(<CameraSettings page={PAGE} />);
    expect(screen.getByRole('status').textContent).toBe('Ładowanie…');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Nie udało się pobrać listy telefonów.');
    expect(alert.querySelector('svg')).not.toBeNull();
  });

  it('disconnects a phone with DELETE after confirming and refreshes the list', async () => {
    lists = [
      [camera('aaaaaaaaaaaaaaaa', null), camera('bbbbbbbbbbbbbbbb', 'iPhone przy tarczy')],
      [camera('bbbbbbbbbbbbbbbb', 'iPhone przy tarczy')],
    ];
    render(<CameraSettings page={PAGE} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Odłącz: Telefon' }));
    const dialog = screen.getByRole('dialog', { name: 'Odłączyć telefon?' });
    expect(
      within(dialog).getByText('Telefon przestanie działać jako kamera. Żeby go znowu użyć, trzeba go sparować od nowa.'),
    ).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Odłącz' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls).toContainEqual({ url: '/api/cameras/aaaaaaaaaaaaaaaa', method: 'DELETE' });
    await vi.waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
    expect(listRequests()).toBe(2);
  });

  it('cancels a disconnect without a request', async () => {
    render(<CameraSettings page={PAGE} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Odłącz: iPhone przy tarczy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
  });

  it('opens the pairing dialog from Dodaj telefon', async () => {
    render(<CameraSettings page={PAGE} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Dodaj telefon' }));
    expect(screen.getByRole('dialog', { name: 'Dodaj telefon' })).toBeTruthy();
    expect(await screen.findByRole('img', { name: 'Kod QR do sparowania telefonu' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Zamknij' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
