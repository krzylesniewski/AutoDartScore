import type { SpectatorMatch } from '@autoscore/schema';
import { getSpectatorMatch } from '../api/client';
import { SPECTATOR_MATCH_POLL_MS, usePublicPoll } from '../api/use-public-poll';
import { Notice } from '../components/Notice';
import { PublicBrand } from '../components/PublicBrand';
import { SpectatorBoard } from '../components/SpectatorBoard';
import { SpectatorRoundsTable } from '../components/SpectatorRoundsTable';
import { SpectatorStatsTable } from '../components/SpectatorStatsTable';
import { TrophyIcon } from '../components/icons';
import { SPECTATOR_HREF } from '../game/spectator-href';
import { pl } from '../i18n/pl';

export interface SpectatorMatchScreenProps {
  matchId: string;
}

function BackLink() {
  return (
    <a
      href={SPECTATOR_HREF}
      className="inline-flex min-h-11 items-center gap-2 self-start font-display text-lg font-bold text-(--color-text-sub)"
    >
      <span aria-hidden="true" className="text-2xl leading-none">
        ‹
      </span>
      {pl.spectatorAllMatches}
    </a>
  );
}

function matchTitle(data: SpectatorMatch): string {
  const type = data.type === 'match' ? pl.typeMatch : pl.typeCasual;
  const parts = [data.tournamentLabel ?? type, String(data.match.startingScore ?? '')];
  if (data.match.legsToWin !== null) {
    parts.push(pl.spectatorBestOf(data.match.legsToWin));
  }
  if (data.type === 'match') {
    parts.push(pl.spectatorLegNow(data.legIndex + 1));
  }
  return parts.join(' · ');
}

function FinishedBanner({ data }: { data: SpectatorMatch }) {
  if (data.match.status !== 'finished') {
    return null;
  }
  const winner = data.match.players.find((player) => player.id === data.match.winnerId);
  const text = winner === undefined ? pl.spectatorCasualDone : pl.spectatorWinner(winner.name);
  return <Notice text={text} tone="status" appearance="raised" icon={<TrophyIcon className="size-6 text-(--color-gold)" />} />;
}

// Kto co rzucił: tablica wyników, przebieg lega kolejka po kolejce i statystyki meczu. Pyta API co 3 s.
// Od lg tablica i przebieg są po lewej, statystyki po prawej, więc na TV wszystko mieści się bez przewijania strony.
function MatchView({ data }: { data: SpectatorMatch }) {
  const open = data.match.currentPlayerId === null ? null : { playerId: data.match.currentPlayerId, darts: data.currentDarts };
  return (
    <>
      <div className="flex flex-col gap-1">
        <BackLink />
        <h1 className="font-display text-[32px] leading-tight font-extrabold">
          {data.match.players.map((player) => player.name).join(pl.spectatorVersus)}
        </h1>
        <p className="font-display text-(length:--text-label) font-bold tracking-[0.14em] text-(--color-text-muted) uppercase">
          {matchTitle(data)}
        </p>
      </div>
      <FinishedBanner data={data} />
      <div className="grid grid-cols-1 content-start gap-(--space-6) lg:grid-cols-[minmax(0,1fr)_minmax(320px,420px)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-(--space-6)">
          <SpectatorBoard data={data} />
          <SpectatorRoundsTable legs={data.legs} players={data.match.players} open={data.match.status === 'in_progress' ? open : null} />
        </div>
        <SpectatorStatsTable players={data.match.players} summary={data.summary} legs={data.legs} />
      </div>
    </>
  );
}

export function SpectatorMatchScreen({ matchId }: SpectatorMatchScreenProps) {
  const match = usePublicPoll(() => getSpectatorMatch(matchId), [matchId], SPECTATOR_MATCH_POLL_MS);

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
  } else if (match.data === null) {
    content = <p className="text-(--color-text-muted)">{pl.loading}</p>;
  } else {
    content = (
      <>
        {match.refreshFailed && <Notice text={pl.publicRefreshFailed} tone="status" appearance="soft" />}
        <MatchView data={match.data} />
      </>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PublicBrand />
      <main className="flex min-h-0 flex-1 flex-col gap-(--space-6) overflow-auto px-4 pt-4 pb-6 sm:px-8 lg:px-(--space-page) lg:pt-6">
        {content}
      </main>
    </div>
  );
}
