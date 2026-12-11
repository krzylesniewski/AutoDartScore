import type { SpectatorMatch } from '@autoscore/schema';
import { useEffect, useRef, useState } from 'react';
import { getSpectatorMatch } from '../api/client';
import { SPECTATOR_MATCH_POLL_MS, usePublicPoll } from '../api/use-public-poll';
import { useSpectatorVoice } from '../audio/use-spectator-voice';
import { Notice } from '../components/Notice';
import { PublicBrand } from '../components/PublicBrand';
import { LivePill, SpectatorVoiceButton } from '../components/SpectatorBits';
import { SpectatorBoard } from '../components/SpectatorBoard';
import { SpectatorProgressChart } from '../components/SpectatorProgressChart';
import { SpectatorLegSwitch, SpectatorRoundsTable } from '../components/SpectatorRoundsTable';
import { SpectatorStatsTable } from '../components/SpectatorStatsTable';
import { TrophyIcon } from '../components/icons';
import { spectatorAnnouncement } from '../game/spectator-announcements';
import { SPECTATOR_HREF } from '../game/spectator-href';
import { pl } from '../i18n/pl';

export interface SpectatorMatchScreenProps {
  matchId: string;
}

function BackLink({ className = '' }: { className?: string }) {
  return (
    <a
      href={SPECTATOR_HREF}
      className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 self-start font-display text-lg font-bold text-(--color-text-sub) hover:text-(--color-text) lg:text-xl ${className}`}
    >
      <span aria-hidden="true" className="text-[26px] leading-none lg:text-[28px]">
        ‹
      </span>
      {pl.spectatorAllMatches}
    </a>
  );
}

// „Mecz 1v1 · 301 · double-out · best of 3”, na szerokim ekranie z bieżącym legiem.
function metaParts(data: SpectatorMatch): string[] {
  const parts = [data.tournamentLabel ?? (data.type === 'match' ? pl.typeMatch : pl.typeCasual)];
  if (data.match.startingScore !== null) {
    parts.push(String(data.match.startingScore));
  }
  parts.push(pl.spectatorDoubleOut);
  parts.push(data.match.legsToWin === null ? pl.spectatorPlayers(data.match.players.length) : pl.spectatorBestOf(data.match.legsToWin));
  return parts;
}

function FinishedBanner({ data }: { data: SpectatorMatch }) {
  if (data.match.status !== 'finished') {
    return null;
  }
  const winner = data.match.players.find((player) => player.id === data.match.winnerId);
  const text = winner === undefined ? pl.spectatorCasualDone : pl.spectatorWinner(winner.name);
  return <Notice text={text} tone="status" appearance="raised" icon={<TrophyIcon className="size-6 text-(--color-gold)" />} />;
}

// Kto co rzucił: tablica wyników z bieżącą turą, przebieg lega kolejka po kolejce, statystyki i wykres. Pyta API co 3 s.
// Telefon: jedna kolumna. Od lg dwie (tablica ze statystykami | przebieg), od xl trzy jak na makiecie TV.
function MatchView({ data }: { data: SpectatorMatch }) {
  const [picked, setPicked] = useState<number | null>(null);
  const legs = data.legs;
  const current = legs.at(-1) ?? null;
  const selected = legs.find((leg) => leg.legIndex === picked) ?? current;
  const live = data.match.status === 'in_progress';
  const open =
    live && selected === current && data.match.currentPlayerId !== null
      ? { playerId: data.match.currentPlayerId, darts: data.currentDarts }
      : null;
  const finished = new Set(data.placements.map((entry) => entry.playerId));
  const startingScore = data.match.startingScore;
  // Zabawa 3-4 graczy: węższy przebieg i szersza kolumna statystyk, żeby zmieściła się kolumna na każdego gracza.
  const many = data.match.players.length > 2;

  return (
    <div
      className={`grid grid-cols-1 content-start gap-(--space-5) lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-(--space-page) ${many ? 'xl:grid-cols-[minmax(0,360fr)_minmax(0,540fr)_minmax(0,428fr)]' : 'xl:grid-cols-[minmax(0,400fr)_minmax(0,620fr)_minmax(0,308fr)]'}`}
    >
      <div className="flex min-w-0 flex-col gap-(--space-5) lg:col-start-1">
        <FinishedBanner data={data} />
        <SpectatorBoard data={data} />
      </div>
      <div className="flex min-w-0 flex-col gap-2 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        {legs.length > 1 && selected !== null && (
          <SpectatorLegSwitch legs={legs} players={data.match.players} selected={selected.legIndex} live={live} onSelect={setPicked} />
        )}
        <SpectatorRoundsTable leg={selected} players={data.match.players} open={open} finished={finished} />
      </div>
      <div className="flex min-w-0 flex-col gap-(--space-5) lg:col-start-1 xl:col-start-3 xl:row-start-1">
        <SpectatorStatsTable players={data.match.players} summary={data.summary} legs={legs} />
        {selected !== null && startingScore !== null && selected.turns.length > 0 && (
          <SpectatorProgressChart leg={selected} players={data.match.players} startingScore={startingScore} />
        )}
      </div>
    </div>
  );
}

export function SpectatorMatchScreen({ matchId }: SpectatorMatchScreenProps) {
  const match = usePublicPoll(() => getSpectatorMatch(matchId), [matchId], SPECTATOR_MATCH_POLL_MS);
  const data = match.data;
  const voice = useSpectatorVoice();
  const { announce } = voice;
  // Punkt odniesienia odczytu przesuwa się przy każdym odpytaniu, także przy wyłączonym głosie, więc po włączeniu
  // lektor czyta tylko tury rzucone później.
  const previous = useRef<SpectatorMatch | null>(null);
  useEffect(() => {
    if (data === null) {
      return;
    }
    const events = spectatorAnnouncement(previous.current, data);
    previous.current = data;
    announce(events);
  }, [data, announce]);
  const live = data !== null && data.match.status === 'in_progress';
  const voiceButton = live ? <SpectatorVoiceButton enabled={voice.enabled} onChange={voice.setEnabled} /> : null;
  const meta = data === null ? null : metaParts(data);
  const legText = data !== null && data.type === 'match' ? ` · ${pl.spectatorLegLabel(data.legIndex + 1).toLowerCase()}` : '';

  let content;
  if (match.status === 'not_found') {
    content = (
      <div className="flex flex-col items-start gap-3">
        <Notice text={pl.spectatorMatchGone} />
        <BackLink />
      </div>
    );
  } else if (match.status === 'error') {
    content = (
      <div className="flex flex-col items-start gap-3">
        <Notice text={pl.spectatorMatchFailed} />
        <BackLink />
      </div>
    );
  } else if (data === null || meta === null) {
    content = <p className="text-(--color-text-muted)">{pl.loading}</p>;
  } else {
    content = (
      <>
        <div className="flex flex-col lg:hidden">
          <div className="flex items-center justify-between gap-3">
            <BackLink />
            {voiceButton}
          </div>
          <p className="text-sm text-(--color-text-sub)">{meta.join(' · ')}</p>
        </div>
        {match.refreshFailed && <Notice text={pl.publicRefreshFailed} tone="status" appearance="soft" />}
        <MatchView data={data} />
      </>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PublicBrand
        preview={false}
        aside={
          data === null ? undefined : (
            <span className="flex items-center gap-3">
              {voiceButton !== null && <span className="hidden lg:contents">{voiceButton}</span>}
              <LivePill live={live} />
            </span>
          )
        }
      >
        {meta !== null && (
          <span className="hidden min-w-0 flex-1 items-center gap-6 lg:ml-4 lg:flex">
            <BackLink />
            <span className="min-w-0 truncate text-base text-(--color-text-sub)">
              {meta.join(' · ')}
              {legText}
            </span>
          </span>
        )}
      </PublicBrand>
      <main className="flex min-h-0 flex-1 flex-col gap-(--space-5) overflow-auto px-4 pt-2 pb-6 sm:px-8 lg:px-(--space-page) lg:pt-6">
        <h1 className="sr-only">
          {data === null ? pl.spectatorRounds : data.match.players.map((player) => player.name).join(pl.spectatorVersus)}
        </h1>
        {content}
      </main>
    </div>
  );
}
