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
let summaryReply: (cameraId: string) => Promise<Response>;
let exportReply: () => Promise<Response>;

beforeEach(() => {
  calls = [];
  lists = [[camera('aaaaaaaaaaaaaaaa', null), camera('bbbbbbbbbbbbbbbb', 'iPhone przy tarczy')]];
  deleteReply = () => Promise.resolve(new Response(null, { status: 204 }));
  summaryReply = (cameraId) =>
    Promise.resolve(
      json(200, cameraId === 'aaaaaaaaaaaaaaaa' ? { photos: 0, labelled: 0, bytes: 0 } : { photos: 42, labelled: 30, bytes: 4200 }),
    );
  exportReply = () => Promise.resolve(new Response(new Uint8Array([0x50, 0x4b, 5, 6]), { status: 200 }));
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
      const photos = /^\/api\/cameras\/([0-9a-f]+)\/photos(\/export)?$/.exec(url);
      if (photos?.[2]) {
        return exportReply();
      }
      if (photos?.[1]) {
        return summaryReply(photos[1]);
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

  it('shows the photo counter of each phone and disables the export without labelled photos', async () => {
    render(<CameraSettings page={PAGE} />);
    const rows = within(await screen.findByRole('list')).getAllByRole('listitem');
    await vi.waitFor(() => expect(rows[1]?.textContent).toContain('Zdjęcia: 42 · z rzutką: 30'));
    expect(rows[0]?.textContent).toContain('Zdjęcia: 0 · z rzutką: 0');
    const empty = within(rows[0] as HTMLElement).getByRole('button', { name: 'Pobierz zdjęcia (ZIP): Telefon' });
    expect(empty.textContent).toBe('Pobierz zdjęcia (ZIP)');
    expect((empty as HTMLButtonElement).disabled).toBe(true);
    const ready = within(rows[1] as HTMLElement).getByRole('button', { name: 'Pobierz zdjęcia (ZIP): iPhone przy tarczy' });
    expect((ready as HTMLButtonElement).disabled).toBe(false);
    expect(ready.className).toContain('min-h-11');
  });

  describe('photo download', () => {
    let clicked: { href: string; download: string }[];
    const click = HTMLAnchorElement.prototype.click;

    beforeEach(() => {
      clicked = [];
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        clicked.push({ href: this.href, download: this.download });
      };
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:zip/1') });
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    });

    afterEach(() => {
      HTMLAnchorElement.prototype.click = click;
      Reflect.deleteProperty(URL, 'createObjectURL');
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    });

    async function downloadButton(): Promise<HTMLButtonElement> {
      const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Pobierz zdjęcia (ZIP): iPhone przy tarczy' });
      await vi.waitFor(() => expect(button.disabled).toBe(false));
      return button;
    }

    it('downloads the ZIP and saves it under the camera name', async () => {
      render(<CameraSettings page={PAGE} />);
      fireEvent.click(await downloadButton());
      await vi.waitFor(() => expect(clicked).toEqual([{ href: 'blob:zip/1', download: 'autoscore-photos-bbbbbbbbbbbbbbbb.zip' }]));
      expect(calls).toContainEqual({ url: '/api/cameras/bbbbbbbbbbbbbbbb/photos/export', method: 'GET' });
      expect(vi.mocked(URL.createObjectURL).mock.calls[0]?.[0]).toBeInstanceOf(Blob);
      await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:zip/1'));
    });

    it('disables the button while downloading', async () => {
      let finish: (response: Response) => void = () => undefined;
      exportReply = () => new Promise((resolve) => (finish = resolve));
      render(<CameraSettings page={PAGE} />);
      const button = await downloadButton();
      fireEvent.click(button);
      expect(button.disabled).toBe(true);
      expect(button.textContent).toBe('Pobieram zdjęcia…');
      finish(new Response(new Uint8Array([1]), { status: 200 }));
      await vi.waitFor(() => expect(button.disabled).toBe(false));
    });

    it('shows an alert when the download fails', async () => {
      exportReply = () => Promise.resolve(json(503, { error: 'photos_disabled', message: 'Photo storage is not configured' }));
      render(<CameraSettings page={PAGE} />);
      fireEvent.click(await downloadButton());
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe('Nie udało się pobrać zdjęć. Spróbuj ponownie.');
      expect(alert.querySelector('svg')).not.toBeNull();
      expect(clicked).toEqual([]);
    });
  });

  it('keeps the row usable when the photo counter fails', async () => {
    summaryReply = () => Promise.resolve(json(500, { error: 'internal_error', message: 'Internal server error' }));
    render(<CameraSettings page={PAGE} />);
    const rows = within(await screen.findByRole('list')).getAllByRole('listitem');
    await vi.waitFor(() => expect(rows[1]?.textContent).toContain('Nie udało się pobrać liczby zdjęć.'));
    expect(rows[1]?.querySelectorAll('svg').length).toBeGreaterThan(1);
    expect(within(rows[1] as HTMLElement).getByRole<HTMLButtonElement>('button', { name: 'Odłącz: iPhone przy tarczy' }).disabled).toBe(
      false,
    );
    expect(
      within(rows[1] as HTMLElement).getByRole<HTMLButtonElement>('button', { name: 'Pobierz zdjęcia (ZIP): iPhone przy tarczy' }).disabled,
    ).toBe(false);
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
