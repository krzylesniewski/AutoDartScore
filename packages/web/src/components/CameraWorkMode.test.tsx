import type { CameraCalibration } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePhotoCollector, type PhotoCollector } from '../camera/use-photo-collector';
import { CameraWorkMode } from './CameraWorkMode';

vi.mock('../camera/use-photo-collector', () => ({ usePhotoCollector: vi.fn() }));

const calibration: CameraCalibration = {
  imageWidth: 1920,
  imageHeight: 1080,
  points: [
    { x: 960, y: 200 },
    { x: 1300, y: 540 },
    { x: 960, y: 880 },
    { x: 620, y: 540 },
  ],
};

const IDLE: PhotoCollector = { match: null, sizeMismatch: false, lastPhoto: null, sent: 0, pending: 0, failed: 0, unlabelled: 0 };

function collector(state: Partial<PhotoCollector>): void {
  vi.mocked(usePhotoCollector).mockReturnValue({ ...IDLE, ...state });
}

function renderWorkMode(overrides: { stream?: MediaStream | null; screenMayDim?: boolean; onBack?: () => void } = {}) {
  const onBack = overrides.onBack ?? vi.fn();
  render(
    <CameraWorkMode
      stream={overrides.stream === undefined ? ({ id: 's1' } as unknown as MediaStream) : overrides.stream}
      cameraId="0123456789abcdef"
      token="cam-1"
      calibration={calibration}
      screenMayDim={overrides.screenMayDim ?? false}
      onBack={onBack}
    />,
  );
  return onBack;
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  collector({});
});

afterEach(() => {
  vi.mocked(usePhotoCollector).mockReset();
  vi.restoreAllMocks();
});

describe('CameraWorkMode', () => {
  it('passes the camera, the token, the calibration and the live stream to the collector', () => {
    renderWorkMode();
    expect(vi.mocked(usePhotoCollector).mock.calls[0]?.[0]).toMatchObject({
      live: true,
      cameraId: '0123456789abcdef',
      token: 'cam-1',
      calibration,
    });
  });

  it('shows the live preview inline and muted', () => {
    const stream = { id: 's1' } as unknown as MediaStream;
    renderWorkMode({ stream });
    const video = screen.getByLabelText<HTMLVideoElement>('Podgląd kamery');
    expect(video.srcObject).toBe(stream);
    expect(video.muted).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
  });

  it('says that no match is in progress and that nothing was sent yet', () => {
    renderWorkMode();
    const list = screen.getByRole('list');
    expect(within(list).getByText('Brak meczu w trakcie. Zdjęcia ruszą, gdy na laptopie zacznie się mecz.')).toBeTruthy();
    expect(within(list).getByText('Wysłane zdjęcia: 0')).toBeTruthy();
    expect(within(list).queryByText(/Czeka na wysłanie/)).toBeNull();
    expect(within(list).queryByText(/Nie wysłano/)).toBeNull();
    expect(screen.getByText('Jeszcze nie ma zdjęcia.')).toBeTruthy();
  });

  it('shows the match turn, the counts with icons and the last dart photo with its caption', () => {
    collector({
      match: { id: 'm1', turn: 7, photographedTurn: 6 },
      sent: 12,
      pending: 2,
      failed: 1,
      unlabelled: 4,
      lastPhoto: { url: 'blob:photo/1', turn: 7, dart: 2 },
    });
    renderWorkMode();
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Mecz w trakcie · tura 7',
      'Wysłane zdjęcia: 12',
      'Czeka na wysłanie: 2',
      'Nie wysłano: 1',
      'Bez pewnego numeru tury, niewysłane: 4',
    ]);
    for (const item of items) {
      expect(item.querySelector('svg')).not.toBeNull();
    }
    expect(screen.getByRole('img', { name: 'Ostatnie zdjęcie' }).getAttribute('src')).toBe('blob:photo/1');
    expect(screen.getByText('Tura 7 · lotka 2')).toBeTruthy();
  });

  it.each([
    [3, 0, 'Tura 3 · pusta tarcza'],
    ['pending', 0, 'Pusta tarcza · tura po wyjęciu lotek'],
    ['pending', 2, 'Lotka 2 · tura po wyjęciu lotek'],
    [null, 0, 'Pusta tarcza · bez numeru tury'],
    [null, 3, 'Lotka 3 · bez numeru tury'],
  ] as const)('captions a photo with turn %s and dart %i as %s', (turn, dart, text) => {
    collector({ match: { id: 'm1', turn: 3, photographedTurn: null }, lastPhoto: { url: 'blob:photo/2', turn, dart } });
    renderWorkMode();
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('warns about a size mismatch and a screen that may dim', () => {
    collector({ sizeMismatch: true });
    renderWorkMode({ screenMayDim: true });
    expect(screen.getByRole('alert').textContent).toBe('Obraz kamery nie pasuje do kalibracji. Skalibruj tarczę ponownie.');
    expect(screen.getByRole('status').textContent).toContain('Ekran może zgasnąć.');
  });

  it('asks to start the camera without a stream and reports it to the collector', () => {
    renderWorkMode({ stream: null });
    expect(screen.getByRole('alert').textContent).toBe('Najpierw włącz kamerę w kroku „Kadr”.');
    expect(vi.mocked(usePhotoCollector).mock.calls[0]?.[0].live).toBe(false);
  });

  it('goes back to the settings with a large enough button', () => {
    const onBack = renderWorkMode();
    const back = screen.getByRole('button', { name: 'Wróć do ustawień' });
    expect(back.className).toContain('min-h-11');
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
