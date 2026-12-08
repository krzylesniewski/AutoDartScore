import type { PublicMatchPlayer, SpectatorLeg } from '@autoscore/schema';
import { useId } from 'react';
import { fullHitLabel } from '../game/hit-label';
import { legCheckoutDart, spectatorRounds, type OpenTurn, type SpectatorCell } from '../game/spectator-rounds';
import { pl } from '../i18n/pl';
import { spectatorLabelClass } from './SpectatorBits';
import { BustIcon, TrophyIcon } from './icons';

export interface SpectatorLegSwitchProps {
  legs: readonly SpectatorLeg[];
  players: readonly PublicMatchPlayer[];
  selected: number; // legIndex
  live: boolean; // ostatni leg jeszcze trwa
  onSelect(legIndex: number): void;
}

// Przełącznik legów jak segmentowany przełącznik Sceny: wybrany leg na kremie.
export function SpectatorLegSwitch({ legs, players, selected, live, onSelect }: SpectatorLegSwitchProps) {
  const names = new Map(players.map((player) => [player.id, player.name]));
  const last = legs.at(-1);
  return (
    <div
      role="group"
      aria-label={pl.spectatorLegTabs}
      className="flex gap-1.5 rounded-[14px] bg-(--color-surface-softer) p-1 shadow-(--shadow-inset-line)"
    >
      {legs.map((leg) => {
        const isSelected = leg.legIndex === selected;
        const checkout = legCheckoutDart(leg);
        const label =
          leg.winnerId === null
            ? leg === last && live
              ? pl.spectatorLegNow(leg.legIndex + 1)
              : pl.spectatorLegLabel(leg.legIndex + 1)
            : pl.spectatorLegWon(leg.legIndex + 1, names.get(leg.winnerId) ?? '', checkout === null ? null : fullHitLabel(checkout));
        return (
          <button
            key={leg.legIndex}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onSelect(leg.legIndex)}
            className={`min-h-11 min-w-0 flex-1 truncate rounded-(--radius-button) px-2 font-display text-[17px] lg:text-[19px] ${isSelected ? 'bg-(--color-text) font-extrabold text-(--color-text-inverse) shadow-(--shadow-selected)' : 'font-bold text-(--color-text-sub)'}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

const cellBox = 'flex min-h-16 rounded-(--radius-button) px-2.5 py-2 lg:rounded-[14px]';
// Dwóch graczy: od lg jeden wiersz w komórce. Zabawa 3-4 graczy: zawsze rzutki nad wynikiem, bo kolumny są węższe.
const wideRow = 'lg:flex-row lg:items-center lg:gap-2.5 lg:px-3.5 lg:py-0';

function Darts({ cell, compact }: { cell: SpectatorCell; compact: boolean }) {
  const labels = cell.darts.map(fullHitLabel);
  const text = cell.open && cell.darts.length < 3 ? [...labels, '…'] : labels;
  const size = compact ? 'text-[13px] lg:text-base' : 'text-[15px] lg:order-1 lg:min-w-0 lg:flex-1 lg:text-lg';
  return (
    <span
      className={`font-display font-semibold tracking-[0.03em] ${size} ${cell.open ? 'text-(--color-text)' : 'text-(--color-text-sub)'}`}
    >
      {text.join(compact ? ' ' : ' · ')}
    </span>
  );
}

function Left({ value, compact }: { value: number; compact: boolean }) {
  return (
    <span
      className={`font-display font-semibold text-(--color-text-muted) tabular-nums ${compact ? 'text-[15px] lg:text-lg' : 'text-[17px] lg:w-11 lg:text-right lg:text-xl'}`}
    >
      <span aria-hidden="true" className={compact ? '' : 'lg:hidden'}>
        →{' '}
      </span>
      <span className="sr-only">{pl.spectatorLeftSr} </span>
      {value}
    </span>
  );
}

function TurnCell({ cell, waiting, compact }: { cell: SpectatorCell | null; waiting: boolean; compact: boolean }) {
  if (cell === null) {
    return (
      <td className="p-0 align-top">
        {waiting && (
          <div
            className={`${cellBox} items-center justify-center border border-dashed border-(--color-border) text-[13px] text-(--color-text-muted) lg:text-[15px]`}
          >
            {pl.spectatorWaiting}
          </div>
        )}
      </td>
    );
  }
  const tone = cell.open
    ? 'bg-(--color-surface-soft) ring-1 ring-(--color-accent) ring-inset'
    : cell.checkout
      ? 'bg-(--color-surface-soft) ring-1 ring-(--color-gold) ring-inset'
      : 'bg-(--color-surface-softer) shadow-(--shadow-inset-line)';
  const big = compact ? 'text-xl lg:text-2xl' : 'text-2xl lg:text-[28px]';
  const points = <span className={`font-display leading-tight font-extrabold tabular-nums ${big}`}>{cell.points}</span>;
  let result;
  if (cell.bust) {
    result = (
      <span className="inline-flex items-center gap-1 font-display text-lg font-extrabold tracking-[0.08em] uppercase lg:text-xl">
        <BustIcon className="text-[0.9em] text-(--color-text)" />
        {pl.bust}
      </span>
    );
  } else if (cell.checkout) {
    result = (
      <span className={`inline-flex items-center gap-1.5 font-display font-extrabold text-(--color-gold) ${big}`}>
        <TrophyIcon className="text-[0.7em]" />
        {cell.points}
      </span>
    );
  } else {
    result = points;
  }
  // Na telefonie rzutki nad wynikiem, od lg w jednym wierszu: rzutki, (w trakcie), suma, zostaje.
  return (
    <td className="p-0 align-top">
      <div className={`${cellBox} flex-col justify-center gap-0.5 ${compact ? '' : wideRow} ${tone}`}>
        <Darts cell={cell} compact={compact} />
        <span className={`flex flex-wrap items-baseline justify-between gap-x-2 ${compact ? '' : 'lg:contents'}`}>
          <span className="lg:order-3">{result}</span>
          {cell.open ? (
            <span className="text-[13px] text-(--color-text-sub) lg:order-2 lg:text-[15px]">{pl.spectatorOpenTurn}</span>
          ) : cell.checkout ? (
            <span className={`font-display text-[15px] font-bold text-(--color-gold) lg:order-4 ${compact ? 'sr-only' : ''}`}>
              {pl.checkoutSr}
            </span>
          ) : (
            cell.remainingAfter !== null && (
              <span className="lg:order-4">
                <Left value={cell.remainingAfter} compact={compact} />
              </span>
            )
          )}
        </span>
      </div>
    </td>
  );
}

export interface SpectatorRoundsTableProps {
  leg: SpectatorLeg | null;
  players: readonly PublicMatchPlayer[];
  open: OpenTurn | null; // otwarta tura, tylko w bieżącym legu
  finished: ReadonlySet<string>; // gracze zabawy, którzy już zamknęli leg i nie rzucają
}

// Przebieg lega jak na kredowej tablicy: kolejka 1 na górze, otwarta tura na dole z obwódką akcentu.
export function SpectatorRoundsTable({ leg, players, open, finished }: SpectatorRoundsTableProps) {
  const titleId = useId();
  const playerIds = players.map((player) => player.id);
  const rounds = leg === null ? [] : spectatorRounds(leg.turns, playerIds, open);
  const compact = players.length > 2;
  const openRound = open === null ? null : rounds.findLast((round) => round.cells.some((cell) => cell?.open === true));

  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-1.5 lg:gap-2">
      <h2 id={titleId} className="sr-only">
        {pl.spectatorRounds}
      </h2>
      {rounds.length === 0 ? (
        <p className="text-(--color-text-muted)">{pl.spectatorNoTurns}</p>
      ) : (
        <div role="region" aria-labelledby={titleId} tabIndex={0} className="-mx-1 max-w-none overflow-x-auto px-1">
          <table
            aria-labelledby={titleId}
            className="w-full table-fixed border-separate border-spacing-x-2 border-spacing-y-1.5 lg:border-spacing-x-2.5"
          >
            <thead>
              <tr className={spectatorLabelClass}>
                <th scope="col" className="w-6.5 pb-0.5 text-left font-bold lg:w-8">
                  <abbr title={pl.spectatorRound} className="no-underline">
                    #
                  </abbr>
                </th>
                {players.map((player) => (
                  <th key={player.id} scope="col" className="truncate pb-0.5 text-left font-bold">
                    {player.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rounds.map((round) => (
                <tr key={round.round}>
                  <th scope="row" className="text-left font-display text-base font-bold text-(--color-text-muted) tabular-nums lg:text-xl">
                    <span className="sr-only">{pl.spectatorRoundSr(round.round)}</span>
                    <span aria-hidden="true">{round.round}</span>
                  </th>
                  {round.cells.map((cell, index) => {
                    const playerId = playerIds[index] ?? '';
                    return (
                      <TurnCell
                        key={playerId}
                        cell={cell}
                        compact={compact}
                        waiting={round === openRound && cell === null && !finished.has(playerId)}
                      />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hidden text-sm text-(--color-text-muted) lg:block">{pl.spectatorRoundsHint}</p>
    </section>
  );
}
