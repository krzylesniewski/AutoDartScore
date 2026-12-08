import { DARTS_PER_TURN, type Hit, type PublicMatchPlayer, type SpectatorMatch } from '@autoscore/schema';
import { hitPoints } from '@autoscore/engine';
import { useId } from 'react';
import { hitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';
import { PlaceIcon, ThrowingIcon } from './icons';

export interface SpectatorBoardProps {
  data: SpectatorMatch;
}

// Rzucone rzutki otwartej tury i puste sloty do trzech, np. „T20 · T20 · —”.
function DartSlots({ darts }: { darts: readonly Hit[] }) {
  const slots = Array.from({ length: DARTS_PER_TURN }, (_, index) => darts[index] ?? null);
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {slots.map((dart, index) => (
        <span
          key={index}
          className={`inline-flex min-w-12 items-center justify-center rounded-(--radius-pill) px-2.5 py-1 font-display text-xl font-bold tabular-nums ${dart === null ? 'bg-(--color-surface-softer) text-(--color-text-muted)' : 'bg-(--color-surface-active) text-(--color-text)'}`}
        >
          {dart === null ? pl.spectatorEmptyDart : hitLabel(dart)}
        </span>
      ))}
    </span>
  );
}

function PlayerCard({ data, player }: { data: SpectatorMatch; player: PublicMatchPlayer }) {
  const { match } = data;
  const throwing = match.status === 'in_progress' && match.currentPlayerId === player.id;
  const place = data.placements.find((entry) => entry.playerId === player.id)?.place ?? null;
  const darts = throwing ? data.currentDarts : [];
  const sum = darts.reduce((total, dart) => total + hitPoints(dart), 0);
  return (
    <li
      className={`flex min-w-0 flex-col gap-2 rounded-(--radius-card) px-4 py-3 ${throwing ? 'bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) shadow-(--shadow-card) ring-2 ring-(--color-accent)' : 'bg-(--color-surface-soft)'}`}
    >
      <span className="flex min-w-0 items-center gap-3">
        <Avatar name={player.name} avatar={player.avatar} color={player.color} size="medium" current={throwing} />
        <span className="min-w-0 flex-1 truncate font-display text-2xl font-bold">{player.name}</span>
        {match.legsToWin !== null && player.legsWon !== null && (
          <span className="shrink-0 text-[15px] text-(--color-text-sub)">{pl.spectatorLegsOf(player.legsWon, match.legsToWin)}</span>
        )}
      </span>
      <span className="flex items-end justify-between gap-3">
        <span className="flex flex-col">
          <span className="sr-only">{pl.spectatorRemaining}</span>
          <span className="font-display text-[clamp(56px,9vw,96px)] leading-none font-black tabular-nums">{player.remaining ?? ''}</span>
        </span>
        {throwing && (
          <span className="inline-flex items-center gap-1.5 font-display text-lg font-bold text-(--color-text)">
            <ThrowingIcon className="size-5 text-(--color-accent)" />
            {pl.spectatorThrowing}
          </span>
        )}
        {place !== null && (
          <span className="inline-flex items-center gap-1.5 font-display text-lg font-bold text-(--color-gold)">
            <PlaceIcon className="size-5" />
            {pl.spectatorPlace(place)}
          </span>
        )}
      </span>
      {throwing && (
        <span className="flex flex-wrap items-center justify-between gap-2">
          <DartSlots darts={darts} />
          <span className="font-display text-xl font-bold tabular-nums text-(--color-text-sub)">{pl.spectatorTurnSum(sum)}</span>
        </span>
      )}
    </li>
  );
}

// Duża tablica: pozostały wynik każdego gracza, legi i otwarta tura rzucającego.
export function SpectatorBoard({ data }: SpectatorBoardProps) {
  const titleId = useId();
  const players = data.match.players;
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-3">
      <h2 id={titleId} className="sr-only">
        {pl.spectatorBoard}
      </h2>
      <ul className={`grid gap-3 ${players.length > 2 ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
        {players.map((player) => (
          <PlayerCard key={player.id} data={data} player={player} />
        ))}
      </ul>
    </section>
  );
}
