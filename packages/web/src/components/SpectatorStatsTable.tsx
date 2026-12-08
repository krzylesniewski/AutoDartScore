import type { LegTurn, MatchSummary, MatchSummaryPlayer, PublicMatchPlayer, SpectatorLeg } from '@autoscore/schema';
import { useId } from 'react';
import { NO_VALUE, formatAverage, formatNumber } from '../game/format-stat';
import { highestTurn } from '../game/spectator-rounds';
import { pl } from '../i18n/pl';
import { spectatorLabelClass } from './SpectatorBits';

export interface SpectatorStatsTableProps {
  players: readonly PublicMatchPlayer[];
  summary: MatchSummary;
  legs: readonly SpectatorLeg[];
}

interface StatRow {
  readonly label: string;
  text(line: MatchSummaryPlayer, turns: readonly LegTurn[]): string;
}

// Skuteczność na double z liczbą trafień, np. „1/4 · 25%”.
export function doublesText(line: Pick<MatchSummaryPlayer, 'doublesHit' | 'doubleAttempts' | 'doublesPercent'>): string {
  if (line.doublesPercent === null) {
    return NO_VALUE;
  }
  return `${line.doublesHit}/${line.doubleAttempts} · ${Math.round(line.doublesPercent)}%`;
}

const ROWS: readonly StatRow[] = [
  { label: pl.spectatorAverage, text: (line) => formatAverage(line.average) },
  { label: pl.statFirst9, text: (line) => formatAverage(line.first9Average) },
  { label: pl.spectatorDarts, text: (line) => String(line.dartsThrown) },
  { label: pl.spectatorHighestTurn, text: (line, turns) => formatNumber(highestTurn(turns, line.playerId)) },
  { label: pl.spectatorBigScores, text: (line) => `${line.scores180} · ${line.scores140} · ${line.scores100}` },
  { label: pl.spectatorDoubles, text: (line) => doublesText(line) },
  { label: pl.statHighestCheckout, text: (line) => formatNumber(line.highestCheckout) },
];

// Statystyki z rozegranych rzutek meczu. Najwyższa tura z zamkniętych tur wszystkich legów.
export function SpectatorStatsTable({ players, summary, legs }: SpectatorStatsTableProps) {
  const titleId = useId();
  const turns = legs.flatMap((leg) => leg.turns);
  const lines = players.map((player) => summary.players.find((line) => line.playerId === player.id));
  return (
    <section aria-labelledby={titleId} className="sc-panel min-w-0 gap-2 p-4 lg:px-4.5">
      <h2 id={titleId} className="font-display text-2xl leading-tight font-extrabold">
        {pl.spectatorStats}
      </h2>
      <div role="region" aria-labelledby={titleId} tabIndex={0} className="max-w-full overflow-x-auto">
        <table aria-labelledby={titleId} className="w-full border-collapse tabular-nums">
          <thead>
            <tr className={spectatorLabelClass}>
              <th scope="col" className="py-1.5 text-left font-bold">
                <span className="sr-only">{pl.spectatorStat}</span>
              </th>
              {players.map((player) => (
                <th key={player.id} scope="col" className="max-w-0 truncate py-1.5 pl-2 text-right font-bold">
                  {player.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label} className="border-t border-(--color-border)">
                <th scope="row" className="py-2 pr-2 text-left text-sm font-medium text-(--color-text-sub) lg:py-1.5">
                  {row.label}
                </th>
                {lines.map((line, index) => (
                  <td
                    key={players[index]?.id ?? index}
                    className={`py-2 pl-2 text-right font-display font-extrabold whitespace-nowrap lg:py-1.5 ${players.length > 2 ? 'text-lg' : 'text-xl'}`}
                  >
                    {line === undefined ? NO_VALUE : row.text(line, turns)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[13px] text-(--color-text-muted)">{pl.spectatorStatsHint}</p>
    </section>
  );
}
