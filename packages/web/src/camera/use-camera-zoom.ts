import { useEffect, useState } from 'react';
import { planZoom, zoomRange, type ZoomConstraintSet, type ZoomLevel, type ZoomPlan } from './camera-zoom';
import { readCameraZoom, writeCameraZoom } from './zoom-setting';

export interface CameraZoom {
  level: ZoomLevel;
  plan: ZoomPlan;
  change(next: ZoomLevel): void;
}

// Przybliżenie w kamerze należy do kreatora, a nie do kroku „Kadr”: szybki start pomija ten krok,
// a kalibracja musi widzieć kadr z tym samym przybliżeniem co przy zapisie.
export function useCameraZoom(stream: MediaStream | null): CameraZoom {
  const [level, setLevel] = useState<ZoomLevel>(readCameraZoom);
  // Ścieżka, na której przybliżenie w kamerze się nie udało. Wtedy całe przybliżenie robi podgląd.
  const [failedTrack, setFailedTrack] = useState<MediaStreamTrack | null>(null);
  const track = stream?.getVideoTracks()[0] ?? null;
  const range = track && track !== failedTrack ? zoomRange(track) : null;
  const plan = planZoom(level, range);

  const hardware = plan.hardware;
  useEffect(() => {
    if (!track || hardware === null) {
      return;
    }
    const zoom: ZoomConstraintSet = { zoom: hardware };
    track.applyConstraints({ advanced: [zoom] }).catch(() => setFailedTrack(track));
  }, [track, hardware]);

  function change(next: ZoomLevel): void {
    writeCameraZoom(next);
    setLevel(next);
  }

  return { level, plan, change };
}
