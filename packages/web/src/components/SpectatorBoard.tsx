import { DARTS_PER_TURN, type PublicMatchPlayer, type SpectatorMatch } from '@autoscore/schema';
import { hitPoints } from '@autoscore/engine';
import { useId } from 'react';
import { suggestCheckout } from '../game/checkout';
import { fullHitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';
import { spectatorLabelClass } from './SpectatorBits';
import { ThrowingIcon, TrophyIcon } from './icons';

export interface SpectatorBoardProps {
  data: SpectatorMatch;
}

function throwingPlayer(data: SpectatorMatch): PublicMatchPlayer | null {
  if (data.match.status !== 'in_progress') {
    return null;
  }
  return data.match.players.find((player) => player.id === data.match.currentPlayerId) ?? null;
}

// Pod imieniem na TV, a na telefonie w osobnym wierszu pod wynikiem: kto rzuca, kto czeka, kto już skończył.
function Status({ data, player, throwing }: { data: SpectatorMatch; player: PublicMatchPlayer; throwing: boolean }) {
  if (data.placements.some((entry) => entry.playerId === player.id)) {
    return <span>{pl.spectatorFinished}</span>;
  }
  if (throwing) {
    return (
      <span className="inline-flex items-center gap-1">
        <ThrowingIcon className="size-3 text-(--color-accent) lg:size-3.5" />
        {pl.spectatorThrowing}
      </span>
    );
  }
  return <span>{data.match.status === 'in_progress' ? pl.spectatorWaiting : ''}</span>;
}

function PlayerCard({ data, player, throwing }: { data: SpectatorMatch; player: PublicMatchPlayer; throwing: boolean }) {
  const place = data.placements.find((entry) => entry.playerId === player.id)?.place ?? null;
  const legs = data.match.legsToWin !== null && player.legsWon !== null ? player.legsWon : null;
  const tone = throwing
    ? 'bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) shadow-(--shadow-card) ring-1 ring-(--color-accent)'
    : 'bg-(--color-surface-softer) shadow-(--shadow-inset-line)';
  // W zabawie 3-4 graczy kolumna tablicy jest węższa, więc wyniki są mniejsze niż w meczu 1v1.
  const many = data.match.players.length > 2;
  const score = throwing
    ? `text-[72px] ${many ? 'lg:text-[96px]' : 'lg:text-[128px]'}`
    : `text-[72px] text-(--color-text-sub) ${many ? 'lg:text-[72px]' : 'lg:text-[96px]'}`;
  const legsText =
    legs === null ? null : (
      <span>
        {pl.spectatorLegsWord} <b className="font-display text-lg text-(--color-text)">{legs}</b>
      </span>
    );
  return (
    <li
      className={`relative flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-(--radius-card) p-3.5 lg:flex-row lg:items-center lg:gap-4 lg:px-6 lg:py-4.5 ${tone}`}
    >
      {throwing && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-(--color-accent) lg:h-[5px]" />}
      <span className="flex min-w-0 flex-col gap-1.5 lg:flex-1">
        <span className="flex min-w-0 items-center gap-2 lg:gap-2.5">
          <Avatar name={player.name} avatar={player.avatar} color={player.color} size="medium" current={throwing} />
          <span className="min-w-0 truncate font-display text-[22px] font-bold lg:text-[34px]">{player.name}</span>
        </span>
        <span className="hidden items-center gap-1.5 text-base text-(--color-text-sub) lg:flex">
          <Status data={data} player={player} throwing={throwing} />
          {legs !== null && <span>· {pl.spectatorLegs(legs)}</span>}
        </span>
      </span>
      {place === null ? (
        <span className={`font-display leading-[0.95] font-extrabold tabular-nums lg:leading-[0.9] ${score}`}>
          <span className="sr-only">{pl.spectatorRemaining} </span>
          {player.remaining ?? ''}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 py-3 font-display text-[26px] leading-none font-extrabold whitespace-nowrap text-(--color-gold) lg:text-[32px]">
          <TrophyIcon className="text-[0.8em]" />
          {pl.spectatorPlace(place)}
        </span>
      )}
      <span className="flex items-center justify-between gap-2 text-[13px] text-(--color-text-sub) lg:hidden">
        <Status data={data} player={player} throwing={throwing} />
        {legsText}
      </span>
    </li>
  );
}

// Karta otwartej tury: trzy sloty, suma i trasa zamknięcia z pozostałego wyniku.
function TurnCard({ data, player }: { data: SpectatorMatch; player: PublicMatchPlayer }) {
  const titleId = useId();
  const darts = data.currentDarts;
  const sum = darts.reduce((total, dart) => total + hitPoints(dart), 0);
  const dartsLeft = DARTS_PER_TURN - darts.length;
  const remaining = player.remaining;
  const route =
    remaining !== null && (dartsLeft === 1 || dartsLeft === 2 || dartsLeft === 3) ? suggestCheckout(remaining, dartsLeft) : null;
  const slot = 'flex h-14 items-center justify-center rounded-[14px] lg:h-21 lg:rounded-(--radius-card)';
  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-2.5 rounded-(--radius-card) bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) p-3.5 shadow-(--shadow-card) lg:gap-3 lg:px-6 lg:py-4.5"
    >
      <h2 id={titleId} className="sr-only">
        {pl.spectatorTurn}
      </h2>
      <p className={`flex justify-between gap-2 ${spectatorLabelClass}`}>
        <span className="min-w-0 truncate">{pl.spectatorTurnDart(player.name, Math.min(darts.length + 1, DARTS_PER_TURN))}</span>
        <span className="shrink-0">{pl.spectatorTurnSum(sum)}</span>
      </p>
      <ol className="grid grid-cols-3 gap-2 lg:gap-2.5">
        {Array.from({ length: DARTS_PER_TURN }, (_, index) => {
          const dart = darts[index];
          if (dart !== undefined) {
            return (
              <li
                key={index}
                className={`${slot} bg-(--color-surface-soft) font-display text-[32px] font-extrabold shadow-(--shadow-inset-line) lg:text-[52px]`}
              >
                {fullHitLabel(dart)}
              </li>
            );
          }
          if (index === darts.length) {
            return (
              <li
                key={index}
                className={`${slot} bg-(--color-surface-softer) font-display text-[15px] font-bold text-(--color-text-muted) shadow-(--shadow-slot-active) lg:text-lg`}
              >
                {pl.spectatorDartNow}
              </li>
            );
          }
          return (
            <li key={index} className={`${slot} bg-(--color-surface-softer) shadow-(--shadow-inset-line)`}>
              <span className="sr-only">{pl.spectatorDartEmpty}</span>
            </li>
          );
        })}
      </ol>
      {remaining !== null && (
        <p className="text-sm text-(--color-text-sub) lg:text-base">
          {pl.spectatorLeftNow(remaining)}
          {route !== null && ` · ${pl.spectatorRoute(route.map(fullHitLabel).join(' · '))}`}
        </p>
      )}
    </section>
  );
}

// Duża tablica: pozostały wynik każdego gracza i legi, pod nią karta bieżącej tury rzucającego.
export function SpectatorBoard({ data }: SpectatorBoardProps) {
  const titleId = useId();
  const players = data.match.players;
  const current = throwingPlayer(data);
  return (
    <div className="flex min-w-0 flex-col gap-(--space-5)">
      <section aria-labelledby={titleId}>
        <h2 id={titleId} className="sr-only">
          {pl.spectatorBoard}
        </h2>
        <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-1 lg:gap-(--space-5)">
          {players.map((player) => (
            <PlayerCard key={player.id} data={data} player={player} throwing={player.id === current?.id} />
          ))}
        </ul>
      </section>
      {current !== null && <TurnCard data={data} player={current} />}
    </div>
  );
}
