import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeleteCameraPhotosDialog } from './DeleteCameraPhotosDialog';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const EXPORT_ID = '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69';
const URL_OF_EXPORT = `/api/cameras/c1/photos/exports/${EXPORT_ID}`;
const RECORD = { id: EXPORT_ID, cameraId: 'c1', createdAt: '2026-12-01T18:30:00.000Z', photos: 42, bytes: 4_404_019 };

let recordReply: () => Promise<Response>;
let deleteReply: () => Promise<Response>;
let requests: { url: string; method: string }[];

beforeEach(() => {
  requests = [];
  recordReply = () => Promise.resolve(json(200, RECORD));
  deleteReply = () => Promise.resolve(json(200, { photos: 42, bytes: 4_404_019 }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      requests.push({ url, method });
      return method === 'DELETE' ? deleteReply() : recordReply();
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDialog() {
  const handlers = { onDeleted: vi.fn(), onCancel: vi.fn() };
  render(<DeleteCameraPhotosDialog cameraId="c1" exportId={EXPORT_ID} {...handlers} />);
  return handlers;
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

describe('DeleteCameraPhotosDialog', () => {
  it('loads the export and shows the photo count and the freed space', async () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: 'Usunąć pobrane zdjęcia?' });
    expect(button('Usuń').disabled).toBe(true);
    expect(await screen.findByText('Usunie zdjęcia: 42 · zwolni 4,2 MB')).toBeTruthy();
    expect(dialog.textContent).toContain('Zdjęcia zrobione później zostaną.');
    expect(button('Usuń').disabled).toBe(false);
    expect(requests).toEqual([{ url: URL_OF_EXPORT, method: 'GET' }]);
  });

  it('deletes on confirm and disables the buttons while the request runs', async () => {
    let finish: (response: Response) => void = () => undefined;
    deleteReply = () =>
      new Promise((resolve) => {
        finish = resolve;
      });
    const { onDeleted } = renderDialog();
    await screen.findByText('Usunie zdjęcia: 42 · zwolni 4,2 MB');
    fireEvent.click(button('Usuń'));
    expect(requests).toContainEqual({ url: URL_OF_EXPORT, method: 'DELETE' });
    expect(button('Usuń').disabled).toBe(true);
    expect(button('Anuluj').disabled).toBe(true);
    finish(json(200, { photos: 42, bytes: 4_404_019 }));
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  });

  it('sends nothing on cancel', async () => {
    const { onCancel, onDeleted } = renderDialog();
    await screen.findByText('Usunie zdjęcia: 42 · zwolni 4,2 MB');
    fireEvent.click(button('Anuluj'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDeleted).not.toHaveBeenCalled();
    expect(requests.some((request) => request.method === 'DELETE')).toBe(false);
  });

  it('shows a notice when the export cannot be loaded and keeps Anuluj working', async () => {
    recordReply = () => Promise.resolve(json(404, { error: 'not_found', message: 'Photo export not found' }));
    const { onCancel } = renderDialog();
    expect((await screen.findByRole('alert')).textContent).not.toBe('');
    expect(button('Usuń').disabled).toBe(true);
    fireEvent.click(button('Anuluj'));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows a notice when the delete fails and lets the user try again', async () => {
    deleteReply = () => Promise.resolve(json(503, { error: 'photos_disabled', message: 'Photo storage is not configured' }));
    const { onDeleted } = renderDialog();
    await screen.findByText('Usunie zdjęcia: 42 · zwolni 4,2 MB');
    fireEvent.click(button('Usuń'));
    expect((await screen.findByRole('alert')).textContent).not.toBe('');
    expect(onDeleted).not.toHaveBeenCalled();
    expect(button('Usuń').disabled).toBe(false);
    expect(button('Anuluj').disabled).toBe(false);
  });

  it('says when nothing is left and disables Usuń', async () => {
    recordReply = () => Promise.resolve(json(200, { ...RECORD, photos: 0, bytes: 0 }));
    renderDialog();
    expect(await screen.findByText('Na serwerze nie ma już zdjęć z tego pliku ZIP.')).toBeTruthy();
    expect(button('Usuń').disabled).toBe(true);
  });
});
