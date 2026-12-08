import { pl } from '../i18n/pl';
import { SpeakerIcon, SpeakerOffIcon } from './icons';

// Etykieta WIELKIMI literami z rozstrzeleniem, jak w makiecie kibica.
export const spectatorLabelClass = 'font-display text-sm font-bold tracking-[0.14em] text-(--color-text-muted) uppercase lg:text-[15px]';

// Kropka stanu nigdy nie stoi sama: obok jest tekst „Na żywo”.
export function LivePill({ live }: { live: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-(--radius-pill) bg-(--color-surface-soft) px-2.5 py-1 font-display text-sm font-bold tracking-[0.14em] text-(--color-text) uppercase lg:px-3.5 lg:text-[15px]">
      {live && <span aria-hidden="true" className="size-2 rounded-full bg-(--color-status-ok)" />}
      {live ? pl.spectatorLive : pl.spectatorEnded}
    </span>
  );
}

// Głos lektora kibica. Nazwa dla czytnika to „Głos”, stan niesie aria-pressed, a napis „Włącz głos” / „Wyłącz głos” jest dla oka.
export function SpectatorVoiceButton({ enabled, onChange }: { enabled: boolean; onChange(next: boolean): void }) {
  return (
    <button
      type="button"
      aria-pressed={enabled}
      onClick={() => onChange(!enabled)}
      className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-(--radius-pill) bg-(--color-surface-soft) px-3.5 font-display text-base font-bold text-(--color-text) shadow-(--shadow-inset-line) focus-visible:shadow-(--focus-ring) focus-visible:outline-none lg:text-lg"
    >
      {enabled ? <SpeakerIcon className="text-[18px]" /> : <SpeakerOffIcon className="text-[18px] text-(--color-text-sub)" />}
      <span className="sr-only">{pl.voice}</span>
      <span aria-hidden="true">{enabled ? pl.spectatorVoiceTurnOff : pl.spectatorVoiceTurnOn}</span>
    </button>
  );
}

export function SpectatorBadge() {
  return (
    <span className="font-display text-[15px] font-bold tracking-[0.14em] text-(--color-text-muted) uppercase">{pl.spectatorBadge}</span>
  );
}

export function startTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

export function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
}
