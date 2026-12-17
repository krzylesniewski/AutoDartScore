import type { MatchSnapshot } from '@autoscore/schema';
import { NO_VALUE } from '../game/format-stat';
import { targetBestTries, type TargetGameResult, type TargetGameSession } from '../game/target-game';
import type { TargetGameEndTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';

const head =
  'px-2 pb-2 text-left font-display text-(length:--text-label) font-semibold uppercase tracking-(--tracking-label) text-(--color-text-muted) lg:px-3';
const cell = 'px-2 py-2.5 font-display text-[21px] whitespace-nowrap tabular-nums lg:px-3';

export interface TargetGameResultsTableProps {
  state: MatchSnapshot;
  session: TargetGameSession;
  texts: TargetGameEndTexts;
}

// Wiersze w kolejności rankingu. Sześć celów jest szersze niż telefon, więc przewija się tylko tabela.
export function TargetGameResultsTable({ state, session, texts }: TargetGameResultsTableProps) {
  const best = targetBestTries(session);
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
              {session.targets.map((label) => (
                <th key={label} scope="col" className={`${head} text-right`}>
                  {label}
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
              const skipped = results.some((result) => !result.closed);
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
                  {session.targets.map((label, target) => (
                    <td key={label} className={`${cell} text-right`}>
                      <TargetResult result={results[target]} best={best[target] ?? null} bestText={texts.best} />
                    </td>
                  ))}
                  <td className={`${cell} text-right font-extrabold`}>{skipped ? pl.sniperSkippedSum(standing.tries) : standing.tries}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm leading-snug text-(--color-text-muted)">{texts.legend}</p>
    </div>
  );
}

interface TargetResultProps {
  result: TargetGameResult | undefined;
  best: number | null;
  bestText: string;
}

function TargetResult({ result, best, bestText }: TargetResultProps) {
  if (!result) {
    return <span className="text-(--color-text-muted)">{NO_VALUE}</span>;
  }
  if (!result.closed) {
    return <span className="text-(--color-text-sub)">{pl.sniperSkippedCell(result.tries)}</span>;
  }
  if (result.tries === best) {
    return (
      <span className="inline-flex min-w-10 justify-end rounded-(--radius-chip) px-2 font-extrabold text-(--color-text) outline-(length:--border-width) outline-(--color-accent) outline-solid">
        {result.tries}
        <span className="sr-only"> ({bestText})</span>
      </span>
    );
  }
  return <span className="px-2 font-semibold text-(--color-text-sub)">{result.tries}</span>;
}
