import { CALIBRATION_BOARD_POINTS } from '@autoscore/vision';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureVideoFrame } from '../camera/capture-frame';
import { BACK_CAMERA_CONSTRAINTS } from '../camera/use-camera-stream';
import { UNAUTHORIZED_EVENT } from '../api/session';
import {
  fakeSentinel,
  fakeStream,
  fakeTrack,
  installMediaDevices,
  type FakeTrack,
  installWakeLock,
  namedError,
  resetCameraGlobals,
  setSecureContext,
  setVisibility,
} from '../test/fake-camera';
import { CameraScreen } from './CameraScreen';

// jsdom nie ma kanwy ani klatek wideo, więc zdjęcie z kamery podaje atrapa.
vi.mock('../camera/capture-frame', () => ({ captureVideoFrame: vi.fn() }));
// Prawdziwy worker detektora to import ?worker z Vite. Testy kroku go nie uruchamiają.
vi.mock('../camera/detector-worker', () => ({ createWorkerDetectorClient: vi.fn() }));
// Ocena światła w trybie ręcznym czyta kanwę, której jsdom nie ma.
vi.mock('../camera/lighting-frame', () => ({ readLightingFrame: () => null }));
// Automat w tych testach nigdy nie znajduje tarczy, więc kalibracja idzie ścieżką „Wskażę ręcznie”.
vi.mock('../camera/board-detection-runner', () => ({
  createBoardDetectionRunner: () => ({
    detect: () =>
      Promise.resolve({
        detection: { status: 'not_found', reason: 'no_board' },
        lighting: { status: 'ok', meanLuminance: 120, clippedFraction: 0 },
      }),
    dispose: () => undefined,
  }),
}));

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const camera = {
  id: '0123456789abcdef',
  name: null,
  pairedAt: '2026-11-30T18:00:00.000Z',
  lastSeenAt: '2026-11-30T18:00:00.000Z',
  liveHits: true,
};
const INVALID = 'Kod wygasł albo został już użyty. Na laptopie wybierz „Nowy kod” i zeskanuj go ponownie.';
const DISCONNECTED = 'Kamera została odłączona. Sparuj ją ponownie w ustawieniach na laptopie.';
const WAKE_LOCK = 'Ekran może zgasnąć. Wyłącz automatyczną blokadę: Ustawienia → Ekran i jasność → Automatyczna blokada → Nigdy.';

interface Call {
  url: string;
  method: string;
  body: unknown;
  authorization: string | null;
}

let calls: Call[];
let pairReply: () => Promise<Response>;
let meReply: () => Promise<Response>;
let calibrationGetReply: () => Promise<Response>;
let calibrationPutReply: (body: unknown) => Promise<Response>;
let unauthorized: ReturnType<typeof vi.fn<() => void>>;

const CALIBRATION_URL = '/api/cameras/0123456789abcdef/calibration';

beforeEach(() => {
  calls = [];
  pairReply = () => Promise.resolve(json(201, { token: 'cam-1', camera }));
  meReply = () => Promise.resolve(json(200, camera));
  calibrationGetReply = () => Promise.resolve(json(404, { error: 'not_found', message: 'Not found' }));
  calibrationPutReply = (body) => Promise.resolve(json(200, body));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      calls.push({
        url,
        method: init.method ?? 'GET',
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
        authorization: new Headers(init.headers).get('authorization'),
      });
      if (url === '/api/cameras/pair') {
        return pairReply();
      }
      if (url === '/api/cameras/me') {
        return meReply();
      }
      if (url === CALIBRATION_URL) {
        return init.method === 'PUT' ? calibrationPutReply(calls.at(-1)?.body) : calibrationGetReply();
      }
      return Promise.resolve(json(404, { error: 'not_found', message: 'Not found' }));
    }),
  );
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  unauthorized = vi.fn<() => void>();
  window.addEventListener(UNAUTHORIZED_EVENT, unauthorized);
});

afterEach(() => {
  // Ten hak działa przed sprzątaniem z test-setup.ts. Bez odmontowania tutaj efekt podglądu mógłby wywołać play()
  // z jsdom (zwraca undefined) już po przywróceniu atrapy.
  cleanup();
  window.removeEventListener(UNAUTHORIZED_EVENT, unauthorized);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetCameraGlobals();
  localStorage.clear();
  window.location.hash = '';
});

function renderScreen(code: string | null) {
  return render(
    <StrictMode>
      <CameraScreen code={code} />
    </StrictMode>,
  );
}

function pairCalls(): Call[] {
  return calls.filter((call) => call.url === '/api/cameras/pair');
}

function meCalls(): Call[] {
  return calls.filter((call) => call.url === '/api/cameras/me');
}

describe('CameraScreen pairing', () => {
  it('sends the code once under StrictMode, saves the camera token and drops the code from the address', async () => {
    localStorage.setItem('autoscore.token', 'app');
    window.location.hash = '#/camera?code=abc';
    renderScreen('abc');
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustaw kamerę' })).toBeTruthy();
    expect(pairCalls()).toHaveLength(1);
    expect(pairCalls()[0]).toMatchObject({ method: 'POST', body: { code: 'abc' }, authorization: null });
    expect(localStorage.getItem('autoscore.cameraToken')).toBe('cam-1');
    expect(localStorage.getItem('autoscore.token')).toBe('app');
    expect(window.location.hash).toBe('#/camera');
    await vi.waitFor(() => expect(meCalls().length).toBeGreaterThan(0));
    expect(meCalls().every((call) => call.authorization === 'Bearer cam-1')).toBe(true);
    expect(await screen.findByText('Połączono z aplikacją')).toBeTruthy();
  });

  it('replaces an older camera token with the one from a new code', async () => {
    localStorage.setItem('autoscore.cameraToken', 'old');
    renderScreen('fresh');
    await screen.findByRole('heading', { level: 1, name: 'Ustaw kamerę' });
    expect(pairCalls()).toHaveLength(1);
    expect(localStorage.getItem('autoscore.cameraToken')).toBe('cam-1');
  });

  it('shows the expired-code text without a retry for an invalid code', async () => {
    pairReply = () => Promise.resolve(json(401, { error: 'invalid_pairing_code', message: 'Invalid pairing code' }));
    localStorage.setItem('autoscore.token', 'app');
    renderScreen('used');
    expect(await screen.findByText(INVALID)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(INVALID);
    expect(screen.queryByRole('button', { name: 'Spróbuj ponownie' })).toBeNull();
    expect(localStorage.getItem('autoscore.cameraToken')).toBeNull();
    expect(localStorage.getItem('autoscore.token')).toBe('app');
    expect(unauthorized).not.toHaveBeenCalled();
  });

  it('shows the too-many-attempts text for a 429', async () => {
    pairReply = () => Promise.resolve(json(429, { error: 'too_many_attempts', message: 'Too many attempts' }));
    renderScreen('busy');
    expect(await screen.findByText('Za dużo prób, spróbuj za minutę')).toBeTruthy();
  });

  it('keeps the code after a network error and sends it again on retry', async () => {
    pairReply = () => Promise.reject(new TypeError('Failed to fetch'));
    renderScreen('net');
    expect(
      await screen.findByText('Nie udało się połączyć z aplikacją. Sprawdź, czy to urządzenie jest w tej samej sieci co laptop.'),
    ).toBeTruthy();
    expect(pairCalls()).toHaveLength(1);

    pairReply = () => Promise.resolve(json(201, { token: 'cam-2', camera }));
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustaw kamerę' })).toBeTruthy();
    expect(pairCalls()).toHaveLength(2);
    expect(pairCalls()[1]?.body).toEqual({ code: 'net' });
    expect(localStorage.getItem('autoscore.cameraToken')).toBe('cam-2');
  });

  it('explains the laptop steps when there is neither a code nor a token', () => {
    renderScreen(null);
    expect(screen.getByRole('heading', { level: 1, name: 'Kamera nie jest sparowana' })).toBeTruthy();
    expect(screen.getByText('Na laptopie otwórz „Ustawienia”.')).toBeTruthy();
    expect(screen.getByText('W sekcji „Kamera” wybierz „Dodaj kamerę”.')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('links the mark and the app name to the home page', () => {
    render(<CameraScreen code={null} />);
    const home = screen.getByRole('link', { name: 'Strona główna' });
    expect(home.getAttribute('href')).toBe('#/');
    expect(home.querySelector('svg')).not.toBeNull();
    expect(within(home).getByText('AUTO Score')).toBeTruthy();
    expect(within(home).queryByText('Kamera')).toBeNull();
  });
});

describe('CameraScreen connection', () => {
  beforeEach(() => {
    localStorage.setItem('autoscore.cameraToken', 'cam-1');
    localStorage.setItem('autoscore.token', 'app');
  });

  it('clears the camera token on a 401 from /cameras/me, without logging out the app', async () => {
    meReply = () => Promise.resolve(json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    renderScreen(null);
    expect(await screen.findByText(DISCONNECTED)).toBeTruthy();
    expect(localStorage.getItem('autoscore.cameraToken')).toBeNull();
    expect(localStorage.getItem('autoscore.token')).toBe('app');
    expect(unauthorized).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { level: 1, name: 'Ustaw kamerę' })).toBeNull();
  });

  it('keeps the token and the wizard after a network error', async () => {
    meReply = () => Promise.reject(new TypeError('Failed to fetch'));
    renderScreen(null);
    expect(await screen.findByText('Brak połączenia z serwerem')).toBeTruthy();
    expect(localStorage.getItem('autoscore.cameraToken')).toBe('cam-1');
    fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Kadr' })).toBeTruthy();
  });

  it('checks again every 60 s and when the page becomes visible', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    renderScreen(null);
    await screen.findByText('Połączono z aplikacją');
    const initial = meCalls().length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_999);
    });
    expect(meCalls()).toHaveLength(initial);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(meCalls()).toHaveLength(initial + 1);

    act(() => setVisibility('hidden'));
    expect(meCalls()).toHaveLength(initial + 1);
    act(() => setVisibility('visible'));
    expect(meCalls()).toHaveLength(initial + 2);
  });
});

describe('CameraScreen wizard', () => {
  beforeEach(() => {
    localStorage.setItem('autoscore.cameraToken', 'cam-1');
  });

  it('shows the placement drawing first and moves between the three steps', async () => {
    renderScreen(null);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustaw kamerę' })).toBeTruthy();
    expect(screen.getByText('Krok 1 z 3')).toBeTruthy();
    expect(screen.getByRole('img', { name: /^Widok z góry/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Wstecz' }).hasAttribute('disabled')).toBe(true);
    const steps = screen.getByRole('list', { name: 'Kroki ustawienia kamery' });
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toBe('1. Ustaw kamerę');

    fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Kadr' })).toBeTruthy();
    expect(screen.getByText('Krok 2 z 3')).toBeTruthy();
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toBe('2. Kadr');
    // Kalibracja potrzebuje obrazu, więc bez działającej kamery dalej się nie da.
    expect(screen.getByRole('button', { name: 'Dalej' }).hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Ustaw kamerę' })).toBeTruthy();
  });
});

async function openFrameStep() {
  localStorage.setItem('autoscore.cameraToken', 'cam-1');
  const view = renderScreen(null);
  await screen.findByRole('heading', { level: 1, name: 'Ustaw kamerę' });
  fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
  return view;
}

async function startCamera(): Promise<HTMLVideoElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Włącz kamerę' }));
  return screen.findByLabelText<HTMLVideoElement>('Podgląd kamery');
}

describe('CameraScreen camera', () => {
  beforeEach(() => {
    setSecureContext(true);
  });

  it('starts the back camera only after the button, inline and muted, and stops it on unmount', async () => {
    const track = fakeTrack();
    const stream = fakeStream(track);
    const devices = installMediaDevices(() => Promise.resolve(stream));
    const view = await openFrameStep();
    expect(devices.getUserMedia).not.toHaveBeenCalled();

    const video = await startCamera();
    expect(devices.getUserMedia).toHaveBeenCalledTimes(1);
    expect(devices.getUserMedia).toHaveBeenCalledWith(BACK_CAMERA_CONSTRAINTS);
    expect(BACK_CAMERA_CONSTRAINTS).toEqual({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    expect(video.hasAttribute('playsinline')).toBe(true);
    expect(video.hasAttribute('autoplay')).toBe(true);
    // Strumień, wyciszenie i play() ustawia efekt podglądu, który może przyjść chwilę po pojawieniu się elementu.
    await vi.waitFor(() => {
      expect(video.muted).toBe(true);
      expect(video.srcObject).toBe(stream);
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    });
    expect(screen.getByText('Cała tarcza musi być w kadrze. Lista poniżej pokazuje, co poprawić.')).toBeTruthy();
    expect(track.stop).not.toHaveBeenCalled();

    view.unmount();
    expect(track.stop).toHaveBeenCalled();
  });

  it('stops the camera when leaving the step and on pagehide', async () => {
    const first = fakeTrack();
    const second = fakeTrack();
    const streams = [fakeStream(first), fakeStream(second)];
    installMediaDevices(() => Promise.resolve(streams.shift() ?? fakeStream(fakeTrack())));
    await openFrameStep();
    await startCamera();
    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    expect(first.stop).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
    await startCamera();
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(second.stop).toHaveBeenCalled();
    expect(screen.queryByLabelText('Podgląd kamery')).toBeNull();
    expect(screen.getByRole('button', { name: 'Włącz kamerę' })).toBeTruthy();
  });

  it('switches to the main back camera after the labels become known', async () => {
    const ultra = fakeTrack({ deviceId: 'ultra' });
    const main = fakeTrack({ deviceId: 'main' });
    const mainStream = fakeStream(main);
    const streams = [fakeStream(ultra), mainStream];
    const devices = installMediaDevices(
      () => Promise.resolve(streams.shift() ?? fakeStream(fakeTrack())),
      [
        { kind: 'videoinput', deviceId: 'ultra', label: 'Back Ultra Wide Camera' },
        { kind: 'videoinput', deviceId: 'main', label: 'Back Camera' },
      ],
    );
    await openFrameStep();
    const video = await startCamera();
    expect(devices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(devices.getUserMedia).toHaveBeenLastCalledWith({
      audio: false,
      video: { deviceId: { exact: 'main' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    expect(ultra.stop).toHaveBeenCalled();
    expect(main.stop).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(video.srcObject).toBe(mainStream));
  });

  it('keeps the first stream when it already runs on the main back camera', async () => {
    const main = fakeTrack({ deviceId: 'main' });
    const devices = installMediaDevices(
      () => Promise.resolve(fakeStream(main)),
      [{ kind: 'videoinput', deviceId: 'main', label: 'Tylny aparat' }],
    );
    await openFrameStep();
    await startCamera();
    expect(devices.getUserMedia).toHaveBeenCalledTimes(1);
    expect(main.stop).not.toHaveBeenCalled();
  });

  it('shows no camera picker with a single camera', async () => {
    installMediaDevices(() => Promise.resolve(fakeStream(fakeTrack())), [{ kind: 'videoinput', deviceId: 'main', label: 'Back Camera' }]);
    await openFrameStep();
    await startCamera();
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('combobox', { name: 'Kamera' })).toBeNull();
  });

  it('lets a laptop pick its USB camera, saves the choice and opens it next time', async () => {
    const builtIn = fakeTrack({ deviceId: 'facetime' });
    const usb = fakeTrack({ deviceId: 'usb' });
    const streams = [fakeStream(builtIn), fakeStream(usb)];
    const devices = installMediaDevices(
      () => Promise.resolve(streams.shift() ?? fakeStream(fakeTrack({ deviceId: 'usb' }))),
      [
        { kind: 'videoinput', deviceId: 'facetime', label: 'FaceTime HD Camera' },
        { kind: 'videoinput', deviceId: 'usb', label: 'USB Camera' },
        { kind: 'audioinput', deviceId: 'mic', label: 'Mikrofon' },
      ],
    );
    const view = await openFrameStep();
    await startCamera();
    const picker = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Kamera' });
    expect([...picker.options].map((option) => option.textContent)).toEqual(['FaceTime HD Camera', 'USB Camera']);
    expect(picker.value).toBe('facetime');

    fireEvent.change(picker, { target: { value: 'usb' } });
    expect(builtIn.stop).toHaveBeenCalled();
    expect(localStorage.getItem('autoscore.cameraDevice')).toBe('usb');
    expect(devices.getUserMedia).toHaveBeenLastCalledWith({
      audio: false,
      video: { deviceId: { exact: 'usb' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    await vi.waitFor(() => expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Kamera' }).value).toBe('usb'));

    view.unmount();
    devices.getUserMedia.mockClear();
    await openFrameStep();
    await startCamera();
    expect(devices.getUserMedia).toHaveBeenCalledTimes(1);
    expect(devices.getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: { deviceId: { exact: 'usb' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  });

  it('asks a computer camera for up to 4K and for zoom control', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: query === '(pointer: fine)', addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    const devices = installMediaDevices(() => Promise.resolve(fakeStream(fakeTrack())));
    await openFrameStep();
    await startCamera();
    expect(devices.getUserMedia).toHaveBeenCalledWith({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 30 },
        zoom: true,
      },
    });
  });

  it('falls back to the back camera when the saved camera is gone', async () => {
    localStorage.setItem('autoscore.cameraDevice', 'usb');
    const main = fakeTrack({ deviceId: 'main' });
    const devices = installMediaDevices((constraints) => {
      const video = constraints.video as { deviceId?: unknown };
      return video.deviceId ? Promise.reject(namedError('OverconstrainedError')) : Promise.resolve(fakeStream(main));
    });
    await openFrameStep();
    await startCamera();
    expect(devices.getUserMedia).toHaveBeenCalledTimes(2);
    expect(devices.getUserMedia).toHaveBeenLastCalledWith(BACK_CAMERA_CONSTRAINTS);
  });

  it('does not ask again after a denial for the saved camera, and offers the picker next to the retry', async () => {
    const devices = installMediaDevices(
      () => Promise.resolve(fakeStream(fakeTrack({ deviceId: 'facetime' }))),
      [
        { kind: 'videoinput', deviceId: 'facetime', label: 'FaceTime HD Camera' },
        { kind: 'videoinput', deviceId: 'usb', label: 'USB Camera' },
      ],
    );
    await openFrameStep();
    await startCamera();
    devices.getUserMedia.mockImplementation(() => Promise.reject(namedError('NotReadableError')));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Kamera' }), { target: { value: 'usb' } });
    expect(await screen.findByText('Kamera jest zajęta przez inną aplikację. Zamknij ją i spróbuj ponownie.')).toBeTruthy();
    expect(devices.getUserMedia).toHaveBeenCalledTimes(2);
    const picker = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Kamera' });
    expect(picker.value).toBe('usb');

    devices.getUserMedia.mockImplementation(() => Promise.resolve(fakeStream(fakeTrack({ deviceId: 'facetime' }))));
    fireEvent.change(picker, { target: { value: 'facetime' } });
    expect(await screen.findByLabelText('Podgląd kamery')).toBeTruthy();
    expect(localStorage.getItem('autoscore.cameraDevice')).toBe('facetime');
  });

  it('asks to allow the camera after a denial and retries', async () => {
    const devices = installMediaDevices(() => Promise.reject(namedError('NotAllowedError')));
    await openFrameStep();
    fireEvent.click(screen.getByRole('button', { name: 'Włącz kamerę' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'Brak zgody na kamerę. Zezwól tej stronie na dostęp do kamery w ustawieniach przeglądarki i spróbuj ponownie.',
    );
    expect(alert.querySelector('svg')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    await vi.waitFor(() => expect(devices.getUserMedia).toHaveBeenCalledTimes(2));
  });

  it('reports a missing camera', async () => {
    installMediaDevices(() => Promise.reject(namedError('NotFoundError')));
    await openFrameStep();
    fireEvent.click(screen.getByRole('button', { name: 'Włącz kamerę' }));
    expect(await screen.findByText('Nie znaleziono kamery w tym urządzeniu.')).toBeTruthy();
  });

  it('reports a camera used by another app', async () => {
    installMediaDevices(() => Promise.reject(namedError('NotReadableError')));
    await openFrameStep();
    fireEvent.click(screen.getByRole('button', { name: 'Włącz kamerę' }));
    expect(await screen.findByText('Kamera jest zajęta przez inną aplikację. Zamknij ją i spróbuj ponownie.')).toBeTruthy();
  });

  it('asks for HTTPS outside a secure context, without a start button', async () => {
    setSecureContext(false);
    await openFrameStep();
    expect(screen.getByRole('alert').textContent).toBe(
      'Kamera wymaga połączenia HTTPS. Otwórz aplikację po adresie zaczynającym się od https.',
    );
    expect(screen.queryByRole('button', { name: 'Włącz kamerę' })).toBeNull();
  });

  it('asks for Safari when the browser has no getUserMedia', async () => {
    await openFrameStep();
    expect(screen.getByRole('alert').textContent).toBe(
      'Ta przeglądarka nie obsługuje kamery. Na iPhonie otwórz link w Safari, na komputerze w Chrome albo Edge.',
    );
    expect(screen.queryByRole('button', { name: 'Włącz kamerę' })).toBeNull();
  });
});

describe('CameraScreen zoom', () => {
  beforeEach(() => {
    setSecureContext(true);
  });

  function zoomButton(name: string): HTMLElement {
    return screen.getByRole('button', { name });
  }

  it('zooms in the camera within its range and crops the rest in the preview', async () => {
    const track = fakeTrack({ zoom: { min: 1, max: 2 } });
    installMediaDevices(() => Promise.resolve(fakeStream(track)));
    await openFrameStep();
    const video = await startCamera();
    expect(screen.getByRole('group', { name: 'Przybliżenie' })).toBeTruthy();
    expect(zoomButton('1x').getAttribute('aria-pressed')).toBe('true');
    // Przybliżenie ustawia efekt po włączeniu kamery, który może przyjść chwilę po pojawieniu się podglądu.
    await vi.waitFor(() => expect(track.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 1 }] }));

    fireEvent.click(zoomButton('3x'));
    expect(zoomButton('3x').getAttribute('aria-pressed')).toBe('true');
    expect(zoomButton('1x').getAttribute('aria-pressed')).toBe('false');
    expect(track.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 2 }] });
    expect(video.style.transform).toBe('scale(1.5)');
    expect(video.className).toContain('object-cover');
    expect(localStorage.getItem('autoscore.cameraZoom')).toBe('3');
    expect(
      screen.getByText('Kamera nie przybliża aż tak. Resztę powiększa tylko podgląd, a kalibracja i zdjęcia jej nie widzą.'),
    ).toBeTruthy();

    fireEvent.click(zoomButton('Dopasuj'));
    expect(track.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 1 }] });
    expect(video.style.transform).toBe('scale(1)');
    expect(video.className).toContain('object-contain');
    expect(localStorage.getItem('autoscore.cameraZoom')).toBe('fit');
  });

  it('scales the preview with CSS when the camera has no zoom capability', async () => {
    const track = fakeTrack();
    installMediaDevices(() => Promise.resolve(fakeStream(track)));
    await openFrameStep();
    const video = await startCamera();
    expect(screen.queryByText(/Powiększony jest tylko podgląd/)).toBeNull();
    fireEvent.click(zoomButton('1,5x'));
    expect(video.style.transform).toBe('scale(1.5)');
    expect(
      screen.getByText('Ta kamera nie przybliża obrazu. Powiększony jest tylko podgląd, a kalibracja i zdjęcia widzą cały kadr.'),
    ).toBeTruthy();
    fireEvent.click(zoomButton('2x'));
    expect(video.style.transform).toBe('scale(2)');
    expect(localStorage.getItem('autoscore.cameraZoom')).toBe('2');
    expect(track.applyConstraints).not.toHaveBeenCalled();
  });

  it('falls back to the CSS scale when the camera rejects the zoom', async () => {
    const track = fakeTrack({ zoom: { min: 1, max: 5 }, rejectZoom: true });
    installMediaDevices(() => Promise.resolve(fakeStream(track)));
    localStorage.setItem('autoscore.cameraZoom', '3');
    await openFrameStep();
    const video = await startCamera();
    await vi.waitFor(() => expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 3 }] }));
    await vi.waitFor(() => expect(video.style.transform).toBe('scale(3)'));
  });

  it('starts with the saved level', async () => {
    const track = fakeTrack({ zoom: { min: 1, max: 5 } });
    installMediaDevices(() => Promise.resolve(fakeStream(track)));
    localStorage.setItem('autoscore.cameraZoom', '1.5');
    await openFrameStep();
    const video = await startCamera();
    expect(zoomButton('1,5x').getAttribute('aria-pressed')).toBe('true');
    await vi.waitFor(() => expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 1.5 }] }));
    expect(video.style.transform).toBe('scale(1)');
    expect(screen.queryByText(/tylko podgląd/)).toBeNull();
  });

  it('zooms a USB camera in its own units, where the minimum means no zoom', async () => {
    const track = fakeTrack({ zoom: { min: 100, max: 500 } });
    installMediaDevices(() => Promise.resolve(fakeStream(track)));
    localStorage.setItem('autoscore.cameraZoom', '2');
    await openFrameStep();
    const video = await startCamera();
    await vi.waitFor(() => expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 200 }] }));
    expect(video.style.transform).toBe('scale(1)');
    expect(screen.queryByText(/tylko podgląd/)).toBeNull();
  });
});

describe('CameraScreen wake lock', () => {
  beforeEach(() => {
    setSecureContext(true);
    installMediaDevices(() => Promise.resolve(fakeStream(fakeTrack())));
  });

  it('keeps the screen on while the camera runs and asks again when the page is visible', async () => {
    const sentinels: ReturnType<typeof fakeSentinel>[] = [];
    const wakeLock = installWakeLock(() => {
      const sentinel = fakeSentinel();
      sentinels.push(sentinel);
      return Promise.resolve(sentinel);
    });
    await openFrameStep();
    expect(wakeLock.request).not.toHaveBeenCalled();
    await startCamera();
    await vi.waitFor(() => expect(wakeLock.request).toHaveBeenCalledWith('screen'));
    const started = wakeLock.request.mock.calls.length;

    act(() => setVisibility('visible'));
    expect(wakeLock.request).toHaveBeenCalledTimes(started + 1);
    expect(screen.queryByText(WAKE_LOCK)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    await vi.waitFor(() => expect(sentinels.every((sentinel) => sentinel.release.mock.calls.length > 0)).toBe(true));
  });

  it('warns that the screen may turn off when wakeLock is missing', async () => {
    await openFrameStep();
    expect(screen.queryByText(WAKE_LOCK)).toBeNull();
    await startCamera();
    expect(screen.getByText(WAKE_LOCK)).toBeTruthy();
  });

  it('warns that the screen may turn off when the request rejects', async () => {
    installWakeLock(() => Promise.reject(namedError('NotAllowedError')));
    await openFrameStep();
    await startCamera();
    expect(await screen.findByText(WAKE_LOCK)).toBeTruthy();
  });
});

// Zdjęcie 1000×1000 pokazane w skali 1/2. Tarcza na wprost, środek w (500, 500), 2 px na mm.
const STILL = { url: 'blob:still/1', width: 1000, height: 1000 };
const TAPS = CALIBRATION_BOARD_POINTS.map(({ x, y }) => ({
  x: Math.round((500 + 2 * x) * 10) / 10,
  y: Math.round((500 - 2 * y) * 10) / 10,
}));
const SAVED = { imageWidth: 1000, imageHeight: 1000, points: TAPS.map(({ x, y }) => ({ x: x + 3, y: y + 2 })) };

function calibrationCalls(method: string): Call[] {
  return calls.filter((call) => call.url === CALIBRATION_URL && call.method === method);
}

async function openCalibrationStep(track = fakeTrack()) {
  installMediaDevices(() => Promise.resolve(fakeStream(track)));
  await openFrameStep();
  await startCamera();
  fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
  expect(screen.getByRole('heading', { level: 1, name: 'Kalibracja' })).toBeTruthy();
}

async function pointByHand(): Promise<void> {
  fireEvent.click(await screen.findByRole('button', { name: 'Wskażę ręcznie' }));
}

async function takeStill(): Promise<HTMLElement> {
  await pointByHand();
  return captureStill();
}

// Zdjęcie w trybie ręcznym, gdy „Wskażę ręcznie” jest już wybrane.
async function captureStill(): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: 'Zrób zdjęcie tarczy' }));
  const photo = await screen.findByTestId('calibration-photo');
  vi.spyOn(photo, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 500, height: 500 }));
  return photo;
}

function tapAll(photo: HTMLElement): void {
  for (const { x, y } of TAPS) {
    fireEvent.pointerDown(photo, { clientX: x / 2, clientY: y / 2, pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerUp(photo, { clientX: x / 2, clientY: y / 2, pointerId: 1, pointerType: 'touch' });
  }
}

function marker(n: number): { x: number; y: number } | null {
  const element = screen.queryByTestId(`calibration-marker-${n}`);
  return element ? { x: Number(element.getAttribute('data-x')), y: Number(element.getAttribute('data-y')) } : null;
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Zapisz ustawienie' });
}

describe('CameraScreen calibration', () => {
  beforeEach(() => {
    setSecureContext(true);
    vi.mocked(captureVideoFrame).mockReset();
    vi.mocked(captureVideoFrame).mockResolvedValue(STILL);
    // jsdom nie ma createObjectURL ani revokeObjectURL, więc nie da się ich podmienić przez spyOn.
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  });

  it('keeps the stream and the wake lock from the frame step to the calibration step', async () => {
    const sentinels: ReturnType<typeof fakeSentinel>[] = [];
    installWakeLock(() => {
      const sentinel = fakeSentinel();
      sentinels.push(sentinel);
      return Promise.resolve(sentinel);
    });
    const track = fakeTrack();
    const stream = fakeStream(track);
    installMediaDevices(() => Promise.resolve(stream));
    await openFrameStep();
    await startCamera();
    await vi.waitFor(() => expect(sentinels.length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
    const video = await screen.findByLabelText<HTMLVideoElement>('Podgląd kamery');
    expect(video.srcObject).toBe(stream);
    expect(video.className).toContain('object-contain');
    expect(screen.getByText('Kalibracja używa całego kadru kamery.')).toBeTruthy();
    expect(track.stop).not.toHaveBeenCalled();
    expect(sentinels.every((sentinel) => sentinel.release.mock.calls.length === 0)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    expect(track.stop).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    expect(track.stop).toHaveBeenCalled();
  });

  it('stops the camera after a 401 from /cameras/me', async () => {
    const track = fakeTrack();
    await openCalibrationStep(track);
    meReply = () => Promise.resolve(json(401, { error: 'unauthorized', message: 'Unauthorized' }));
    act(() => setVisibility('visible'));
    expect(await screen.findByText(DISCONNECTED)).toBeTruthy();
    // Strumień zatrzymuje sprzątanie efektu po zniknięciu kroków, które może przyjść chwilę po komunikacie.
    await vi.waitFor(() => expect(track.stop).toHaveBeenCalled());
    expect(screen.queryByLabelText('Podgląd kamery')).toBeNull();
  });

  it('disables „Dalej” in the last step and goes back to the frame step', async () => {
    await openCalibrationStep();
    expect(screen.getByText('Krok 3 z 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Dalej' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Kadr' })).toBeTruthy();
  });

  it('explains a capture without a frame', async () => {
    vi.mocked(captureVideoFrame).mockRejectedValue(new Error('The video has no frame yet'));
    await openCalibrationStep();
    await pointByHand();
    fireEvent.click(screen.getByRole('button', { name: 'Zrób zdjęcie tarczy' }));
    expect(await screen.findByText('Kamera jeszcze nie pokazuje obrazu. Spróbuj za chwilę.')).toBeTruthy();
  });

  it('captures a still, takes four taps and shows the overlay and the checklist', async () => {
    await openCalibrationStep();
    const photo = await takeStill();
    expect(screen.getByRole('img', { name: 'Zdjęcie tarczy do kalibracji' }).getAttribute('src')).toBe(STILL.url);
    expect(screen.queryByTestId('calibration-overlay')).toBeNull();
    tapAll(photo);
    TAPS.forEach((point, index) => expect(marker(index + 1)).toEqual(point));
    expect(screen.getByTestId('calibration-overlay')).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Lista kontrolna' })).toBeTruthy();
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('90');
  });

  it('saves the calibration with the camera token', async () => {
    await openCalibrationStep();
    const photo = await takeStill();
    expect(saveButton().disabled).toBe(true);
    tapAll(photo);
    await vi.waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    expect(await screen.findByText('Ustawienie zapisane')).toBeTruthy();
    expect(calibrationCalls('PUT')).toHaveLength(1);
    expect(calibrationCalls('PUT')[0]).toMatchObject({
      authorization: 'Bearer cam-1',
      body: { imageWidth: 1000, imageHeight: 1000, points: TAPS },
    });

    fireEvent.click(screen.getByRole('button', { name: '20 nie tutaj' }));
    expect(screen.queryByText('Ustawienie zapisane')).toBeNull();
  });

  it('keeps the points after a failed save', async () => {
    calibrationPutReply = () => Promise.resolve(json(500, { error: 'internal', message: 'Boom' }));
    await openCalibrationStep();
    const photo = await takeStill();
    tapAll(photo);
    await vi.waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    expect(await screen.findByText('Nie udało się zapisać ustawienia. Spróbuj ponownie.')).toBeTruthy();
    TAPS.forEach((point, index) => expect(marker(index + 1)).toEqual(point));
    expect(saveButton().disabled).toBe(false);
  });

  it('keeps the points for a new still of the same size', async () => {
    await openCalibrationStep();
    tapAll(await takeStill());
    fireEvent.click(screen.getByRole('button', { name: 'Nowe zdjęcie' }));
    vi.mocked(captureVideoFrame).mockResolvedValue({ ...STILL, url: 'blob:still/2' });
    await captureStill();
    expect(marker(4)).toEqual(TAPS[3]);
    // Adres zwalnia sprzątanie efektu po zamianie zdjęcia, które może przyjść chwilę po pojawieniu się nowego zdjęcia.
    await vi.waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith(STILL.url));
  });

  it('prefills a saved calibration of the same size', async () => {
    calibrationGetReply = () => Promise.resolve(json(200, SAVED));
    await openCalibrationStep();
    // Raz przy wejściu do kreatora i raz przy wejściu w kalibrację, bo zapis mógł przyjść z innego urządzenia.
    await vi.waitFor(() => expect(calibrationCalls('GET')).toHaveLength(2));
    expect(calibrationCalls('GET').every((call) => call.authorization === 'Bearer cam-1')).toBe(true);
    await takeStill();
    await vi.waitFor(() => expect(marker(1)).toEqual(SAVED.points[0]));
    expect(marker(4)).toEqual(SAVED.points[3]);
    expect(screen.getByText('Wszystkie punkty ustawione. Wybierz punkt, żeby go poprawić.')).toBeTruthy();
    expect(calibrationCalls('GET')).toHaveLength(2);
  });

  it('offers the photo work mode only after a save and keeps the stream there and back', async () => {
    const track = fakeTrack();
    await openCalibrationStep(track);
    const photo = await takeStill();
    expect(screen.queryByRole('button', { name: 'Zbieraj zdjęcia' })).toBeNull();
    tapAll(photo);
    await vi.waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Zbieraj zdjęcia' }));

    expect(screen.getByRole('heading', { level: 1, name: 'Zdjęcia lotek' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Kroki ustawienia kamery' })).toBeNull();
    const video = screen.getByLabelText<HTMLVideoElement>('Podgląd kamery');
    expect(video.srcObject).not.toBeNull();
    expect(screen.getByText('Brak meczu w trakcie. Zdjęcia ruszą, gdy na laptopie zacznie się mecz.')).toBeTruthy();
    await vi.waitFor(() => expect(calls.some((call) => call.url === '/api/cameras/0123456789abcdef/active-match')).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'Wróć do ustawień' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Kalibracja' })).toBeTruthy();
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('offers the photo work mode on the live view when a calibration is already saved', async () => {
    calibrationGetReply = () => Promise.resolve(json(200, SAVED));
    await openCalibrationStep();
    expect(await screen.findByRole('button', { name: 'Zbieraj zdjęcia' })).toBeTruthy();
  });

  it('ignores a saved calibration of another size', async () => {
    calibrationGetReply = () => Promise.resolve(json(200, { ...SAVED, imageWidth: 1920, imageHeight: 1080 }));
    await openCalibrationStep();
    await vi.waitFor(() => expect(calibrationCalls('GET')).toHaveLength(2));
    await act(async () => {
      await Promise.resolve();
    });
    await takeStill();
    expect(marker(1)).toBeNull();
    expect(screen.getByText('Punkt 1 z 4')).toBeTruthy();
  });
});

describe('CameraScreen frame step search', () => {
  beforeEach(() => {
    setSecureContext(true);
  });

  it('lists what the camera sees while the camera is being placed', async () => {
    installMediaDevices(() => Promise.resolve(fakeStream(fakeTrack())));
    await openFrameStep();
    await startCamera();
    expect(screen.getByText('Szukam tarczy…')).toBeTruthy();
    const list = await screen.findByRole('list', { name: 'Co widzi kamera' }, { timeout: 2000 });
    expect(list.textContent).toContain('Tarcza w obrazie');
    expect(list.textContent).toContain('NOK');
  });
});

describe('CameraScreen quick start', () => {
  beforeEach(() => {
    setSecureContext(true);
    localStorage.setItem('autoscore.cameraToken', 'cam-1');
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });

  afterEach(() => {
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  });

  it('is not offered without a saved calibration', async () => {
    renderScreen(null);
    await screen.findByRole('heading', { level: 1, name: 'Ustaw kamerę' });
    await vi.waitFor(() => expect(calibrationCalls('GET')).toHaveLength(1));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('button', { name: 'Kamera stoi jak ostatnio' })).toBeNull();
  });

  it('starts the camera with the saved zoom and goes straight to the calibration with the photos at hand', async () => {
    calibrationGetReply = () => Promise.resolve(json(200, SAVED));
    localStorage.setItem('autoscore.cameraZoom', '2');
    const track = fakeTrack({ zoom: { min: 1, max: 5 } });
    const devices = installMediaDevices(() => Promise.resolve(fakeStream(track)));
    renderScreen(null);
    fireEvent.click(await screen.findByRole('button', { name: 'Kamera stoi jak ostatnio' }));
    expect(devices.getUserMedia).toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Kalibracja' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Zbieraj zdjęcia' })).toBeTruthy();
    // Krok „Kadr” został pominięty, a przybliżenie i tak trafia do kamery, bo kalibracja musi widzieć ten sam kadr.
    await vi.waitFor(() => expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 2 }] }));

    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Kadr' })).toBeTruthy();
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('picks up a calibration saved on another device when entering the calibration step', async () => {
    installMediaDevices(() => Promise.resolve(fakeStream(fakeTrack())));
    await openFrameStep();
    await startCamera();
    await vi.waitFor(() => expect(calibrationCalls('GET')).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Zbieraj zdjęcia' })).toBeNull();
    calibrationGetReply = () => Promise.resolve(json(200, SAVED));
    fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
    expect(await screen.findByRole('button', { name: 'Zbieraj zdjęcia' })).toBeTruthy();
  });

  it('locks focus, exposure and white balance after a moment with a saved calibration and gives them back in the frame step', async () => {
    calibrationGetReply = () => Promise.resolve(json(200, SAVED));
    let settings: Record<string, unknown> = {
      deviceId: 'main',
      focusMode: 'continuous',
      exposureMode: 'continuous',
      whiteBalanceMode: 'continuous',
    };
    const track = {
      ...fakeTrack(),
      getSettings: () => settings,
      getCapabilities: () => ({
        focusMode: ['manual', 'continuous'],
        exposureMode: ['manual', 'continuous'],
        whiteBalanceMode: ['continuous'],
      }),
      applyConstraints: vi.fn(({ advanced }: { advanced: Record<string, unknown>[] }) => {
        for (const set of advanced) {
          if (set.whiteBalanceMode !== 'manual') {
            settings = { ...settings, ...set };
          }
        }
        return Promise.resolve();
      }),
    };
    installMediaDevices(() => Promise.resolve(fakeStream(track as unknown as FakeTrack)));
    renderScreen(null);
    fireEvent.click(await screen.findByRole('button', { name: 'Kamera stoi jak ostatnio' }));
    expect(
      await screen.findByText('Zablokowane: ostrość, ekspozycja. Ta kamera nie pozwala zablokować: balansu bieli.', {}, { timeout: 4000 }),
    ).toBeTruthy();
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: 'manual' }, { exposureMode: 'manual' }] });

    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    await vi.waitFor(() =>
      expect(track.applyConstraints).toHaveBeenLastCalledWith({
        advanced: [{ focusMode: 'continuous' }, { exposureMode: 'continuous' }, { whiteBalanceMode: 'continuous' }],
      }),
    );
  });

  it('shows the camera error and a retry in the calibration step when the camera fails', async () => {
    calibrationGetReply = () => Promise.resolve(json(200, SAVED));
    installMediaDevices(() => Promise.reject(namedError('NotAllowedError')));
    renderScreen(null);
    fireEvent.click(await screen.findByRole('button', { name: 'Kamera stoi jak ostatnio' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Kalibracja' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Spróbuj ponownie' })).toBeTruthy();
  });
});
