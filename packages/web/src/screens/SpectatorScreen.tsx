import type { PublicMatchPlayer, SpectatorList, SpectatorListItem } from '@autoscore/schema';
import { useId } from 'react';
import { getSpectatorList } from '../api/client';
import { SPECTATOR_LIST_POLL_MS, usePublicPoll } from '../api/use-public-poll';
import { Avatar } from '../components/Avatar';
import { Notice } from '../components/Notice';
import { PublicBrand } from '../components/PublicBrand';
import { SpectatorBadge, minutesSince, spectatorLabelClass, startTime } from '../components/SpectatorBits';
import { TargetIcon, ThrowingIcon, TrophyIcon } from '../components/icons';
import { spectatorMatchHref } from '../game/spectator-href';
import { pl } from '../i18n/pl';

function gameLabel(item: SpectatorListItem): string {
  const parts = [item.tournamentLabel ?? (item.type === 'match' ? pl.typeMatch : pl.typeCasual), String(item.startingScore)];
  if (item.legsToWin !== null) {
    parts.push(pl.spectatorBestOfShort(item.legsToWin));
  } else {
    parts.push(pl.spectatorPlayers(item.players.length));
  }
  return parts.join(' · ');
}

function footer(item: SpectatorListItem, now: number): string {
  if (item.startedAt === null) {
    return pl.spectatorNotStarted;
  }
  return `${pl.spectatorSince(startTime(item.startedAt))} · ${pl.spectatorLastThrow(minutesSince(item.lastActivityAt, now))}`;
}

function PlayerRow({ item, player }: { item: SpectatorListItem; player: PublicMatchPlayer }) {
  const throwing = player.id === item.currentPlayerId;
  const place = item.placements.find((entry) => entry.playerId === player.id)?.place ?? null;
  const legs = item.legsToWin !== null && player.legsWon !== null ? pl.spectatorLegs(player.legsWon) : null;
  const sub = throwing ? [pl.spectatorThrowingNow, legs].filter((part) => part !== null).join(' · ') : legs;
  const tone = throwing
    ? 'bg-(--color-surface-soft) ring-1 ring-(--color-accent) ring-inset'
    : 'bg-(--color-surface-softer) shadow-(--shadow-inset-line)';
  return (
    <li className={`flex min-w-0 items-center gap-3 rounded-(--radius-button) px-2.5 py-2 ${tone}`}>
      <Avatar name={player.name} avatar={player.avatar} color={player.color} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-display text-[22px] leading-tight font-bold">{player.name}</span>
        {sub !== null && (
          <span className="flex items-center gap-1 text-[13px] text-(--color-text-sub)">
            {throwing && <ThrowingIcon className="size-3 shrink-0 text-(--color-accent)" />}
            {sub}
          </span>
        )}
      </span>
      {place !== null ? (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-(--radius-pill) bg-(--color-surface-soft) px-2.5 py-1 font-display text-base font-extrabold text-(--color-gold)">
          <TrophyIcon className="size-3.5" />
          {pl.spectatorPlace(place)}
        </span>
      ) : (
        <span
          className={`shrink-0 font-display text-[40px] leading-none font-extrabold tabular-nums ${throwing ? 'text-(--color-text)' : 'text-(--color-text-sub)'}`}
        >
          <span className="sr-only">{pl.spectatorRemaining} </span>
          {player.remaining ?? ''}
        </span>
      )}
    </li>
  );
}

function GameCard({ item, now }: { item: SpectatorListItem; now: number }) {
  const names = item.players.map((player) => player.name).join(pl.spectatorVersus);
  return (
    <a
      href={spectatorMatchHref(item.id)}
      aria-label={pl.spectatorOpen(`${item.type === 'match' ? pl.typeMatch : pl.typeCasual}: ${names}`)}
      className="flex min-h-11 flex-col gap-3 rounded-(--radius-card) bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) p-4 text-(--color-text) no-underline shadow-(--shadow-card)"
    >
      <span className={`flex items-baseline justify-between gap-3 ${spectatorLabelClass}`}>
        <span className="min-w-0 truncate">{gameLabel(item)}</span>
        {item.type === 'match' && <span className="shrink-0">{pl.spectatorLegLabel(item.legIndex + 1)}</span>}
      </span>
      <ul className="flex flex-col gap-2">
        {item.players.map((player) => (
          <PlayerRow key={player.id} item={item} player={player} />
        ))}
      </ul>
      <span className="flex items-center justify-between gap-3 text-[13px] text-(--color-text-muted)">
        <span>{footer(item, now)}</span>
        <span aria-hidden="true" className="font-display text-lg font-bold text-(--color-text-sub)">
          ›
        </span>
      </span>
    </a>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-(--radius-panel) bg-(--color-surface-softer) px-6 py-10 text-center shadow-(--shadow-inset-line)">
      <TargetIcon className="text-[56px] text-(--color-text-muted)" />
      <p className="font-display text-[28px] leading-tight font-extrabold">{pl.spectatorEmpty}</p>
      <p className="max-w-sm text-[15px] leading-normal text-(--color-text-sub)">{pl.spectatorEmptyHint}</p>
    </div>
  );
}

async function loadList(): Promise<{ list: SpectatorList; receivedAt: number }> {
  const list = await getSpectatorList();
  return { list, receivedAt: Date.now() };
}

// Otwarta lista gier w trakcie, bez logowania. Pyta API co 5 s, więc nowa gra pojawia się sama.
export function SpectatorScreen() {
  const titleId = useId();
  // Czas odebrania odpowiedzi liczy „N min temu”, więc render zostaje czysty, a napis odświeża się z każdym odpytaniem.
  const list = usePublicPoll(loadList, ['spectator'], SPECTATOR_LIST_POLL_MS);

  let content;
  if (list.status === 'error' || list.status === 'not_found') {
    content = <Notice text={pl.spectatorLoadFailed} />;
  } else if (list.data === null) {
    content = <p className="text-(--color-text-muted)">{pl.loading}</p>;
  } else if (list.data.list.matches.length === 0) {
    content = <EmptyState />;
  } else {
    const { receivedAt } = list.data;
    content = (
      <ul className="grid grid-cols-1 gap-(--space-5) md:grid-cols-2 xl:grid-cols-3">
        {list.data.list.matches.map((item) => (
          <li key={item.id}>
            <GameCard item={item} now={receivedAt} />
          </li>
        ))}
      </ul>
    );
  }

  const count = list.data?.list.matches.length ?? null;
  return (
    <div className="flex h-full flex-col">
      <PublicBrand preview={false} aside={<SpectatorBadge />} />
      <main
        aria-labelledby={titleId}
        className="flex min-h-0 flex-1 flex-col gap-(--space-5) overflow-auto px-4 pt-4.5 pb-6 sm:px-8 lg:px-(--space-page) lg:pt-6"
      >
        <div className="flex flex-col gap-1">
          <h1 id={titleId} className="font-display text-[48px] leading-none font-black lg:text-[64px]">
            {pl.spectatorTitle}
          </h1>
          {count !== null && count > 0 && (
            <p className="flex items-center gap-2 text-[15px] text-(--color-text-sub)">
              <span aria-hidden="true" className="size-2 rounded-full bg-(--color-status-ok)" />
              {pl.spectatorLiveCount(count)}
            </p>
          )}
        </div>
        {list.refreshFailed && <Notice text={pl.publicRefreshFailed} tone="status" appearance="soft" />}
        {content}
      </main>
    </div>
  );
}
