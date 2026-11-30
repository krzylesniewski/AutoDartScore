export const CAMERA_TOKEN_STORAGE_KEY = 'autoscore.cameraToken';

// Osobny klucz od tokenu aplikacji: telefon przy tarczy ma tylko token kamery, a ten nie otwiera reszty aplikacji.
let memoryToken: string | null = null;

export function readCameraToken(): string | null {
  try {
    return localStorage.getItem(CAMERA_TOKEN_STORAGE_KEY);
  } catch {
    return memoryToken;
  }
}

export function saveCameraToken(token: string): void {
  memoryToken = token;
  try {
    localStorage.setItem(CAMERA_TOKEN_STORAGE_KEY, token);
  } catch {
    // Token zostaje tylko w pamięci.
  }
}

export function clearCameraToken(): void {
  memoryToken = null;
  try {
    localStorage.removeItem(CAMERA_TOKEN_STORAGE_KEY);
  } catch {
    // Nie ma czego usuwać poza pamięcią.
  }
}
