import type { CameraCalibration } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorkerDetectorClient } from '../camera/detector-worker';
import { usePhotoCollector, type PhotoCollector } from '../camera/use-photo-collector';
import { CameraReview, type CameraReviewProps } from './CameraReview';
import { CameraWorkMode } from './CameraWorkMode';

vi.mock('../camera/use-photo-collector', () => ({ usePhotoCollector: vi.fn() }));
vi.mock('../camera/detector-worker', () => ({ createWorkerDetectorClient: vi.fn() }));
// Atrapa bez socketu. Własne testy CameraReview sprawdzają okno.
vi.mock('./CameraReview', () => ({
  CameraReview: vi.fn((props: CameraReviewProps) => <div data-testid="camera-review" data-match={props.matchId ?? ''} />),
}));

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

const IDLE: PhotoCollector = {
  match: null,
  liveHits: false,
  sizeMismatch: false,
  lastPhoto: null,
  sent: 0,
  pending: 0,
  failed: 0,
  hits: { sent: 0, pending: 0, failed: 0 },
  lastRead: null,
};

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
  it('gives the review window no match while none is active', () => {
    renderWorkMode();
    expect(vi.mocked(CameraReview).mock.lastCall?.[0]).toEqual({ matchId: null, token: 'cam-1' });
  });

  it('gives the review window the active match and the camera token before the preview', () => {
    collector({ match: { id: 'm_42' } });
    renderWorkMode();
    expect(vi.mocked(CameraReview).mock.lastCall?.[0]).toEqual({ matchId: 'm_42', token: 'cam-1' });
    const review = screen.getByTestId('camera-review');
    const preview = screen.getByLabelText('Podgląd kamery');
    expect(review.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('passes the camera, the token, the calibration, the live stream and the worker detector to the collector', () => {
    renderWorkMode();
    expect(vi.mocked(usePhotoCollector).mock.calls[0]?.[0]).toMatchObject({
      live: true,
      cameraId: '0123456789abcdef',
      token: 'cam-1',
      calibration,
      detector: createWorkerDetectorClient,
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

  it('shows the match, the counts with icons and the last dart photo with its series and dart', () => {
    collector({
      match: { id: 'm1' },
      sent: 12,
      pending: 2,
      failed: 1,
      lastPhoto: { url: 'blob:photo/1', series: 7, dart: 2 },
    });
    renderWorkMode();
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Mecz w trakcie',
      'Wysłane zdjęcia: 12',
      'Czeka na wysłanie: 2',
      'Nie wysłano: 1',
      'Rzuty z kamery wyłączone na laptopie. Telefon tylko robi zdjęcia.',
    ]);
    for (const item of items) {
      expect(item.querySelector('svg')).not.toBeNull();
    }
    expect(screen.getByRole('img', { name: 'Ostatnie zdjęcie' }).getAttribute('src')).toBe('blob:photo/1');
    expect(screen.getByText('Seria 7 · lotka 2')).toBeTruthy();
  });

  it('keeps the photo hint while the switch is off', () => {
    collector({ match: { id: 'm1' }, liveHits: false });
    renderWorkMode();
    expect(screen.getByText(/Wynik dalej wpisujesz na laptopie\./)).toBeTruthy();
  });

  it('says that hits go to the match, counts them and shows the last read under the last photo', () => {
    collector({
      match: { id: 'm1' },
      liveHits: true,
      lastPhoto: { url: 'blob:photo/1', series: 2, dart: 1 },
      hits: { sent: 4, pending: 1, failed: 2 },
      lastRead: { hit: { segment: 20, multiplier: 3 }, confidence: 0.874 },
    });
    renderWorkMode();
    expect(screen.getByText(/rozpoznaje pole i wysyła trafienie do gry/)).toBeTruthy();
    expect(screen.queryByText(/Wynik dalej wpisujesz na laptopie\./)).toBeNull();
    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent).slice(-4)).toEqual([
      'Rzuty z kamery idą do gry',
      'Wysłane trafienia: 4',
      'Trafienia czekają na wysłanie: 1',
      'Nie wysłano trafień: 2',
    ]);
    for (const item of items) {
      expect(item.querySelector('svg')).not.toBeNull();
    }
    const read = screen.getByText('Odczyt: T20 · pewność 87 %');
    const photo = screen.getByRole('img', { name: 'Ostatnie zdjęcie' });
    expect(photo.compareDocumentPosition(read) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the live hint only with an active match and hides zero hit counts', () => {
    collector({ liveHits: true });
    renderWorkMode();
    expect(screen.getByText(/Wynik dalej wpisujesz na laptopie\./)).toBeTruthy();
    expect(screen.getByText('Rzuty z kamery idą do gry')).toBeTruthy();
    expect(screen.queryByText(/trafie/)).toBeNull();
  });

  it('says when the last dart had no read field', () => {
    collector({ match: { id: 'm1' }, liveHits: true, lastRead: { hit: null, confidence: 0 } });
    renderWorkMode();
    expect(screen.getByText('Nie odczytano pola')).toBeTruthy();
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
