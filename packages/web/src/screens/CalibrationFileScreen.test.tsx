import { CameraCalibration } from '@autoscore/schema';
import { CALIBRATION_BOARD_POINTS } from '@autoscore/vision';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBoardDetectionRunner } from '../camera/board-detection-runner';
import { CalibrationFileScreen } from './CalibrationFileScreen';

vi.mock('../camera/board-detection-runner', () => ({ createBoardDetectionRunner: vi.fn() }));

// SOI i segment SOF0 z rozmiarem 1000×800. Rozmiar czyta prawdziwy jpegSize.
function jpegFile(name: string, width = 1000, height = 800): File {
  const bytes = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03];
  return new File([new Uint8Array([...bytes, ...new Array<number>(11).fill(0)])], name, { type: 'image/jpeg' });
}

// Zdjęcie 1000×800 pokazane w skali 1/2. Tarcza na wprost, środek w (500, 400), 2 px na mm.
const TAPS = CALIBRATION_BOARD_POINTS.map(({ x, y }) => ({
  x: Math.round((500 + 2 * x) * 10) / 10,
  y: Math.round((400 - 2 * y) * 10) / 10,
}));

let created: Blob[];
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  created = [];
  fetchMock = vi.fn(() => Promise.reject(new Error('no API calls expected')));
  vi.stubGlobal('fetch', fetchMock);
  // jsdom nie ma createObjectURL ani revokeObjectURL, więc nie da się ich podmienić przez spyOn.
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn((blob: Blob) => {
      created.push(blob);
      return `blob:test/${created.length}`;
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  // jsdom nie nawiguje, więc kliknięcie w link pobierania tylko się odnotowuje.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});

afterEach(() => {
  Reflect.deleteProperty(URL, 'createObjectURL');
  Reflect.deleteProperty(URL, 'revokeObjectURL');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function pick(file: File): void {
  fireEvent.change(screen.getByLabelText('Wczytaj zdjęcie (JPEG)'), { target: { files: [file] } });
}

async function photo(): Promise<HTMLElement> {
  const element = await screen.findByTestId('calibration-photo');
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 500, height: 400 }));
  return element;
}

function tapAll(target: HTMLElement): void {
  for (const { x, y } of TAPS) {
    fireEvent.pointerDown(target, { clientX: x / 2, clientY: y / 2, pointerId: 1, pointerType: 'mouse', button: 0 });
    fireEvent.pointerUp(target, { clientX: x / 2, clientY: y / 2, pointerId: 1, pointerType: 'mouse', button: 0 });
  }
}

function downloadButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Pobierz calibration.json' });
}

describe('CalibrationFileScreen', () => {
  it('loads a JPEG, takes four points and downloads calibration.json with the SOF size', async () => {
    render(<CalibrationFileScreen />);
    expect(screen.getByRole('heading', { level: 1, name: 'Kalibracja z pliku' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '← Ustawienia' }).getAttribute('href')).toBe('#/settings');
    expect(screen.getByRole('navigation', { name: 'Główna nawigacja' })).toBeTruthy();

    pick(jpegFile('board.jpg'));
    const target = await photo();
    expect(screen.getByText('board.jpg · 1000 × 800 px')).toBeTruthy();
    expect(screen.getByText('Zdjęcie jest pokazane bez obrotu z EXIF, tak jak czytają je narzędzia zestawu testowego.')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Zdjęcie tarczy do kalibracji' }).getAttribute('src')).toBe('blob:test/1');
    expect(downloadButton().disabled).toBe(true);

    tapAll(target);
    const checklist = screen.getByRole('list', { name: 'Lista kontrolna' });
    // Tryb pliku daje wzorzec dla automatu, więc zostaje ręczny i bez oceny światła.
    expect(within(checklist).queryByText('Światło')).toBeNull();
    expect(within(checklist).getByText('0,5 mm/px')).toBeTruthy();
    expect(createBoardDetectionRunner).not.toHaveBeenCalled();
    expect(downloadButton().disabled).toBe(false);
    fireEvent.click(downloadButton());

    const json = created.find((blob) => blob.type === 'application/json');
    expect(json).toBeDefined();
    const calibration = CameraCalibration.parse(JSON.parse(await json!.text()));
    expect(calibration.imageWidth).toBe(1000);
    expect(calibration.imageHeight).toBe(800);
    expect(calibration.points).toEqual(TAPS);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the points for a file of the same size and resets them for another size', async () => {
    render(<CalibrationFileScreen />);
    pick(jpegFile('first.jpg'));
    tapAll(await photo());
    expect(downloadButton().disabled).toBe(false);
    // Adres z ekranu, a nie z licznika atrapy, bo spóźniony krok poprzedniego testu może go przesunąć.
    const first = screen.getAllByRole('img', { name: 'Zdjęcie tarczy do kalibracji' })[0]?.getAttribute('src');
    expect(first).toMatch(/^blob:test\//);

    pick(jpegFile('second.jpg'));
    expect(await screen.findByText('second.jpg · 1000 × 800 px')).toBeTruthy();
    expect(downloadButton().disabled).toBe(false);
    await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith(first));

    pick(jpegFile('portrait.jpg', 800, 1000));
    expect(await screen.findByText('portrait.jpg · 800 × 1000 px')).toBeTruthy();
    expect(downloadButton().disabled).toBe(true);
    expect(screen.queryByTestId('calibration-marker-1')).toBeNull();
  });

  it('rejects a file that is not a JPEG and keeps the previous image', async () => {
    render(<CalibrationFileScreen />);
    pick(jpegFile('board.jpg'));
    await photo();
    pick(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'board.png', { type: 'image/png' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Wybierz plik JPEG.');
    expect(screen.getByText('board.jpg · 1000 × 800 px')).toBeTruthy();
  });
});
