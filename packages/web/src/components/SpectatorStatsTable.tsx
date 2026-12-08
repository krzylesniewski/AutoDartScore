import type { LegTurn, MatchSummaryPlayer, PublicMatchPlayer, SpectatorLeg, MatchSummary } from '@autoscore/schema';
import { useId } from 'react';
import { formatAverage, formatDoubles, formatNumber } from '../game/format-stat';
import { highestTurn } from '../game/spectator-rounds';
import { pl } from '../i18n/pl';

export interface SpectatorStatsTableProps {
  players: readonly PublicMatchPlayer[];
  summary: MatchSummary;
  legs: readonly SpectatorLeg[];
}

interface StatRow {
  readonly label: string;
  text(line: MatchSummaryPlayer, turns: readonly LegTurn[]): string;
}

const ROWS: readonly StatRow[] = [
  { label: pl.statAverage, text: (line) => formatAverage(line.average) },
  { label: pl.statFirst9, text: (line) => formatAverage(line.first9Average) },
  { label: pl.spectatorDarts, text: (line) => String(line.dartsThrown) },
  { label: pl.spectatorHighestTurn, text: (line, turns) => formatNumber(highestTurn(turns, line.playerId)) },
  { label: pl.stat180, text: (line) => String(line.scores180) },
  { label: pl.stat140, text: (line) => String(line.scores140) },
  { label: pl.stat100, text: (line) => String(line.scores100) },
  { label: pl.statDoubles, text: (line) => formatDoubles(line) },
  { label: pl.statHighestCheckout, text: (line) => formatNumber(line.highestCheckout) },
];

// Statystyki z rozegranych rzutek meczu. Najwyższa tura z zamkniętych tur wszystkich legów.
export function SpectatorStatsTable({ players, summary, legs }: SpectatorStatsTableProps) {
  const titleId = useId();
  const turns = legs.flatMap((leg) => leg.turns);
  const lines = players.map((player) => summary.players.find((line) => line.playerId === player.id));
  return (
    <section aria-labelledby={titleId} className="sc-panel min-w-0 gap-3 px-3 py-4 sm:px-5.5">
      <h2 id={titleId} className="font-display text-[26px] leading-tight font-extrabold">
        {pl.spectatorStats}
      </h2>
      <div role="region" aria-labelledby={titleId} tabIndex={0} className="max-w-full overflow-x-auto">
        <table aria-labelledby={titleId} className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className="sr-only">
                {pl.spectatorStat}
              </th>
              {players.map((player) => (
                <th key={player.id} scope="col" className="max-w-0 truncate px-2 pb-2 text-right font-display text-lg font-bold">
                  {player.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label} className="border-t border-(--color-border-subtle)">
                <th scope="row" className="py-2 pr-2 text-left text-[15px] font-normal text-(--color-text-sub)">
                  {row.label}
                </th>
                {lines.map((line, index) => (
                  <td key={players[index]?.id ?? index} className="px-2 py-2 text-right font-display text-xl font-bold tabular-nums">
                    {line === undefined ? '—' : row.text(line, turns)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
