import type { SpectatorListItem } from '@autoscore/schema';
import { useId } from 'react';
import { getSpectatorList } from '../api/client';
import { SPECTATOR_LIST_POLL_MS, usePublicPoll } from '../api/use-public-poll';
import { Avatar } from '../components/Avatar';
import { Notice } from '../components/Notice';
import { PublicBrand } from '../components/PublicBrand';
import { ThrowingIcon } from '../components/icons';
import { spectatorMatchHref } from '../game/spectator-href';
import { pl } from '../i18n/pl';

const labelClass = 'font-display text-(length:--text-label) font-bold tracking-[0.14em] text-(--color-text-muted) uppercase';

export function startTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

function gameLabel(item: SpectatorListItem): string {
  const type = item.type === 'match' ? pl.typeMatch : pl.typeCasual;
  const parts = [item.tournamentLabel ?? type, String(item.startingScore)];
  if (item.legsToWin !== null) {
    parts.push(pl.spectatorBestOf(item.legsToWin));
  }
  return parts.join(' · ');
}

function GameCard({ item }: { item: SpectatorListItem }) {
  return (
    <a
      href={spectatorMatchHref(item.id)}
      className="flex min-h-11 flex-col gap-2 rounded-(--radius-card) bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) px-4 py-3 text-(--color-text) no-underline shadow-(--shadow-card)"
    >
      <span className="flex items-center justify-between gap-3">
        <span className={labelClass}>{gameLabel(item)}</span>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[15px] text-(--color-text)">
          <span aria-hidden="true" className="size-2 rounded-full bg-(--color-accent)" />
          {pl.tagLive}
        </span>
      </span>
      <ul className="flex flex-col gap-1.5">
        {item.players.map((player) => {
          const throwing = player.id === item.currentPlayerId;
          const place = item.placements.find((entry) => entry.playerId === player.id)?.place ?? null;
          return (
            <li key={player.id} className="flex min-w-0 items-center gap-3">
              <Avatar name={player.name} avatar={player.avatar} color={player.color} current={throwing} />
              <span
                className={`min-w-0 flex-1 truncate font-display text-xl ${throwing ? 'font-extrabold' : 'font-semibold text-(--color-text-sub)'}`}
              >
                {player.name}
              </span>
              {throwing && (
                <span className="inline-flex shrink-0 items-center gap-1 text-[15px] text-(--color-text)">
                  <ThrowingIcon className="size-4 text-(--color-accent)" />
                  {pl.spectatorThrowing}
                </span>
              )}
              {place !== null && <span className="shrink-0 text-[15px] text-(--color-gold)">{pl.spectatorPlace(place)}</span>}
              {item.legsToWin !== null && player.legsWon !== null && (
                <span className="w-6 shrink-0 text-right font-display text-xl font-semibold text-(--color-text-muted) tabular-nums">
                  <span className="sr-only">{pl.spectatorLegsOf(player.legsWon, item.legsToWin)}</span>
                  <span aria-hidden="true">{player.legsWon}</span>
                </span>
              )}
              <span className="w-14 shrink-0 text-right font-display text-3xl font-black tabular-nums">
                <span className="sr-only">{pl.spectatorRemaining} </span>
                {player.remaining ?? ''}
              </span>
            </li>
          );
        })}
      </ul>
      <span className="text-sm text-(--color-text-muted)">
        {item.startedAt === null ? pl.spectatorNotStarted : pl.spectatorStarted(startTime(item.startedAt))}
      </span>
    </a>
  );
}

// Otwarta lista gier w trakcie, bez logowania. Pyta API co 5 s, więc nowa gra pojawia się sama.
export function SpectatorScreen() {
  const titleId = useId();
  const list = usePublicPoll(getSpectatorList, ['spectator'], SPECTATOR_LIST_POLL_MS);

  let content;
  if (list.status === 'error' || list.status === 'not_found') {
    content = <Notice text={pl.spectatorLoadFailed} />;
  } else if (list.data === null) {
    content = <p className="text-(--color-text-muted)">{pl.loading}</p>;
  } else if (list.data.matches.length === 0) {
    content = (
      <div className="sc-panel gap-1 px-4 py-6 sm:px-5.5">
        <p className="font-display text-2xl font-bold">{pl.spectatorEmpty}</p>
        <p className="text-(--color-text-muted)">{pl.spectatorEmptyHint}</p>
      </div>
    );
  } else {
    content = (
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.data.matches.map((item) => (
          <li key={item.id}>
            <GameCard item={item} />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <PublicBrand />
      <main
        aria-labelledby={titleId}
        className="flex min-h-0 flex-1 flex-col gap-(--space-6) overflow-auto px-4 pt-4 pb-6 sm:px-8 lg:px-(--space-page) lg:pt-6"
      >
        <h1 id={titleId} className="flex flex-wrap items-baseline gap-x-2 font-display text-[32px] leading-tight font-extrabold">
          {pl.spectatorLiveGames}{' '}
          <span className="font-body text-[15px] font-normal text-(--color-text-muted)">· {pl.spectatorLiveHint}</span>
        </h1>
        {list.refreshFailed && <Notice text={pl.publicRefreshFailed} tone="status" appearance="soft" />}
        {content}
      </main>
    </div>
  );
}
