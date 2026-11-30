export interface CameraPage {
  readonly origin: string;
  readonly pathname: string;
}

// Kod siedzi we fragmencie adresu, więc przeglądarka nie wysyła go do serwera ani do logów proxy.
export function cameraPairingUrl(page: CameraPage, code: string): string {
  return `${page.origin}${page.pathname}#/camera?code=${encodeURIComponent(code)}`;
}

export function readPairingCode(hash: string): string | null {
  const query = hash.indexOf('?');
  if (query < 0) {
    return null;
  }
  const code = new URLSearchParams(hash.slice(query + 1)).get('code');
  return code ? code : null;
}
