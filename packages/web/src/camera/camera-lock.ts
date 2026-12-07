export type LockPart = 'focus' | 'exposure' | 'whiteBalance';

export const LOCK_PARTS: readonly LockPart[] = ['focus', 'exposure', 'whiteBalance'];

export interface LockOutcome {
  readonly locked: readonly LockPart[];
  // Ustawienia, których kamera nie pozwala zablokować (brak trybu manual albo odmowa).
  readonly missing: readonly LockPart[];
}

type Mode = 'focusMode' | 'exposureMode' | 'whiteBalanceMode';
type Value = 'focusDistance' | 'exposureTime' | 'colorTemperature';

// DOM w TypeScript 6.0 nie zna trybów z Image Capture, więc ścieżka jest opisana tutaj tylko w potrzebnym zakresie.
export interface LockableTrack {
  getCapabilities?: () => Partial<Record<Mode, readonly string[]>>;
  getSettings: () => Partial<Record<Mode, string> & Record<Value | 'zoom', number>>;
  applyConstraints: (constraints: { advanced: Record<string, string | number>[] }) => Promise<void>;
}

const MODE: Readonly<Record<LockPart, Mode>> = { focus: 'focusMode', exposure: 'exposureMode', whiteBalance: 'whiteBalanceMode' };
const VALUE: Readonly<Record<LockPart, Value>> = { focus: 'focusDistance', exposure: 'exposureTime', whiteBalance: 'colorTemperature' };

function supports(track: LockableTrack, part: LockPart, mode: string): boolean {
  return track.getCapabilities?.()[MODE[part]]?.includes(mode) ?? false;
}

// Autofocus łapie ostrość na rękę albo lotkę, a automatyczna ekspozycja zmienia jasność między zdjęciem przed i po rzucie.
// Każde ustawienie to osobny zestaw w advanced, więc kamera bez jednego trybu przyjmie pozostałe. Bieżąca wartość
// (odległość ostrości, czas naświetlania, temperatura barwowa) zostaje, żeby obraz nie zmienił się w chwili blokady.
// Wynik pochodzi z getSettings po zmianie, bo advanced pomija niepasujące zestawy bez błędu.
export async function lockCameraSettings(track: LockableTrack): Promise<LockOutcome> {
  const current = track.getSettings();
  const sets: Record<string, string | number>[] = [];
  for (const part of LOCK_PARTS) {
    if (!supports(track, part, 'manual')) {
      continue;
    }
    const value = current[VALUE[part]];
    sets.push(typeof value === 'number' ? { [MODE[part]]: 'manual', [VALUE[part]]: value } : { [MODE[part]]: 'manual' });
  }
  if (sets.length > 0) {
    // Nowe ograniczenia zastępują poprzednie, więc przybliżenie z kroku „Kadr” idzie jeszcze raz.
    if (typeof current.zoom === 'number') {
      sets.push({ zoom: current.zoom });
    }
    await track.applyConstraints({ advanced: sets }).catch(() => undefined);
  }
  const after = track.getSettings();
  const locked = LOCK_PARTS.filter((part) => after[MODE[part]] === 'manual');
  return { locked, missing: LOCK_PARTS.filter((part) => !locked.includes(part)) };
}

// Powrót do automatu, np. przy ustawianiu kamery w kroku „Kadr”. Błąd (zatrzymana ścieżka, brak trybu) niczego nie zmienia.
export async function unlockCameraSettings(track: LockableTrack): Promise<void> {
  const sets = LOCK_PARTS.filter((part) => supports(track, part, 'continuous')).map((part) => ({ [MODE[part]]: 'continuous' }));
  if (sets.length === 0) {
    return;
  }
  const zoom = track.getSettings().zoom;
  await track.applyConstraints({ advanced: typeof zoom === 'number' ? [...sets, { zoom }] : sets }).catch(() => undefined);
}
