import type { PublicMatchPlayer, SpectatorLeg } from '@autoscore/schema';
import { useId, useState } from 'react';
import { hitLabel } from '../game/hit-label';
import { spectatorRounds, type OpenTurn, type SpectatorCell } from '../game/spectator-rounds';
import { pl } from '../i18n/pl';
import { BustIcon, ThrowingIcon, TrophyIcon } from './icons';

export interface SpectatorRoundsTableProps {
  legs: readonly SpectatorLeg[];
  players: readonly PublicMatchPlayer[];
  open: OpenTurn | null; // otwarta tura bieżącego lega
}

const headClass = 'px-2 pb-2 text-left font-display text-[15px] font-bold tracking-[0.1em] text-(--color-text-muted) uppercase';

function TurnCell({ cell }: { cell: SpectatorCell | null }) {
  if (cell === null) {
    return <td className="px-2 py-2" />;
  }
  const tone = cell.checkout
    ? 'bg-(--color-surface-active) ring-1 ring-(--color-gold)'
    : cell.open
      ? 'bg-(--color-surface-soft) ring-1 ring-(--color-accent)'
      : '';
  return (
    <td className="px-1 py-1.5 align-top sm:px-2">
      <div className={`flex flex-col gap-1 rounded-(--radius-card) px-2 py-1.5 ${tone}`}>
        <span className="flex flex-wrap gap-x-2 font-display text-lg font-semibold text-(--color-text-sub) tabular-nums">
          {cell.darts.map((dart, index) => (
            <span key={index}>{hitLabel(dart)}</span>
          ))}
        </span>
        <span className="flex flex-wrap items-baseline gap-x-2">
          {cell.bust ? (
            <span className="inline-flex items-center gap-1 font-display text-xl font-bold text-(--color-text-muted)">
              <BustIcon className="size-4 text-(--color-accent)" />
              {pl.bust}
            </span>
          ) : (
            <span className={`font-display text-2xl tabular-nums ${cell.points >= 100 ? 'font-black' : 'font-bold'}`}>{cell.points}</span>
          )}
          {cell.remainingAfter !== null && !cell.checkout && (
            <span className="text-[15px] text-(--color-text-muted) tabular-nums">{pl.spectatorLeft(cell.remainingAfter)}</span>
          )}
        </span>
        {cell.checkout && (
          <span className="inline-flex items-center gap-1 font-display text-base font-bold text-(--color-gold)">
            <TrophyIcon className="size-4" />
            {pl.checkoutSr}
          </span>
        )}
        {cell.open && (
          <span className="inline-flex items-center gap-1 text-sm text-(--color-text-sub)">
            <ThrowingIcon className="size-3.5 text-(--color-accent)" />
            {pl.spectatorOpenTurn}
          </span>
        )}
      </div>
    </td>
  );
}

// Bez wyboru zaznaczony jest ostatni leg, więc widok idzie za nowym legiem na żywo. Wybrany leg zostaje po odświeżeniu.
export function SpectatorRoundsTable({ legs, players, open }: SpectatorRoundsTableProps) {
  const titleId = useId();
  const [picked, setPicked] = useState<number | null>(null);
  const current = legs.at(-1);
  const selected = legs.find((leg) => leg.legIndex === picked) ?? current;
  const names = new Map(players.map((player) => [player.id, player.name]));
  const playerIds = players.map((player) => player.id);
  const rounds = selected ? spectatorRounds(selected.turns, playerIds, selected === current ? open : null) : [];

  return (
    <section aria-labelledby={titleId} className="sc-panel min-w-0 gap-3 px-2 py-4 sm:px-5.5">
      <h2 id={titleId} className="px-2 font-display text-[26px] leading-tight font-extrabold sm:px-0">
        {pl.spectatorRounds}
      </h2>
      {legs.length > 1 && (
        <div role="group" aria-label={pl.spectatorLegTabs} className="flex flex-wrap gap-2 px-2 sm:px-0">
          {legs.map((leg) => {
            const isSelected = leg === selected;
            const winner = leg.winnerId === null ? pl.spectatorLegLive : pl.spectatorLegWonBy(names.get(leg.winnerId) ?? '');
            return (
              <button
                key={leg.legIndex}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setPicked(leg.legIndex)}
                className={`flex min-h-11 flex-col items-start rounded-(--radius-card) px-3 py-1.5 text-left ${isSelected ? 'bg-(--color-surface-active) text-(--color-text) shadow-(--shadow-inset-line)' : 'bg-(--color-surface-soft) text-(--color-text-sub)'}`}
              >
                <span className="font-display text-lg font-bold">{pl.spectatorLegTab(leg.legIndex + 1)}</span>
                <span className="text-sm">{winner}</span>
              </button>
            );
          })}
        </div>
      )}
      {rounds.length === 0 ? (
        <p className="px-2 text-(--color-text-muted) sm:px-0">{pl.spectatorNoTurns}</p>
      ) : (
        <div role="region" aria-labelledby={titleId} tabIndex={0} className="max-w-full overflow-x-auto">
          <table aria-labelledby={titleId} className="w-full table-fixed border-collapse">
            <thead>
              <tr>
                <th scope="col" className={`${headClass} w-12 sm:w-16`}>
                  <abbr title={pl.spectatorRound} className="no-underline">
                    #
                  </abbr>
                </th>
                {players.map((player) => (
                  <th
                    key={player.id}
                    scope="col"
                    className={`${headClass} truncate normal-case tracking-normal text-lg text-(--color-text)`}
                  >
                    {player.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rounds.map((round) => (
                <tr key={round.round} className="border-t border-(--color-border-subtle)">
                  <th
                    scope="row"
                    className="px-2 py-2 text-left align-top font-display text-xl font-bold text-(--color-text-muted) tabular-nums"
                  >
                    <span className="sr-only">{pl.spectatorRoundSr(round.round)}</span>
                    <span aria-hidden="true">{round.round}</span>
                  </th>
                  {round.cells.map((cell, index) => (
                    <TurnCell key={playerIds[index]} cell={cell} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
