import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACK_CAMERA_CONSTRAINTS } from '../camera/use-camera-stream';
import { UNAUTHORIZED_EVENT } from '../api/session';
import {
  fakeSentinel,
  fakeStream,
  fakeTrack,
  installMediaDevices,
  installWakeLock,
  namedError,
  resetCameraGlobals,
  setSecureContext,
  setVisibility,
} from '../test/fake-camera';
import { CameraScreen } from './CameraScreen';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const camera = { id: '0123456789abcdef', name: null, pairedAt: '2026-11-30T18:00:00.000Z', lastSeenAt: '2026-11-30T18:00:00.000Z' };
const INVALID = 'Kod wygasł albo został już użyty. Na laptopie wybierz „Nowy kod” i zeskanuj go ponownie.';
const DISCONNECTED = 'Telefon został odłączony. Sparuj go ponownie kodem z laptopa.';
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
let unauthorized: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  calls = [];
  pairReply = () => Promise.resolve(json(201, { token: 'cam-1', camera }));
  meReply = () => Promise.resolve(json(200, camera));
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
      return Promise.resolve(json(404, { error: 'not_found', message: 'Not found' }));
    }),
  );
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  unauthorized = vi.fn<() => void>();
  window.addEventListener(UNAUTHORIZED_EVENT, unauthorized);
});

afterEach(() => {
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
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustaw telefon' })).toBeTruthy();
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
    await screen.findByRole('heading', { level: 1, name: 'Ustaw telefon' });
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
      await screen.findByText('Nie udało się połączyć z aplikacją. Sprawdź, czy telefon jest w tej samej sieci co laptop.'),
    ).toBeTruthy();
    expect(pairCalls()).toHaveLength(1);

    pairReply = () => Promise.resolve(json(201, { token: 'cam-2', camera }));
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustaw telefon' })).toBeTruthy();
    expect(pairCalls()).toHaveLength(2);
    expect(pairCalls()[1]?.body).toEqual({ code: 'net' });
    expect(localStorage.getItem('autoscore.cameraToken')).toBe('cam-2');
  });

  it('explains the laptop steps when there is neither a code nor a token', () => {
    renderScreen(null);
    expect(screen.getByRole('heading', { level: 1, name: 'Telefon nie jest sparowany' })).toBeTruthy();
    expect(screen.getByText('Na laptopie otwórz „Ustawienia”.')).toBeTruthy();
    expect(screen.getByText('W sekcji „Kamera” wybierz „Dodaj telefon”.')).toBeTruthy();
    expect(calls).toHaveLength(0);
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
    expect(screen.queryByRole('heading', { level: 1, name: 'Ustaw telefon' })).toBeNull();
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

  it('shows the placement drawing first and moves between the two steps', async () => {
    renderScreen(null);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ustaw telefon' })).toBeTruthy();
    expect(screen.getByText('Krok 1 z 2')).toBeTruthy();
    expect(screen.getByRole('img', { name: /^Widok z góry/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Wstecz' }).hasAttribute('disabled')).toBe(true);
    const steps = screen.getByRole('list', { name: 'Kroki ustawienia kamery' });
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toBe('1. Ustaw telefon');

    fireEvent.click(screen.getByRole('button', { name: 'Dalej' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Kadr' })).toBeTruthy();
    expect(screen.getByText('Krok 2 z 2')).toBeTruthy();
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toBe('2. Kadr');
    expect(screen.getByRole('button', { name: 'Dalej' }).hasAttribute('disabled')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Wstecz' }));
    expect(screen.getByRole('heading', { level: 1, name: 'Ustaw telefon' })).toBeTruthy();
  });
});

async function openFrameStep() {
  localStorage.setItem('autoscore.cameraToken', 'cam-1');
  const view = renderScreen(null);
  await screen.findByRole('heading', { level: 1, name: 'Ustaw telefon' });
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
    expect(video.muted).toBe(true);
    expect(video.srcObject).toBe(stream);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    expect(screen.getByText('Tarcza powinna wypełniać większość kadru.')).toBeTruthy();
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
    expect(video.srcObject).toBe(mainStream);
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

  it('asks to allow the camera after a denial and retries', async () => {
    const devices = installMediaDevices(() => Promise.reject(namedError('NotAllowedError')));
    await openFrameStep();
    fireEvent.click(screen.getByRole('button', { name: 'Włącz kamerę' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'Brak zgody na kamerę. Zezwól tej stronie na dostęp do kamery w ustawieniach Safari i spróbuj ponownie.',
    );
    expect(alert.querySelector('svg')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Spróbuj ponownie' }));
    await vi.waitFor(() => expect(devices.getUserMedia).toHaveBeenCalledTimes(2));
  });

  it('reports a missing camera', async () => {
    installMediaDevices(() => Promise.reject(namedError('NotFoundError')));
    await openFrameStep();
    fireEvent.click(screen.getByRole('button', { name: 'Włącz kamerę' }));
    expect(await screen.findByText('Nie znaleziono kamery w tym telefonie.')).toBeTruthy();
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
    expect(screen.getByRole('alert').textContent).toBe('Ta przeglądarka nie obsługuje kamery. Otwórz link w Safari na iPhonie.');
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
    expect(track.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 1 }] });

    fireEvent.click(zoomButton('3x'));
    expect(zoomButton('3x').getAttribute('aria-pressed')).toBe('true');
    expect(zoomButton('1x').getAttribute('aria-pressed')).toBe('false');
    expect(track.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ zoom: 2 }] });
    expect(video.style.transform).toBe('scale(1.5)');
    expect(video.className).toContain('object-cover');
    expect(localStorage.getItem('autoscore.cameraZoom')).toBe('3');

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
    fireEvent.click(zoomButton('1,5x'));
    expect(video.style.transform).toBe('scale(1.5)');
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
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 3 }] });
    await vi.waitFor(() => expect(video.style.transform).toBe('scale(3)'));
  });

  it('starts with the saved level', async () => {
    const track = fakeTrack({ zoom: { min: 1, max: 5 } });
    installMediaDevices(() => Promise.resolve(fakeStream(track)));
    localStorage.setItem('autoscore.cameraZoom', '1.5');
    await openFrameStep();
    const video = await startCamera();
    expect(zoomButton('1,5x').getAttribute('aria-pressed')).toBe('true');
    expect(track.applyConstraints).toHaveBeenCalledWith({ advanced: [{ zoom: 1.5 }] });
    expect(video.style.transform).toBe('scale(1)');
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
