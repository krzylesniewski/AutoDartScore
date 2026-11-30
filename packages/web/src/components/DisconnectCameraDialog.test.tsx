import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisconnectCameraDialog } from './DisconnectCameraDialog';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

let reply: () => Promise<Response>;
let requests: { url: string; method: string }[];

beforeEach(() => {
  requests = [];
  reply = () => Promise.resolve(new Response(null, { status: 204 }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      requests.push({ url, method: init.method ?? 'GET' });
      return reply();
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDialog() {
  const handlers = { onDisconnected: vi.fn(), onCancel: vi.fn() };
  render(<DisconnectCameraDialog cameraId="c 1" {...handlers} />);
  return handlers;
}

describe('DisconnectCameraDialog', () => {
  it('asks before disconnecting and disables the buttons while the request runs', async () => {
    let finish: (response: Response) => void = () => undefined;
    reply = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const { onDisconnected } = renderDialog();
    expect(screen.getByRole('dialog', { name: 'Odłączyć telefon?' })).toBeTruthy();
    const confirm = screen.getByRole('button', { name: 'Odłącz' });
    fireEvent.click(confirm);
    expect(confirm.hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Anuluj' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(confirm);
    expect(requests).toEqual([{ url: '/api/cameras/c%201', method: 'DELETE' }]);

    finish(new Response(null, { status: 204 }));
    await vi.waitFor(() => expect(onDisconnected).toHaveBeenCalledTimes(1));
  });

  it('treats a 404 as already disconnected', async () => {
    reply = () => Promise.resolve(json(404, { error: 'not_found', message: 'Camera not found' }));
    const { onDisconnected } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Odłącz' }));
    await vi.waitFor(() => expect(onDisconnected).toHaveBeenCalledTimes(1));
  });

  it('shows an error and enables the buttons again after another failure', async () => {
    reply = () => Promise.reject(new TypeError('Failed to fetch'));
    const { onDisconnected } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Odłącz' }));
    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Odłącz' }).hasAttribute('disabled')).toBe(false);
    expect(onDisconnected).not.toHaveBeenCalled();
  });

  it('cancels without a request', () => {
    const { onCancel } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(0);
  });
});
