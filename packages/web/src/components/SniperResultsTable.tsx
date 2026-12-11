import { sniperTargetLabel, type MatchSnapshot, type SniperFieldResult, type SniperSession } from '@autoscore/schema';
import { NO_VALUE } from '../game/format-stat';
import { sniperBestDarts } from '../game/sniper-view';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';

const head =
  'px-2 pb-2 text-left font-display text-(length:--text-label) font-semibold uppercase tracking-(--tracking-label) text-(--color-text-muted) lg:px-3';
const cell = 'px-2 py-2.5 font-display text-[21px] whitespace-nowrap tabular-nums lg:px-3';

export interface SniperResultsTableProps {
  state: MatchSnapshot;
  session: SniperSession;
}

// Wiersze w kolejności rankingu. Sześć pól i czterech graczy jest szersze niż telefon, więc przewija się tylko tabela.
export function SniperResultsTable({ state, session }: SniperResultsTableProps) {
  const best = sniperBestDarts(session);
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full">
          <caption className="sr-only">{pl.sniperResults}</caption>
          <thead>
            <tr>
              <th scope="col" className={head}>
                {pl.sniperPlace}
              </th>
              <th scope="col" className={head}>
                {pl.sniperPlayer}
              </th>
              {session.targets.map((target, index) => (
                <th key={index} scope="col" className={`${head} text-right`}>
                  {sniperTargetLabel(target)}
                </th>
              ))}
              <th scope="col" className={`${head} text-right`}>
                {pl.sniperSum}
              </th>
            </tr>
          </thead>
          <tbody>
            {session.ranking.map((standing) => {
              const index = state.players.findIndex((player) => player.id === standing.playerId);
              const player = state.players[index];
              const results = session.players[index]?.results ?? [];
              const skipped = results.some((result) => !result.hit);
              return (
                <tr key={standing.playerId} className="border-t border-(--color-border)">
                  <td className={`${cell} font-black ${standing.place === 1 ? 'text-(--color-gold)' : 'text-(--color-text-muted)'}`}>
                    {pl.placeNumber(standing.place)}
                  </td>
                  <th scope="row" className={`${cell} text-left font-bold`}>
                    <span className="flex items-center gap-2.5">
                      {player && <Avatar name={player.name} avatar={player.avatar} color={player.color} size="small" />}
                      <span className="max-w-40 truncate">{player?.name}</span>
                    </span>
                  </th>
                  {session.targets.map((_, field) => (
                    <td key={field} className={`${cell} text-right`}>
                      <FieldResult result={results[field]} best={best[field] ?? null} />
                    </td>
                  ))}
                  <td className={`${cell} text-right font-extrabold`}>{skipped ? pl.sniperSkippedSum(standing.darts) : standing.darts}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm leading-snug text-(--color-text-muted)">{pl.sniperLegend}</p>
    </div>
  );
}

function FieldResult({ result, best }: { result: SniperFieldResult | undefined; best: number | null }) {
  if (!result) {
    return <span className="text-(--color-text-muted)">{NO_VALUE}</span>;
  }
  if (!result.hit) {
    return <span className="text-(--color-text-sub)">{pl.sniperSkippedCell(result.darts)}</span>;
  }
  if (result.darts === best) {
    return (
      <span className="inline-flex min-w-10 justify-end rounded-(--radius-chip) px-2 font-extrabold text-(--color-text) outline-(length:--border-width) outline-(--color-accent) outline-solid">
        {result.darts}
        <span className="sr-only"> ({pl.sniperBestInField})</span>
      </span>
    );
  }
  return <span className="px-2 font-semibold text-(--color-text-sub)">{result.darts}</span>;
}
