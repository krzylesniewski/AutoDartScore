import { useCallback, useEffect, useRef, useState } from 'react';
import { pickMainBackCamera, type VideoDevice } from './back-camera';
import { cameraErrorKind, type CameraErrorKind } from './camera-error';
import { readCameraDevice, writeCameraDevice } from './device-setting';

export type CameraStreamState =
  { status: 'idle' } | { status: 'starting' } | { status: 'live'; stream: MediaStream } | { status: 'error'; kind: CameraErrorKind };

const SIZE = { width: { ideal: 1920 }, height: { ideal: 1080 } };

// Na komputerze (kamera USB albo wbudowana) najwyższa rozdzielczość do 4K, bo więcej pikseli na tarczy to dokładniejszy odczyt
// z tego samego miejsca. frameRate trzyma kamerę przy płynnym obrazie, gdy największy format daje mało klatek.
// zoom: true prosi o zgodę na sterowanie kamerą: Chrome i Edge pokazują zoom kamery USB dopiero po niej, inne przeglądarki to pomijają.
// Telefony zostają przy 1080p, żeby nie obciążać ich mocniej.
const COMPUTER_VIDEO = { width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 }, zoom: true };

export const BACK_CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: 'environment' }, ...SIZE },
};

// Komputer rozpoznajemy po precyzyjnym wskaźniku (mysz, gładzik). Telefon i tablet bez myszy mają tylko dotyk.
export function onComputer(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
}

function backCamera(): MediaStreamConstraints {
  return onComputer() ? { audio: false, video: { facingMode: { ideal: 'environment' }, ...COMPUTER_VIDEO } } : BACK_CAMERA_CONSTRAINTS;
}

function exactCamera(deviceId: string): MediaStreamConstraints {
  return { audio: false, video: { deviceId: { exact: deviceId }, ...(onComputer() ? COMPUTER_VIDEO : SIZE) } };
}

export function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

// Etykiety kamer są znane dopiero po zgodzie, więc główny tylny aparat da się wybrać dopiero po pierwszym strumieniu.
async function openBackCamera(devices: MediaDevices): Promise<MediaStream> {
  const first = await devices.getUserMedia(backCamera());
  const list = await devices.enumerateDevices().catch(() => []);
  const picked = pickMainBackCamera(list);
  if (picked === null || picked === first.getVideoTracks()[0]?.getSettings().deviceId) {
    return first;
  }
  // iOS daje naraz tylko jeden strumień z kamery, więc pierwszy trzeba zatrzymać przed otwarciem drugiego.
  stopStream(first);
  try {
    return await devices.getUserMedia(exactCamera(picked));
  } catch {
    return devices.getUserMedia(backCamera());
  }
}

// Zapisana kamera ma pierwszeństwo. Gdy jej nie ma (odłączona kamera USB), zostaje tylny aparat albo domyślna kamera.
// Odmowa zgody nie przechodzi do zapasu, bo druga prośba o kamerę skończyłaby się tak samo.
async function openCamera(devices: MediaDevices, chosen: string | null): Promise<MediaStream> {
  if (chosen !== null) {
    try {
      return await devices.getUserMedia(exactCamera(chosen));
    } catch (error) {
      if (cameraErrorKind(error) !== 'not_found') {
        throw error;
      }
    }
  }
  return openBackCamera(devices);
}

async function videoInputs(devices: MediaDevices): Promise<VideoDevice[]> {
  const list = await devices.enumerateDevices().catch(() => []);
  return list.filter((device) => device.kind === 'videoinput' && device.deviceId !== '');
}

interface Live {
  session: number;
  stream: MediaStream | null;
}

export interface CameraStream {
  state: CameraStreamState;
  // Kamery wideo urządzenia, znane po pierwszym strumieniu. Więcej niż jedna oznacza wybór, np. kamera USB przy laptopie.
  cameras: readonly VideoDevice[];
  start(): void;
  stop(): void;
  choose(deviceId: string): void;
}

// Strumień tylnej kamery albo kamery wybranej na tym urządzeniu. Startuje tylko z przycisku, bo iOS wymaga gestu użytkownika.
// Zatrzymuje się przy odmontowaniu i przy pagehide, żeby kamera nie została włączona w tle.
export function useCameraStream(): CameraStream {
  const [state, setState] = useState<CameraStreamState>({ status: 'idle' });
  const [cameras, setCameras] = useState<readonly VideoDevice[]>([]);
  const live = useRef<Live>({ session: 0, stream: null });

  const stop = useCallback(() => {
    const current = live.current;
    current.session += 1;
    if (current.stream) {
      stopStream(current.stream);
      current.stream = null;
    }
    setState({ status: 'idle' });
  }, []);

  const start = useCallback(() => {
    const devices = (navigator as { mediaDevices?: MediaDevices }).mediaDevices;
    if (!devices) {
      setState({ status: 'error', kind: 'failed' });
      return;
    }
    const current = live.current;
    current.session += 1;
    const session = current.session;
    if (current.stream) {
      stopStream(current.stream);
      current.stream = null;
    }
    setState({ status: 'starting' });
    openCamera(devices, readCameraDevice()).then(
      (stream) => {
        if (current.session !== session) {
          stopStream(stream);
          return;
        }
        current.stream = stream;
        setState({ status: 'live', stream });
        void videoInputs(devices).then((list) => {
          if (current.session === session) {
            setCameras(list);
          }
        });
      },
      (error: unknown) => {
        if (current.session === session) {
          setState({ status: 'error', kind: cameraErrorKind(error) });
        }
      },
    );
  }, []);

  useEffect(() => {
    const current = live.current;
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      current.session += 1;
      if (current.stream) {
        stopStream(current.stream);
        current.stream = null;
      }
    };
  }, [stop]);

  const choose = useCallback(
    (deviceId: string) => {
      writeCameraDevice(deviceId);
      start();
    },
    [start],
  );

  return { state, cameras, start, stop, choose };
}
