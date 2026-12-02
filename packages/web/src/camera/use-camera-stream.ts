import { useCallback, useEffect, useRef, useState } from 'react';
import { pickMainBackCamera } from './back-camera';
import { cameraErrorKind, type CameraErrorKind } from './camera-error';

export type CameraStreamState =
  { status: 'idle' } | { status: 'starting' } | { status: 'live'; stream: MediaStream } | { status: 'error'; kind: CameraErrorKind };

const SIZE = { width: { ideal: 1920 }, height: { ideal: 1080 } };

export const BACK_CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: { facingMode: { ideal: 'environment' }, ...SIZE },
};

function exactCamera(deviceId: string): MediaStreamConstraints {
  return { audio: false, video: { deviceId: { exact: deviceId }, ...SIZE } };
}

export function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

// Etykiety kamer są znane dopiero po zgodzie, więc główny tylny aparat da się wybrać dopiero po pierwszym strumieniu.
async function openBackCamera(devices: MediaDevices): Promise<MediaStream> {
  const first = await devices.getUserMedia(BACK_CAMERA_CONSTRAINTS);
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
    return devices.getUserMedia(BACK_CAMERA_CONSTRAINTS);
  }
}

interface Live {
  session: number;
  stream: MediaStream | null;
}

// Strumień tylnej kamery. Startuje tylko z przycisku, bo iOS wymaga gestu użytkownika.
// Zatrzymuje się przy odmontowaniu i przy pagehide, żeby kamera nie została włączona w tle.
export function useCameraStream(): { state: CameraStreamState; start(): void; stop(): void } {
  const [state, setState] = useState<CameraStreamState>({ status: 'idle' });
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
    openBackCamera(devices).then(
      (stream) => {
        if (current.session !== session) {
          stopStream(stream);
          return;
        }
        current.stream = stream;
        setState({ status: 'live', stream });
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

  return { state, start, stop };
}
