import type { CameraCalibration } from '@autoscore/schema';
import { CALIBRATION_BOARD_POINTS, rotateCalibration, type LightingAssessment } from '@autoscore/vision';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCameraCalibration, saveCameraCalibration } from '../api/client';
import { createBoardDetectionRunner, type AutoDetection } from '../camera/board-detection-runner';
import { captureVideoFrame } from '../camera/capture-frame';
import { createWorkerDetectorClient } from '../camera/detector-worker';
import { AUTO_CALIBRATION_GIVE_UP_MS, AUTO_CALIBRATION_SAMPLE_MS } from '../camera/use-auto-calibration';
import { fakeStream, fakeTrack } from '../test/fake-camera';
import { CalibrationStep } from './CalibrationStep';

vi.mock('../api/client', () => ({ getCameraCalibration: vi.fn(), saveCameraCalibration: vi.fn() }));
// jsdom nie ma kanwy ani klatek wideo, więc zdjęcie i wynik automatu podają atrapy.
vi.mock('../camera/capture-frame', () => ({ captureVideoFrame: vi.fn() }));
// Prawdziwy worker detektora to import ?worker z Vite. Testy kroku go nie uruchamiają.
vi.mock('../camera/detector-worker', () => ({ createWorkerDetectorClient: vi.fn() }));
vi.mock('../camera/board-detection-runner', () => ({ createBoardDetectionRunner: vi.fn() }));

// Tarcza na wprost w pełnej klatce 1920×1080, 2 px na mm.
const CALIBRATION: CameraCalibration = {
  imageWidth: 1920,
  imageHeight: 1080,
  points: CALIBRATION_BOARD_POINTS.map(({ x, y }) => ({ x: 960 + 2 * x, y: 540 - 2 * y })) as unknown as CameraCalibration['points'],
};
const OK: LightingAssessment = { status: 'ok', meanLuminance: 120, clippedFraction: 0 };
const DARK: LightingAssessment = { status: 'dark', meanLuminance: 30, clippedFraction: 0 };
const FOUND: AutoDetection = { detection: { status: 'found', calibration: CALIBRATION, quality: 0.9 }, lighting: OK };
const MISSING: AutoDetection = { detection: { status: 'not_found', reason: 'no_board' }, lighting: OK };

// Każda próbka dostaje to, co jest w outcome w chwili wywołania.
let outcome: AutoDetection;
let runners: { dispose: ReturnType<typeof vi.fn> }[];

beforeEach(() => {
  vi.useFakeTimers();
  outcome = MISSING;
  runners = [];
  vi.mocked(createBoardDetectionRunner).mockImplementation(() => {
    const runner = { detect: vi.fn(() => Promise.resolve(outcome)), dispose: vi.fn() };
    runners.push(runner);
    return runner;
  });
  vi.mocked(getCameraCalibration).mockResolvedValue(null);
  vi.mocked(saveCameraCalibration).mockImplementation((_, calibration) => Promise.resolve(calibration));
  vi.mocked(captureVideoFrame).mockResolvedValue({ url: 'blob:still/1', width: 1920, height: 1080 });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(URL, 'revokeObjectURL');
});

function renderStep() {
  return render(
    <CalibrationStep
      stream={{ status: 'live', stream: fakeStream(fakeTrack()) }}
      cameraId="0123456789abcdef"
      token="cam-1"
      screenMayDim={false}
      onCollect={vi.fn()}
    />,
  );
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name });
}

describe('CalibrationStep automatic mode', () => {
  it('searches, then shows the grid, four checklist items and saves the full-frame calibration', async () => {
    renderStep();
    expect(screen.getByText('Szukam tarczy…')).toBeTruthy();
    expect(screen.queryByTestId('calibration-overlay')).toBeNull();
    expect(button('Zapisz ustawienie').disabled).toBe(true);

    outcome = FOUND;
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    expect(screen.getByText('Tarcza znaleziona')).toBeTruthy();
    expect(screen.getByTestId('calibration-overlay')).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Lista kontrolna' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(within(list).getByText('Światło')).toBeTruthy();
    expect(within(list).getByText('Dokładność odczytu')).toBeTruthy();
    expect(within(list).getByText('0,5 mm/px')).toBeTruthy();

    fireEvent.click(button('Zapisz ustawienie'));
    await flush();
    expect(saveCameraCalibration).toHaveBeenCalledWith('0123456789abcdef', CALIBRATION, 'cam-1');
    expect(screen.getByText('Ustawienie zapisane')).toBeTruthy();

    // Kolejne wyniki automatu nie kasują informacji o zapisie.
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    expect(screen.getByText('Ustawienie zapisane')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zbieraj zdjęcia' })).toBeTruthy();
  });

  it('checks darts on the saved calibration with „Sprawdź lotkę” and goes back to the step', async () => {
    renderStep();
    expect(screen.queryByRole('button', { name: 'Sprawdź lotkę' })).toBeNull();
    outcome = FOUND;
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    fireEvent.click(button('Zapisz ustawienie'));
    await flush();

    fireEvent.click(button('Sprawdź lotkę'));
    expect(screen.getByRole('region', { name: 'Sprawdź lotkę' })).toBeTruthy();
    expect(screen.getByText('Wbij lotkę w tarczę i odsuń rękę.')).toBeTruthy();
    expect(createWorkerDetectorClient).not.toHaveBeenCalled();

    fireEvent.click(button('Zakończ sprawdzanie'));
    expect(screen.queryByRole('region', { name: 'Sprawdź lotkę' })).toBeNull();
    expect(screen.getByText('Ustawienie zapisane')).toBeTruthy();
  });

  it('saves the rotated calibration after „20 nie tutaj” and clears the saved note', async () => {
    renderStep();
    outcome = FOUND;
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    fireEvent.click(button('Zapisz ustawienie'));
    await flush();
    expect(screen.getByText('Ustawienie zapisane')).toBeTruthy();

    fireEvent.click(button('20 nie tutaj'));
    expect(screen.queryByText('Ustawienie zapisane')).toBeNull();
    fireEvent.click(button('Zapisz ustawienie'));
    await flush();
    expect(saveCameraCalibration).toHaveBeenLastCalledWith('0123456789abcdef', rotateCalibration(CALIBRATION, 1), 'cam-1');
  });

  it('says the board is not visible and asks to check the frame after the give-up time', async () => {
    renderStep();
    await advance(AUTO_CALIBRATION_GIVE_UP_MS);
    expect(screen.getByRole('alert').textContent).toBe('Nie widzę tarczy. Popraw pozycje z NOK poniżej albo wskaż punkty ręcznie.');
    expect(screen.getByText('Szukam tarczy…')).toBeTruthy();
  });

  it('lists what the camera sees with OK or NOK and a hint for the failed check', async () => {
    outcome = { ...MISSING, lighting: DARK };
    renderStep();
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    const list = screen.getByRole('list', { name: 'Co widzi kamera' });
    const rows = within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent);
    expect(rows).toEqual([
      'Tarcza w obrazieNOKnie widzę tarczy: skieruj na nią kamerę, ustaw ostrość, usuń odblaski',
      'Cała tarcza w kadrze–sprawdzę, gdy punkty wyżej będą OK',
      'Wiadomo, gdzie jest 20–sprawdzę, gdy punkty wyżej będą OK',
      'ŚwiatłoNOKza ciemno: doświetl tarczę',
    ]);
  });

  it.each([
    [
      'partial',
      [
        'Tarcza w obrazieOKw normie',
        'Cała tarcza w kadrzeNOKtarcza wychodzi poza kadr: obróć albo odsuń kamerę, żeby był widoczny cały pierścień double',
        'Wiadomo, gdzie jest 20–sprawdzę, gdy punkty wyżej będą OK',
      ],
    ],
    [
      'ambiguous',
      [
        'Tarcza w obrazieOKw normie',
        'Cała tarcza w kadrzeOKw normie',
        'Wiadomo, gdzie jest 20NOKnie wiem, gdzie jest 20: ustaw kamerę tak, żeby 20 było u góry obrazu',
      ],
    ],
  ] as const)('marks the checks for a %s board', async (reason, rows) => {
    outcome = { detection: { status: 'not_found', reason }, lighting: OK };
    renderStep();
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    const list = screen.getByRole('list', { name: 'Co widzi kamera' });
    const shown = within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent);
    expect(shown).toEqual([...rows, 'ŚwiatłoOKw normie']);
  });

  it('hides the search list once the board is found', async () => {
    renderStep();
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    expect(screen.getByRole('list', { name: 'Co widzi kamera' })).toBeTruthy();
    outcome = FOUND;
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    expect(screen.queryByRole('list', { name: 'Co widzi kamera' })).toBeNull();
  });

  it('opens the editor prefilled with the automatic points after „Wskażę ręcznie” and a capture', async () => {
    renderStep();
    outcome = FOUND;
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    fireEvent.click(button('Wskażę ręcznie'));
    expect(runners[0]?.dispose).toHaveBeenCalled();
    expect(screen.queryByText('Tarcza znaleziona')).toBeNull();

    fireEvent.click(button('Zrób zdjęcie tarczy'));
    await flush();
    expect(screen.getByTestId('calibration-photo')).toBeTruthy();
    CALIBRATION.points.forEach((point, index) => {
      const marker = screen.getByTestId(`calibration-marker-${index + 1}`);
      expect({ x: Number(marker.getAttribute('data-x')), y: Number(marker.getAttribute('data-y')) }).toEqual(point);
    });
    expect(screen.getByText('Wszystkie punkty ustawione. Wybierz punkt, żeby go poprawić.')).toBeTruthy();
    // Sampling stoi w trybie ręcznym.
    await advance(10 * AUTO_CALIBRATION_SAMPLE_MS);
    expect(runners).toHaveLength(1);
  });

  it('returns to the automatic view with „Znajdź automatycznie” and keeps the rotation', async () => {
    renderStep();
    outcome = FOUND;
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    fireEvent.click(button('20 nie tutaj'));
    fireEvent.click(button('Wskażę ręcznie'));
    fireEvent.click(button('Zrób zdjęcie tarczy'));
    await flush();
    expect(screen.getByTestId('calibration-photo')).toBeTruthy();

    fireEvent.click(button('Znajdź automatycznie'));
    expect(screen.queryByTestId('calibration-photo')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zrób zdjęcie tarczy' })).toBeNull();
    expect(screen.getByText('Tarcza znaleziona')).toBeTruthy();
    expect(runners).toHaveLength(2);
    await advance(AUTO_CALIBRATION_SAMPLE_MS);
    fireEvent.click(button('Zapisz ustawienie'));
    await flush();
    expect(saveCameraCalibration).toHaveBeenLastCalledWith('0123456789abcdef', rotateCalibration(CALIBRATION, 1), 'cam-1');
  });
});
