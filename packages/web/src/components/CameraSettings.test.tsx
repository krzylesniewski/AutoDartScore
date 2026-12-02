import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraSettings } from './CameraSettings';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const PAGE = { hostname: 'dart.example', origin: 'https://dart.example', pathname: '/', protocol: 'https:' };

function camera(id: string, name: string | null, liveHits = true) {
  return { id, name, pairedAt: '2026-10-15T18:30:00.000Z', lastSeenAt: '2026-10-16T09:05:00.000Z', liveHits };
}

let calls: { url: string; method: string }[];
let patches: { url: string; body: unknown }[];
let lists: unknown[];
let deleteReply: () => Promise<Response>;
let patchReply: (url: string, body: { liveHits: boolean }) => Promise<Response>;
let summaryReply: (cameraId: string) => Promise<Response>;
let exportReply: () => Promise<Response>;
let exportRecordReply: () => Promise<Response>;
let exportDeleteReply: () => Promise<Response>;

const EXPORT_ID = '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69';

beforeEach(() => {
  calls = [];
  patches = [];
  patchReply = (url, body) => {
    const id = url.split('/').at(-1) ?? '';
    return Promise.resolve(json(200, { ...camera(id, id === 'bbbbbbbbbbbbbbbb' ? 'iPhone przy tarczy' : null), ...body }));
  };
  lists = [[camera('aaaaaaaaaaaaaaaa', null), camera('bbbbbbbbbbbbbbbb', 'iPhone przy tarczy')]];
  deleteReply = () => Promise.resolve(new Response(null, { status: 204 }));
  summaryReply = (cameraId) =>
    Promise.resolve(
      json(200, cameraId === 'aaaaaaaaaaaaaaaa' ? { photos: 0, labelled: 0, bytes: 0 } : { photos: 42, labelled: 30, bytes: 4200 }),
    );
  exportReply = () =>
    Promise.resolve(new Response(new Uint8Array([0x50, 0x4b, 5, 6]), { status: 200, headers: { 'x-autoscore-export-id': EXPORT_ID } }));
  exportRecordReply = () =>
    Promise.resolve(
      json(200, { id: EXPORT_ID, cameraId: 'bbbbbbbbbbbbbbbb', createdAt: '2026-12-01T18:30:00.000Z', photos: 42, bytes: 4_404_019 }),
    );
  exportDeleteReply = () => Promise.resolve(json(200, { photos: 42, bytes: 4_404_019 }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ url, method });
      if (url === '/api/cameras') {
        const list = lists.length > 1 ? lists.shift() : lists[0];
        return Promise.resolve(json(200, list));
      }
      if (/\/photos\/exports\/[^/]+$/.test(url)) {
        return method === 'DELETE' ? exportDeleteReply() : exportRecordReply();
      }
      if (method === 'DELETE') {
        return deleteReply();
      }
      if (method === 'PATCH') {
        const body = JSON.parse(init.body as string) as { liveHits: boolean };
        patches.push({ url, body });
        return patchReply(url, body);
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

  it('shows the live hits switch of each phone with its state in text and one hint under the list', async () => {
    lists = [[camera('aaaaaaaaaaaaaaaa', null), camera('bbbbbbbbbbbbbbbb', 'iPhone przy tarczy', false)]];
    render(<CameraSettings page={PAGE} />);
    const on = await screen.findByRole('button', { name: 'Rzuty z kamery: Telefon' });
    const off = screen.getByRole('button', { name: 'Rzuty z kamery: iPhone przy tarczy' });
    expect(on.getAttribute('aria-pressed')).toBe('true');
    expect(on.textContent).toBe('Rzuty z kameryWłączone');
    expect(off.getAttribute('aria-pressed')).toBe('false');
    expect(off.textContent).toBe('Rzuty z kameryWyłączone');
    expect(on.className).toContain('min-h-11');
    expect(screen.getAllByText('Telefon wysyła rozpoznane trafienia do gry. Wyłącz, żeby wpisywać rzuty tylko na laptopie.')).toHaveLength(
      1,
    );
  });

  it('turns live hits off with PATCH and shows the state from the answer', async () => {
    render(<CameraSettings page={PAGE} />);
    const toggle = await screen.findByRole('button', { name: 'Rzuty z kamery: iPhone przy tarczy' });
    fireEvent.click(toggle);
    await vi.waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('false'));
    expect(toggle.textContent).toContain('Wyłączone');
    expect(patches).toEqual([{ url: '/api/cameras/bbbbbbbbbbbbbbbb', body: { liveHits: false } }]);
    expect(screen.getByRole('button', { name: 'Rzuty z kamery: Telefon' }).getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle);
    await vi.waitFor(() => expect(toggle.getAttribute('aria-pressed')).toBe('true'));
    expect(patches.at(-1)?.body).toEqual({ liveHits: true });
    expect(listRequests()).toBe(1);
  });

  it('keeps the old value and shows an alert when the switch fails', async () => {
    patchReply = () => Promise.resolve(json(404, { error: 'not_found', message: 'Camera not found' }));
    render(<CameraSettings page={PAGE} />);
    const toggle = await screen.findByRole('button', { name: 'Rzuty z kamery: Telefon' });
    fireEvent.click(toggle);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Nie udało się zmienić ustawienia rzutów z kamery. Spróbuj ponownie.');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.textContent).toContain('Włączone');
    await vi.waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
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

  it('shows the space the photos of each phone take', async () => {
    summaryReply = (cameraId) =>
      Promise.resolve(
        json(200, cameraId === 'aaaaaaaaaaaaaaaa' ? { photos: 0, labelled: 0, bytes: 0 } : { photos: 42, labelled: 30, bytes: 12_897_485 }),
      );
    render(<CameraSettings page={PAGE} />);
    const rows = within(await screen.findByRole('list')).getAllByRole('listitem');
    await vi.waitFor(() => expect(rows[1]?.textContent).toContain('Miejsce: 12,3 MB'));
    expect(rows[0]?.textContent).toContain('Miejsce: 0,0 MB');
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
      expect(screen.queryByRole('button', { name: /^Usuń pobrane zdjęcia z serwera/ })).toBeNull();
    });

    const DELETE_NAME = 'Usuń pobrane zdjęcia z serwera: iPhone przy tarczy';
    const EXPORT_URL = `/api/cameras/bbbbbbbbbbbbbbbb/photos/exports/${EXPORT_ID}`;

    async function openDeleteDialog(): Promise<HTMLElement> {
      fireEvent.click(await downloadButton());
      fireEvent.click(await screen.findByRole('button', { name: DELETE_NAME }));
      return screen.findByRole('dialog', { name: 'Usunąć pobrane zdjęcia?' });
    }

    it('shows the delete button only after a download', async () => {
      render(<CameraSettings page={PAGE} />);
      const button = await downloadButton();
      expect(screen.queryByRole('button', { name: DELETE_NAME })).toBeNull();
      fireEvent.click(button);
      const remove = await screen.findByRole('button', { name: DELETE_NAME });
      expect(remove.textContent).toBe('Usuń pobrane zdjęcia z serwera');
    });

    it('shows no delete button when the download has no export id', async () => {
      exportReply = () => Promise.resolve(new Response(new Uint8Array([1]), { status: 200 }));
      render(<CameraSettings page={PAGE} />);
      fireEvent.click(await downloadButton());
      await vi.waitFor(() => expect(clicked).toHaveLength(1));
      expect(screen.queryByRole('button', { name: DELETE_NAME })).toBeNull();
    });

    it('asks with the photo count and the freed space, deletes and refreshes the counter', async () => {
      render(<CameraSettings page={PAGE} />);
      const dialog = await openDeleteDialog();
      await vi.waitFor(() => expect(dialog.textContent).toContain('Usunie zdjęcia: 42 · zwolni 4,2 MB'));
      expect(calls).toContainEqual({ url: EXPORT_URL, method: 'GET' });
      const summaries = calls.filter((call) => call.url === '/api/cameras/bbbbbbbbbbbbbbbb/photos').length;

      summaryReply = () => Promise.resolve(json(200, { photos: 0, labelled: 0, bytes: 0 }));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }));
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(calls).toContainEqual({ url: EXPORT_URL, method: 'DELETE' });
      expect(screen.queryByRole('button', { name: DELETE_NAME })).toBeNull();
      const rows = within(screen.getByRole('list')).getAllByRole('listitem');
      await vi.waitFor(() => expect(rows[1]?.textContent).toContain('Zdjęcia: 0 · z rzutką: 0'));
      expect(calls.filter((call) => call.url === '/api/cameras/bbbbbbbbbbbbbbbb/photos').length).toBe(summaries + 1);
    });

    it('sends nothing on cancel and keeps the button', async () => {
      render(<CameraSettings page={PAGE} />);
      const dialog = await openDeleteDialog();
      await vi.waitFor(() => expect(dialog.textContent).toContain('Usunie zdjęcia: 42'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
      expect(screen.getByRole('button', { name: DELETE_NAME })).toBeTruthy();
    });

    it('shows a notice in the dialog when the delete fails and keeps Anuluj working', async () => {
      exportDeleteReply = () => Promise.resolve(json(503, { error: 'photos_disabled', message: 'Photo storage is not configured' }));
      render(<CameraSettings page={PAGE} />);
      const dialog = await openDeleteDialog();
      await vi.waitFor(() => expect(dialog.textContent).toContain('Usunie zdjęcia: 42'));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Usuń' }));
      expect((await within(dialog).findByRole('alert')).textContent).not.toBe('');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Anuluj' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('shows a notice when the export cannot be loaded', async () => {
      exportRecordReply = () => Promise.resolve(json(404, { error: 'not_found', message: 'Photo export not found' }));
      render(<CameraSettings page={PAGE} />);
      const dialog = await openDeleteDialog();
      expect((await within(dialog).findByRole('alert')).textContent).not.toBe('');
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Usuń' }).disabled).toBe(true);
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Anuluj' }).disabled).toBe(false);
    });

    it('disables Usuń when the export has nothing left on the server', async () => {
      exportRecordReply = () =>
        Promise.resolve(
          json(200, { id: EXPORT_ID, cameraId: 'bbbbbbbbbbbbbbbb', createdAt: '2026-12-01T18:30:00.000Z', photos: 0, bytes: 0 }),
        );
      render(<CameraSettings page={PAGE} />);
      const dialog = await openDeleteDialog();
      await vi.waitFor(() => expect(dialog.textContent).toContain('Na serwerze nie ma już zdjęć z tego pliku ZIP.'));
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Usuń' }).disabled).toBe(true);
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
