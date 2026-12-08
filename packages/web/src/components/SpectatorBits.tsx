import { pl } from '../i18n/pl';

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
