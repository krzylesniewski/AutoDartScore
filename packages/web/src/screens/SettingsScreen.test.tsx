import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAnnouncer } from '../audio/use-announcer';
import { Keypad } from '../components/Keypad';
import { SettingsScreen } from './SettingsScreen';

function radio(name: string): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('radio', { name });
}

function toggle(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

function blockStorage(): void {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
}

// Hook useAnnouncer od razu wczytuje nagrania, a jsdom nie ma load().
class FakeAudio {
  currentTime = 0;
  preload = '';

  play(): Promise<void> {
    return Promise.resolve();
  }

  pause(): void {}

  load(): void {}

  addEventListener(): void {}
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

let cameraLists: unknown[];
let requests: { url: string; method: string }[];

beforeEach(() => {
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('speechSynthesis', { speak: vi.fn(), cancel: vi.fn(), getVoices: () => [] });
  cameraLists = [[]];
  requests = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      requests.push({ url, method });
      if (url === '/api/cameras' && method === 'GET') {
        const list = cameraLists.length > 1 ? cameraLists.shift() : cameraLists[0];
        return Promise.resolve(json(200, list));
      }
      if (method === 'DELETE') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(json(404, { error: 'not_found', message: 'Not found' }));
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('SettingsScreen', () => {
  it('shows the heading and the subtitle', () => {
    render(<SettingsScreen />);
    expect(screen.getByRole('heading', { level: 1, name: 'Ustawienia' })).toBeTruthy();
    expect(screen.getByText('Zapisane na tym urządzeniu')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Klawiatura' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Dźwięk' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Gra' })).toBeTruthy();
  });

  it('marks the settings page in the nav', () => {
    render(<SettingsScreen />);
    expect(screen.getByRole('link', { name: 'Ustawienia' }).getAttribute('aria-current')).toBe('page');
  });

  it('selects Koło by default with a check mark on the selected card only', () => {
    render(<SettingsScreen />);
    expect(radio('Koło').checked).toBe(true);
    expect(radio('Siatka').checked).toBe(false);
    expect(radio('Koło').closest('label')?.textContent).toContain('✓');
    expect(radio('Siatka').closest('label')?.textContent).not.toContain('✓');
    for (const name of ['Koło', 'Siatka']) {
      expect(radio(name).closest('label')?.querySelector('svg')).not.toBeNull();
    }
  });

  it('preselects a stored grid', () => {
    localStorage.setItem('autoscore.keypadLayout', 'grid');
    render(<SettingsScreen />);
    expect(radio('Siatka').checked).toBe(true);
    expect(radio('Koło').checked).toBe(false);
  });

  it('shows Koło for an unknown stored layout', () => {
    localStorage.setItem('autoscore.keypadLayout', 'hex');
    render(<SettingsScreen />);
    expect(radio('Koło').checked).toBe(true);
  });

  it('stores the picked layout and the keypad uses it', () => {
    const { unmount } = render(<SettingsScreen />);
    fireEvent.click(radio('Siatka'));
    expect(radio('Siatka').checked).toBe(true);
    expect(localStorage.getItem('autoscore.keypadLayout')).toBe('grid');
    unmount();

    render(<Keypad onHit={vi.fn()} onRestMiss={vi.fn()} onUndo={vi.fn()} disabled={false} undoDisabled={false} checkout={null} />);
    for (const segment of ['20', '1', '5']) {
      expect(screen.getByRole('button', { name: segment }).style.left).toBe('');
    }
  });

  it('stores ring when Koło is picked', () => {
    localStorage.setItem('autoscore.keypadLayout', 'grid');
    render(<SettingsScreen />);
    fireEvent.click(radio('Koło'));
    expect(radio('Koło').checked).toBe(true);
    expect(localStorage.getItem('autoscore.keypadLayout')).toBe('ring');
  });

  it('turns voice and effects on by default and stores off', () => {
    render(<SettingsScreen />);
    expect(toggle('Głos').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Efekty dźwiękowe').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggle('Głos'));
    fireEvent.click(toggle('Efekty dźwiękowe'));
    expect(toggle('Głos').getAttribute('aria-pressed')).toBe('false');
    expect(toggle('Efekty dźwiękowe').getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('autoscore.voice')).toBe('off');
    expect(localStorage.getItem('autoscore.effects')).toBe('off');

    fireEvent.click(toggle('Głos'));
    expect(localStorage.getItem('autoscore.voice')).toBe('on');
  });

  it('shows stored off values as not pressed', () => {
    localStorage.setItem('autoscore.voice', 'off');
    localStorage.setItem('autoscore.effects', 'off');
    render(<SettingsScreen />);
    expect(toggle('Głos').getAttribute('aria-pressed')).toBe('false');
    expect(toggle('Efekty dźwiękowe').getAttribute('aria-pressed')).toBe('false');
  });

  it('gives the game the switches turned off in settings', () => {
    render(<SettingsScreen />);
    fireEvent.click(toggle('Głos'));
    const voiceOnly = renderHook(useAnnouncer);
    expect(voiceOnly.result.current.voiceEnabled).toBe(false);
    expect(voiceOnly.result.current.effectsEnabled).toBe(true);
    voiceOnly.unmount();

    fireEvent.click(toggle('Efekty dźwiękowe'));
    const both = renderHook(useAnnouncer);
    expect(both.result.current.effectsEnabled).toBe(false);
  });

  it('shows the switches turned off in the game', () => {
    const { result, unmount } = renderHook(useAnnouncer);
    act(() => {
      result.current.setVoiceEnabled(false);
      result.current.setEffectsEnabled(false);
    });
    unmount();

    render(<SettingsScreen />);
    expect(toggle('Głos').getAttribute('aria-pressed')).toBe('false');
    expect(toggle('Efekty dźwiękowe').getAttribute('aria-pressed')).toBe('false');
  });

  it('turns zero comments off by default and stores on and off', () => {
    render(<SettingsScreen />);
    expect(toggle('Komentarze do zera').getAttribute('aria-pressed')).toBe('false');
    expect(toggle('Komentarze do zera').textContent).toContain('wyłączone');

    fireEvent.click(toggle('Komentarze do zera'));
    expect(toggle('Komentarze do zera').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Komentarze do zera').textContent).toContain('włączone');
    expect(localStorage.getItem('autoscore.zeroComments')).toBe('on');

    fireEvent.click(toggle('Komentarze do zera'));
    expect(toggle('Komentarze do zera').getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('autoscore.zeroComments')).toBe('off');
  });

  it('disables zero comments while the voice is stored off', () => {
    localStorage.setItem('autoscore.voice', 'off');
    localStorage.setItem('autoscore.zeroComments', 'on');
    render(<SettingsScreen />);
    expect(toggle('Komentarze do zera').hasAttribute('disabled')).toBe(true);
    expect(toggle('Komentarze do zera').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the stored zero comments choice when the voice goes off and on', () => {
    render(<SettingsScreen />);
    fireEvent.click(toggle('Komentarze do zera'));

    fireEvent.click(toggle('Głos'));
    expect(toggle('Komentarze do zera').hasAttribute('disabled')).toBe(true);
    expect(toggle('Komentarze do zera').getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('autoscore.zeroComments')).toBe('on');

    fireEvent.click(toggle('Głos'));
    expect(toggle('Komentarze do zera').hasAttribute('disabled')).toBe(false);
    expect(toggle('Komentarze do zera').getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('autoscore.zeroComments')).toBe('on');
  });

  it('picks Polski and Mężczyzna by default in the Dźwięk section', () => {
    render(<SettingsScreen />);
    const sound = screen.getByRole('region', { name: 'Dźwięk' });
    const language = within(sound).getByRole('group', { name: 'Język lektora' });
    const gender = within(sound).getByRole('group', { name: 'Głos lektora' });
    expect(within(language).getByRole('button', { name: 'Polski' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(language).getByRole('button', { name: 'English' }).getAttribute('aria-pressed')).toBe('false');
    expect(within(language).getByRole('button', { name: 'English' }).getAttribute('lang')).toBe('en');
    expect(within(gender).getByRole('button', { name: 'Mężczyzna' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(gender).getByRole('button', { name: 'Kobieta' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('stores the announcer voice from the language and the gender', () => {
    render(<SettingsScreen />);
    fireEvent.click(toggle('English'));
    expect(localStorage.getItem('autoscore.announcerVoice')).toBe('en-m');
    fireEvent.click(toggle('Kobieta'));
    expect(localStorage.getItem('autoscore.announcerVoice')).toBe('en-f');
    expect(toggle('English').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Kobieta').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle('Polski'));
    expect(localStorage.getItem('autoscore.announcerVoice')).toBe('pl-f');
    expect(toggle('Mężczyzna').getAttribute('aria-pressed')).toBe('false');
  });

  it('preselects a stored announcer voice', () => {
    localStorage.setItem('autoscore.announcerVoice', 'en-f');
    render(<SettingsScreen />);
    expect(toggle('English').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Kobieta').getAttribute('aria-pressed')).toBe('true');
  });

  it('shows the default voice for an unknown stored value', () => {
    localStorage.setItem('autoscore.announcerVoice', 'de-m');
    render(<SettingsScreen />);
    expect(toggle('Polski').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Mężczyzna').getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the announcer voice in memory when localStorage throws', () => {
    blockStorage();
    const first = render(<SettingsScreen />);
    fireEvent.click(toggle('English'));
    fireEvent.click(toggle('Kobieta'));
    expect(toggle('English').getAttribute('aria-pressed')).toBe('true');
    first.unmount();

    render(<SettingsScreen />);
    expect(toggle('English').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Kobieta').getAttribute('aria-pressed')).toBe('true');
    // Zapas w pamięci zostaje między testami, więc wracamy do domyślnego głosu.
    fireEvent.click(toggle('Polski'));
    fireEvent.click(toggle('Mężczyzna'));
  });

  it('turns checkout hints on by default and stores off and on', () => {
    render(<SettingsScreen />);
    expect(toggle('Podpowiedzi zamknięcia').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle('Podpowiedzi zamknięcia'));
    expect(toggle('Podpowiedzi zamknięcia').getAttribute('aria-pressed')).toBe('false');
    expect(toggle('Podpowiedzi zamknięcia').textContent).toContain('wyłączone');
    expect(localStorage.getItem('autoscore.checkoutHints')).toBe('off');
    fireEvent.click(toggle('Podpowiedzi zamknięcia'));
    expect(localStorage.getItem('autoscore.checkoutHints')).toBe('on');
  });

  it('shows stored off checkout hints as not pressed', () => {
    localStorage.setItem('autoscore.checkoutHints', 'off');
    render(<SettingsScreen />);
    expect(toggle('Podpowiedzi zamknięcia').getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the defaults and still changes on screen when localStorage throws', () => {
    blockStorage();
    render(<SettingsScreen />);
    expect(radio('Koło').checked).toBe(true);
    expect(toggle('Głos').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Efekty dźwiękowe').getAttribute('aria-pressed')).toBe('true');
    expect(toggle('Komentarze do zera').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(radio('Siatka'));
    fireEvent.click(toggle('Głos'));
    fireEvent.click(toggle('Efekty dźwiękowe'));
    expect(radio('Siatka').checked).toBe(true);
    expect(toggle('Głos').getAttribute('aria-pressed')).toBe('false');
    expect(toggle('Efekty dźwiękowe').getAttribute('aria-pressed')).toBe('false');
  });

  it('shows the Kamera section under Gra with the empty phone list', async () => {
    render(<SettingsScreen />);
    const section = screen.getByRole('region', { name: 'Kamera' });
    expect(within(section).getByRole('heading', { level: 2, name: 'Kamera' }).className).toBe(
      within(screen.getByRole('region', { name: 'Gra' })).getByRole('heading', { level: 2 }).className,
    );
    expect(screen.getByRole('region', { name: 'Gra' }).nextElementSibling).toBe(section);
    expect(await within(section).findByText('Brak sparowanych telefonów')).toBeTruthy();
    expect(within(section).getByRole('button', { name: 'Dodaj telefon' })).toBeTruthy();
    expect(requests).toContainEqual({ url: '/api/cameras', method: 'GET' });
  });

  it('lists phones with the fallback name and disconnects one', async () => {
    const phone = {
      id: 'aaaaaaaaaaaaaaaa',
      name: null,
      pairedAt: '2026-10-15T18:30:00.000Z',
      lastSeenAt: '2026-10-15T18:30:00.000Z',
      liveHits: true,
    };
    cameraLists = [[phone], []];
    render(<SettingsScreen />);
    const section = screen.getByRole('region', { name: 'Kamera' });
    fireEvent.click(await within(section).findByRole('button', { name: 'Odłącz: Telefon' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Odłączyć telefon?' })).getByRole('button', { name: 'Odłącz' }));
    expect(await within(section).findByText('Brak sparowanych telefonów')).toBeTruthy();
    expect(requests).toContainEqual({ url: '/api/cameras/aaaaaaaaaaaaaaaa', method: 'DELETE' });
  });

  it('keeps the nav voice status in step with the voice switch', () => {
    render(<SettingsScreen />);
    expect(screen.getByText('Głos: włączony')).toBeTruthy();
    fireEvent.click(toggle('Głos'));
    expect(screen.getByText('Głos: wyłączony')).toBeTruthy();
    fireEvent.click(toggle('Głos'));
    expect(screen.getByText('Głos: włączony')).toBeTruthy();
  });
});
