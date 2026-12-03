export const CAMERA_DEVICE_STORAGE_KEY = 'autoscore.cameraDevice';

// Zapas na niedostępny localStorage: wybór działa do przeładowania strony.
let memoryDevice: string | null = null;

// Wybrana kamera tego urządzenia, np. kamera USB przy laptopie zamiast wbudowanej. Bez wyboru działa tylny aparat telefonu.
export function readCameraDevice(): string | null {
  try {
    return localStorage.getItem(CAMERA_DEVICE_STORAGE_KEY);
  } catch {
    return memoryDevice;
  }
}

export function writeCameraDevice(deviceId: string): void {
  memoryDevice = deviceId;
  try {
    localStorage.setItem(CAMERA_DEVICE_STORAGE_KEY, deviceId);
  } catch {
    // Wybór zostaje tylko w pamięci.
  }
}
