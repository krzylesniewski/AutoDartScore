export interface VideoDevice {
  readonly kind: string;
  readonly deviceId: string;
  readonly label: string;
}

const MAIN_LABELS = ['back camera', 'tylny aparat', 'tylna kamera'];
const BACK_WORDS = ['back', 'tylny', 'tylna'];
const OTHER_LENS_WORDS = ['ultra', 'wide', 'tele', 'dual', 'triple', 'podwójn', 'potrójn'];

// iPhone ma kilka tylnych obiektywów, a facingMode bywa obsłużony przez ultraszeroki z dużym zniekształceniem.
// Etykiety są znane dopiero po zgodzie na kamerę. Bez nich zostaje strumień z facingMode.
export function pickMainBackCamera(devices: readonly VideoDevice[]): string | null {
  const cameras = devices.filter((device) => device.kind === 'videoinput');
  const exact = cameras.find((device) => MAIN_LABELS.includes(device.label.trim().toLowerCase()));
  if (exact) {
    return exact.deviceId;
  }
  const back = cameras.find((device) => {
    const label = device.label.toLowerCase();
    return BACK_WORDS.some((word) => label.includes(word)) && !OTHER_LENS_WORDS.some((word) => label.includes(word));
  });
  return back ? back.deviceId : null;
}
