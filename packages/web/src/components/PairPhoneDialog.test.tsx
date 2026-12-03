import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cameraPairingUrl } from '../camera/camera-link';
import { qrPath } from '../game/qr-path';
import { CAMERA_WINDOW_NAME, PAIR_POLL_INTERVAL_MS, PairPhoneDialog, type PairPhoneDialogProps } from './PairPhoneDialog';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const NOW = new Date('2026-11-30T18:00:00.000Z');
const HTTPS_PAGE = { hostname: 'dart.example', origin: 'https://dart.example', pathname: '/app/', protocol: 'https:' };
const HTTP_PAGE = { hostname: '192.168.1.20', origin: 'http://192.168.1.20:5173', pathname: '/', protocol: 'http:' };
const LOCAL_PAGE = { hostname: 'localhost', origin: 'http://localhost:5173', pathname: '/', protocol: 'http:' };
const HTTP_WARNING = 'Kamera w telefonie działa tylko przez HTTPS. Po tym adresie telefon się sparuje, ale nie włączy kamery.';
const LOCAL_WARNING =
  'Telefon nie otworzy adresu localhost. Otwórz aplikację na laptopie po adresie w sieci (adres IP komputera albo adres publiczny), wtedy pojawi się kod QR.';

function camera(id: string) {
  return { id, name: null, pairedAt: '2026-11-30T17:00:00.000Z', lastSeenAt: '2026-11-30T17:00:00.000Z', liveHits: true };
}

let calls: { url: string; method: string }[];
let codes: string[];
let cameraLists: unknown[][];
let codeReply: (() => Promise<Response>) | null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(NOW);
  calls = [];
  codes = ['code-1', 'code-2'];
  cameraLists = [[camera('aaaaaaaaaaaaaaaa')]];
  codeReply = null;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method ?? 'GET' });
      if (url === '/api/cameras/pairing') {
        if (codeReply) {
          return codeReply();
        }
        const code = codes.shift() ?? 'code-x';
        return Promise.resolve(json(201, { code, expiresAt: new Date(Date.now() + 5 * 60_000).toISOString() }));
      }
      if (url === '/api/cameras') {
        const list = cameraLists.length > 1 ? cameraLists.shift() : cameraLists[0];
        return Promise.resolve(json(200, list));
      }
      return Promise.resolve(json(404, { error: 'not_found', message: 'Not found' }));
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderDialog(page: PairPhoneDialogProps['page'] = HTTPS_PAGE) {
  const handlers = { onPaired: vi.fn(), onClose: vi.fn() };
  render(<PairPhoneDialog page={page} {...handlers} />);
  return handlers;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function qr(): HTMLElement {
  return screen.getByRole('img', { name: 'Kod QR do sparowania telefonu' });
}

function codeRequests(): number {
  return calls.filter((call) => call.url === '/api/cameras/pairing').length;
}

function listRequests(): number {
  return calls.filter((call) => call.url === '/api/cameras').length;
}

describe('PairPhoneDialog', () => {
  it('shows a QR code with the pairing link and a countdown', async () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Dodaj telefon' })).toBeTruthy();
    await vi.waitFor(() => qr());
    const url = cameraPairingUrl(HTTPS_PAGE, 'code-1');
    expect(url).toBe('https://dart.example/app/#/camera?code=code-1');
    expect(qr().querySelector('path')?.getAttribute('d')).toBe(qrPath(url).path);
    expect(calls).toEqual([
      { url: '/api/cameras', method: 'GET' },
      { url: '/api/cameras/pairing', method: 'POST' },
    ]);
    expect(screen.getByText('Kod ważny jeszcze 5:00')).toBeTruthy();
    expect(screen.queryByText(HTTP_WARNING)).toBeNull();

    await advance(1000);
    expect(screen.getByText('Kod ważny jeszcze 4:59')).toBeTruthy();
    await advance(60_000);
    expect(screen.getByText('Kod ważny jeszcze 3:59')).toBeTruthy();
  });

  it('shows the expiry and asks for a new code', async () => {
    renderDialog();
    await vi.waitFor(() => qr());
    await advance(5 * 60_000);
    expect(screen.getByText('Kod wygasł')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Kod QR do sparowania telefonu' })).toBeNull();
    const pollsAtExpiry = listRequests();
    await advance(PAIR_POLL_INTERVAL_MS * 3);
    expect(listRequests()).toBe(pollsAtExpiry);

    fireEvent.click(screen.getByRole('button', { name: 'Nowy kod' }));
    await vi.waitFor(() => qr());
    expect(codeRequests()).toBe(2);
    expect(qr().querySelector('path')?.getAttribute('d')).toBe(qrPath(cameraPairingUrl(HTTPS_PAGE, 'code-2')).path);
    expect(screen.getByText('Kod ważny jeszcze 5:00')).toBeTruthy();
  });

  it('polls the camera list every 2 s and reports a newly paired phone once', async () => {
    cameraLists = [[camera('aaaaaaaaaaaaaaaa')], [camera('aaaaaaaaaaaaaaaa')], [camera('aaaaaaaaaaaaaaaa'), camera('bbbbbbbbbbbbbbbb')]];
    const { onPaired } = renderDialog();
    await vi.waitFor(() => qr());
    expect(listRequests()).toBe(1);

    await advance(PAIR_POLL_INTERVAL_MS);
    expect(listRequests()).toBe(2);
    expect(screen.queryByText('Telefon sparowany')).toBeNull();

    await advance(PAIR_POLL_INTERVAL_MS);
    expect(listRequests()).toBe(3);
    await vi.waitFor(() => screen.getByText('Telefon sparowany'));
    expect(screen.getByRole('status').querySelector('svg')).not.toBeNull();
    expect(onPaired).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('img', { name: 'Kod QR do sparowania telefonu' })).toBeNull();

    await advance(PAIR_POLL_INTERVAL_MS * 3);
    expect(listRequests()).toBe(3);
    expect(onPaired).toHaveBeenCalledTimes(1);
  });

  it('stops polling when closed', async () => {
    const view = render(<PairPhoneDialog page={HTTPS_PAGE} onPaired={vi.fn()} onClose={vi.fn()} />);
    await vi.waitFor(() => qr());
    view.unmount();
    const before = listRequests();
    await advance(PAIR_POLL_INTERVAL_MS * 3);
    expect(listRequests()).toBe(before);
  });

  it('shows the QR with an HTTPS warning on an http network address', async () => {
    renderDialog(HTTP_PAGE);
    await vi.waitFor(() => qr());
    expect(qr().querySelector('path')?.getAttribute('d')).toBe(qrPath('http://192.168.1.20:5173/#/camera?code=code-1').path);
    expect(screen.getByText(HTTP_WARNING)).toBeTruthy();
  });

  it('shows no QR on a local address but opens this computer as the camera', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    renderDialog(LOCAL_PAGE);
    const button = await screen.findByRole('button', { name: 'Użyj kamery tego komputera' });
    expect(screen.getByText(LOCAL_WARNING)).toBeTruthy();
    expect(screen.getByText('Kod ważny jeszcze 5:00')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Kod QR do sparowania telefonu' })).toBeNull();

    fireEvent.click(button);
    expect(open).toHaveBeenCalledWith('http://localhost:5173/#/camera?code=code-1', CAMERA_WINDOW_NAME, 'popup,width=560,height=900');
  });

  it('reports the computer camera as paired once the window uses the code', async () => {
    vi.stubGlobal('open', vi.fn());
    cameraLists = [[camera('aaaaaaaaaaaaaaaa')], [camera('aaaaaaaaaaaaaaaa'), camera('bbbbbbbbbbbbbbbb')]];
    const { onPaired } = renderDialog(LOCAL_PAGE);
    fireEvent.click(await screen.findByRole('button', { name: 'Użyj kamery tego komputera' }));
    await advance(PAIR_POLL_INTERVAL_MS);
    expect(onPaired).toHaveBeenCalledTimes(1);
  });

  it('offers this computer next to the QR on HTTPS, but not on a plain http network address', async () => {
    renderDialog(HTTPS_PAGE);
    await vi.waitFor(() => qr());
    expect(screen.getByRole('button', { name: 'Użyj kamery tego komputera' })).toBeTruthy();
    cleanup();

    renderDialog(HTTP_PAGE);
    await vi.waitFor(() => qr());
    expect(screen.queryByRole('button', { name: 'Użyj kamery tego komputera' })).toBeNull();
  });

  it('shows an error with a retry when the code request fails', async () => {
    codeReply = () => Promise.resolve(json(500, { error: 'internal_error', message: 'Boom' }));
    renderDialog();
    const alert = await vi.waitFor(() => screen.getByRole('alert'));
    expect(alert.querySelector('svg')).not.toBeNull();
    codeReply = null;
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    await vi.waitFor(() => qr());
  });

  it('closes from the close button', async () => {
    const { onClose } = renderDialog();
    await vi.waitFor(() => qr());
    fireEvent.click(screen.getByRole('button', { name: 'Zamknij' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
