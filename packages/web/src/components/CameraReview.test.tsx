import type { MatchSnapshot, ReviewedThrow } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getThrowPhotoAsCamera } from '../api/client';
import { useCameraReview, type CameraReview as CameraReviewState } from '../camera/use-camera-review';
import { reviewedThrow, snapshot } from '../test/snapshots';
import { CameraReview } from './CameraReview';

vi.mock('../camera/use-camera-review', () => ({ useCameraReview: vi.fn() }));
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  getThrowPhotoAsCamera: vi.fn(),
}));

const T20 = { segment: 20, multiplier: 3 } as const;
const S5 = { segment: 5, multiplier: 1 } as const;
const counted = reviewedThrow('t_1', { value: T20 });
const uncertain = reviewedThrow('t_2', {
  sequence: 1,
  source: 'camera-1',
  confidence: 0.4,
  value: S5,
  status: 'pending',
  scoring: 'waiting',
  review: {
    reason: 'near_wire',
    flaggedBy: 'system',
    candidates: [
      { segment: 5, multiplier: 1, probability: 0.48 },
      { segment: 20, multiplier: 1, probability: 0.31 },
      { segment: 1, multiplier: 1, probability: 0.12 },
    ],
    resolved: null,
  },
});
const awaiting = snapshot({ id: 'm_42', eventSeq: 6, currentDarts: [T20], lastTurnThrows: [counted, uncertain], awaitingReview: true });
const verified: ReviewedThrow = {
  ...uncertain,
  value: { segment: 1, multiplier: 1 },
  status: 'confirmed',
  scoring: 'counted',
  review: {
    reason: 'near_wire',
    flaggedBy: 'system',
    candidates: [],
    resolved: { segment: 1, multiplier: 1, by: 'player', at: '2026-10-15T18:31:00.000Z' },
  },
};
const resolvedState = snapshot({
  id: 'm_42',
  eventSeq: 7,
  currentDarts: [T20, { segment: 1, multiplier: 1 }],
  lastTurnThrows: [counted, verified],
});

let sendVerify: ReturnType<typeof vi.fn<CameraReviewState['sendVerify']>>;

function hook(overrides: Partial<CameraReviewState> = {}): void {
  vi.mocked(useCameraReview).mockReturnValue({
    state: awaiting,
    connection: 'open',
    busy: false,
    error: null,
    resolved: null,
    sendVerify,
    ...overrides,
  });
}

function renderReview(state: Partial<CameraReviewState> = {}) {
  hook(state);
  const view = render(<CameraReview matchId="m_42" token="cam-1" />);
  const rerender = (next: Partial<CameraReviewState>) => {
    hook(next);
    view.rerender(<CameraReview matchId="m_42" token="cam-1" />);
  };
  return { rerender };
}

function uncertainWindow(): HTMLElement {
  return screen.getByRole('dialog', { name: 'Lotka 2' });
}

beforeEach(() => {
  sendVerify = vi.fn<CameraReviewState['sendVerify']>();
});

afterEach(() => {
  vi.mocked(useCameraReview).mockReset();
  localStorage.clear();
});

describe('CameraReview', () => {
  it('shows the dart photo loaded with the camera token', async () => {
    class LoadedImage {
      naturalWidth = 748;
      naturalHeight = 748;
      onload: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', LoadedImage);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:dart/2') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    vi.mocked(getThrowPhotoAsCamera).mockResolvedValue(new Blob([new Uint8Array([0xff, 0xd8])]));
    const photoId = '0b8f7a52-6d55-4c1e-9d2a-1f0e3c4b5a69';
    const withPhoto = { ...uncertain, photoId, review: { ...uncertain.review!, tip: { x: 374, y: 374 } } };
    try {
      renderReview({ state: { ...awaiting, lastTurnThrows: [counted, withPhoto] } });
      const photo = await within(uncertainWindow()).findByRole('img', { name: 'Zdjęcie lotki 2 z kamery' });
      expect(photo.querySelector('image')?.getAttribute('href')).toBe('blob:dart/2');
      expect(vi.mocked(getThrowPhotoAsCamera)).toHaveBeenCalledWith('m_42', 't_2', 'cam-1');
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(URL, 'createObjectURL');
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it('passes the match and the camera token to the hook', () => {
    renderReview();
    expect(vi.mocked(useCameraReview).mock.lastCall?.[0]).toEqual({ matchId: 'm_42', token: 'cam-1' });
  });

  it('renders nothing without a state', () => {
    hook({ state: null, connection: 'closed', resolved: { throwId: 't_2', dartNumber: 2, label: '1' } });
    const { container } = render(<CameraReview matchId={null} token="cam-1" />);
    expect(container.innerHTML).toBe('');
  });

  it('opens the window by itself for a pending dart', () => {
    hook();
    render(<CameraReview matchId="m_42" token="cam-1" />);
    expect(within(uncertainWindow()).getByText('Kamera widzi 5, ale nie jest pewna. Wybierz właściwe pole.')).toBeTruthy();
    expect(within(uncertainWindow()).getAllByRole('button', { name: /%/ })).toHaveLength(3);
    expect(within(uncertainWindow()).getByRole('button', { name: 'Pudło lub odbita' })).toBeTruthy();
    expect(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' })).toBeTruthy();
  });

  it('verifies a clicked candidate and closes the window', () => {
    renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: /^2031%/ }));
    expect(sendVerify).toHaveBeenCalledExactlyOnceWith('t_2', { segment: 20, multiplier: 1 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('verifies a miss for Pudło lub odbita', () => {
    renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Pudło lub odbita' }));
    expect(sendVerify).toHaveBeenCalledExactlyOnceWith('t_2', { segment: 0, multiplier: 0 });
  });

  it('verifies the keypad hit after Inne pole and leaves correction mode', () => {
    renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Wpisz na klawiaturze właściwe pole lotki 2.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'T' }));
    fireEvent.click(screen.getByRole('button', { name: '19' }));
    expect(sendVerify).toHaveBeenCalledExactlyOnceWith('t_2', { segment: 19, multiplier: 3 });
    expect(screen.queryByText('Wpisz na klawiaturze właściwe pole lotki 2.')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Klawiatura' })).toBeNull();
  });

  it('offers no Cofnij and no Reszta Miss on the phone keypad', () => {
    renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    expect(screen.getByRole('button', { name: 'Miss' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cofnij' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reszta Miss' })).toBeNull();
  });

  it('leaves correction mode on Anuluj without a verify', () => {
    renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    fireEvent.click(screen.getByRole('button', { name: 'Anuluj' }));
    expect(screen.queryByText('Wpisz na klawiaturze właściwe pole lotki 2.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Miss' })).toBeNull();
    expect(sendVerify).not.toHaveBeenCalled();
  });

  it('reopens the window after Zamknij from a 44 px button', () => {
    renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Zamknij' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sendVerify).not.toHaveBeenCalled();
    const reopen = screen.getByRole('button', { name: 'Lotka 2: do potwierdzenia' });
    expect(reopen.className).toContain('min-h-11');
    expect(reopen.querySelector('svg')).toBeTruthy();
    fireEvent.click(reopen);
    expect(uncertainWindow()).toBeTruthy();
  });

  it('closes the window and shows the pick of another device', () => {
    const { rerender } = renderReview();
    expect(uncertainWindow()).toBeTruthy();
    rerender({ state: resolvedState, resolved: { throwId: 't_2', dartNumber: 2, label: '1' } });
    expect(screen.queryByRole('dialog')).toBeNull();
    const notice = screen.getByText('Lotka 2: wybrano 1 na innym urządzeniu.');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.querySelector('svg')).toBeTruthy();
  });

  it('ends correction mode when the dart is resolved elsewhere', () => {
    const { rerender } = renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    rerender({ state: resolvedState, resolved: { throwId: 't_2', dartNumber: 2, label: '1' } });
    expect(screen.queryByText('Wpisz na klawiaturze właściwe pole lotki 2.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Miss' })).toBeNull();
  });

  it('shows the resolved notice after the match ended', () => {
    const finished: MatchSnapshot = { ...resolvedState, finished: true, status: 'finished' };
    renderReview({ state: finished, resolved: { throwId: 't_2', dartNumber: null, label: 'D16' } });
    expect(screen.getByText('Wybrano D16 na innym urządzeniu.')).toBeTruthy();
  });

  it.each([
    ['busy', { busy: true }],
    ['disconnected', { connection: 'closed' as const }],
  ])('disables the choices while %s', (_name, state) => {
    renderReview(state);
    for (const name of [/^2031%/, 'Pudło lub odbita', 'Inne pole']) {
      expect(within(uncertainWindow()).getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
    expect(within(uncertainWindow()).getByRole<HTMLButtonElement>('button', { name: 'Zamknij' }).disabled).toBe(false);
  });

  it('disables the correction keypad while busy', () => {
    const { rerender } = renderReview();
    fireEvent.click(within(uncertainWindow()).getByRole('button', { name: 'Inne pole' }));
    rerender({ busy: true });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '19' }).disabled).toBe(true);
  });

  it('shows the lost connection and an error with their text', () => {
    renderReview({ connection: 'closed', error: 'Nie udało się zapisać weryfikacji rzutki' });
    expect(screen.getByText('Brak połączenia z serwerem. Łączę ponownie…')).toBeTruthy();
    expect(screen.getByText('Nie udało się zapisać weryfikacji rzutki')).toBeTruthy();
  });

  it.each(['finished', 'abandoned'] as const)('opens no window for a %s match', (status) => {
    renderReview({ state: { ...awaiting, status, finished: status === 'finished' } });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lotka 2: do potwierdzenia' })).toBeNull();
  });
});
