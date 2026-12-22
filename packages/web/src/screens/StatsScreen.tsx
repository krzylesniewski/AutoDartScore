import type {
  MatchListItem,
  Player,
  PlayerDailyStats,
  PlayerForm,
  PlayerStats,
  StatsFilter,
  StatsOverall,
  StatsPeriod,
  StatsRankings,
} from '@autoscore/schema';
import { Fragment, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import {
  ApiRequestError,
  getOverall,
  getPlayerDaily,
  getPlayerForm,
  getPlayerStats,
  getRankings,
  listMatches,
  listPlayers,
} from '../api/client';
import { requestKey } from '../api/request-key';
import { AppNav } from '../components/AppNav';
import { Avatar } from '../components/Avatar';
import { DailyAverageChart } from '../components/DailyAverageChart';
import { DailyDoublesChart } from '../components/DailyDoublesChart';
import { DailyTriplesChart } from '../components/DailyTriplesChart';
import { FinishingDoublesPanel } from '../components/FinishingDoublesPanel';
import { FormChart } from '../components/FormChart';
import { HeadToHeadPanel } from '../components/HeadToHeadPanel';
import { MatchHistoryList } from '../components/MatchHistoryList';
import { OverallBoard } from '../components/OverallBoard';
import { PlayerProfile } from '../components/PlayerProfile';
import { RankingBoard } from '../components/RankingBoard';
import { WarningIcon } from '../components/icons';
import { formatAverage, formatBestLeg, formatDoublesParts, formatNumber, formatPercent } from '../game/format-stat';
import { readStatsPeriod, writeStatsPeriod } from '../game/stats-period';
import { pl } from '../i18n/pl';

const RANKING_HREF = '#/stats';

interface FilterOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

const FILTERS: readonly FilterOption<StatsFilter>[] = [
  { value: 'all', label: pl.filterAll },
  { value: 'match', label: pl.filterMatch },
  { value: 'tournament', label: pl.typeTournament },
  { value: 'casual', label: pl.typeCasual },
  { value: 'practice', label: pl.typePractice },
];

// Overall to widok ekranu rankingu, a nie filtr statystyk, więc karta gracza go nie ma.
type RankingView = StatsFilter | 'overall';

const RANKING_VIEWS: readonly FilterOption<RankingView>[] = [...FILTERS, { value: 'overall', label: pl.filterOverall }];

const PERIODS: readonly FilterOption<StatsPeriod>[] = [
  { value: 'today', label: pl.periodToday },
  { value: '7d', label: pl.period7d },
  { value: '30d', label: pl.period30d },
  { value: 'all', label: pl.periodAll },
];

// Poniżej sm filtry stoją jeden pod drugim na całą szerokość, od sm obok siebie.
const filterRow = 'flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:gap-x-8';
const label = 'font-display text-[15px] font-bold tracking-[0.18em] text-(--color-text-muted) uppercase';
const title = 'font-display text-[length:clamp(2.5rem,10vw,4rem)] leading-[0.9] font-black tracking-[0.01em]';
const panelHeading = 'font-display text-[26px] leading-tight font-extrabold';
// Poniżej sm przyciski filtra dzielą szerokość paska. Bez min-w-0 przycisk nie jest węższy od etykiety,
// a przyciski przewijają się w pasku zamiast przycinać.
const segment = 'min-h-12 whitespace-nowrap rounded-(--radius-button) px-5 font-display text-xl max-sm:flex-1 max-sm:px-3 max-sm:text-lg';
const selectedStyle = 'bg-(--color-text) font-extrabold text-(--color-text-inverse) shadow-(--shadow-selected)';

function segmentStyle(selected: boolean): string {
  return `${segment} ${selected ? selectedStyle : 'bg-transparent font-bold text-(--color-text)'}`;
}

function chipStyle(selected: boolean): string {
  return `flex min-h-11 max-w-full items-center gap-2 rounded-(--radius-button) pr-4 pl-2 font-display text-[19px] ${selected ? selectedStyle : 'bg-(--color-surface-soft) font-bold text-(--color-text) shadow-(--shadow-inset-line)'}`;
}

function statsHref(playerId: string): string {
  return `#/stats/${encodeURIComponent(playerId)}`;
}

function statItems(stats: PlayerStats): { term: string; value: string; detail?: string }[] {
  const doubles = formatDoublesParts(stats);
  return [
    { term: pl.dartsThrown, value: String(stats.dartsThrown) },
    { term: pl.statAverage, value: formatAverage(stats.average) },
    { term: pl.statFirst9, value: formatAverage(stats.first9Average) },
    { term: pl.stat180, value: String(stats.scores180) },
    { term: pl.stat140, value: String(stats.scores140) },
    { term: pl.stat100, value: String(stats.scores100) },
    { term: pl.stat60, value: String(stats.scores60) },
    { term: pl.statT20Hits, value: String(stats.t20Hits) },
    { term: pl.statHighestCheckout, value: formatNumber(stats.highestCheckout) },
    { term: pl.statDoubles, value: doubles.value, ...(doubles.detail === null ? {} : { detail: doubles.detail }) },
    { term: pl.statBestLeg, value: formatBestLeg(stats.bestLegDarts) },
    { term: pl.statLegsWon, value: String(stats.legsWon) },
    { term: pl.statMatchesWon, value: `${stats.matchesWon}/${stats.matchesPlayed}` },
    { term: pl.statWinRate, value: formatPercent(stats.winRate) },
  ];
}

type Settled<T> = { status: 'ready'; value: T } | { status: 'error'; message: string };
type Loaded<T> = { status: 'loading' } | Settled<T>;

// Pobiera od nowa przy zmianie key, a nie load, bo load to nowa funkcja przy każdym renderze.
// Odpowiedź starego zapytania jest pomijana. keepPrevious zostawia poprzednią wartość do czasu nowej odpowiedzi.
function useLoaded<T>(key: string, load: () => Promise<T>, errorMessage: string, keepPrevious = false): Loaded<T> {
  const [settled, setSettled] = useState<{ key: string; result: Settled<T> } | null>(null);
  const start = useEffectEvent(load);
  const failure = useEffectEvent(() => errorMessage);

  useEffect(() => {
    let cancelled = false;
    const message = failure();
    start().then(
      (value) => {
        if (!cancelled) {
          setSettled({ key, result: { status: 'ready', value } });
        }
      },
      () => {
        if (!cancelled) {
          setSettled({ key, result: { status: 'error', message } });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (settled === null) {
    return { status: 'loading' };
  }
  if (settled.key === key || (keepPrevious && settled.result.status === 'ready')) {
    return settled.result;
  }
  return { status: 'loading' };
}

// Okres jest tu, a nie w widokach, bo App renderuje ten ekran w tym samym miejscu drzewa dla rankingu i karty gracza.
// Dzięki temu wybór przechodzi między nimi bez ponownego czytania localStorage.
export function StatsScreen({ playerId }: { playerId: string | null }) {
  const [period, setPeriod] = useState<StatsPeriod>(readStatsPeriod);

  function changePeriod(next: StatsPeriod): void {
    setPeriod(next);
    writeStatsPeriod(next);
  }

  return (
    <div className="flex h-full flex-col">
      <AppNav current="stats" />
      {playerId === null ? (
        <Ranking period={period} onPeriodChange={changePeriod} />
      ) : (
        <PlayerCard playerId={playerId} period={period} onPeriodChange={changePeriod} />
      )}
    </div>
  );
}

interface PeriodProps {
  period: StatsPeriod;
  onPeriodChange(period: StatsPeriod): void;
}

interface FilterButtonsProps<T extends string> {
  options: readonly FilterOption<T>[];
  filter: T;
  onChange(filter: NoInfer<T>): void;
  labelledBy: string;
  // Opcja, przed którą stoi kreska oddzielająca, np. Overall jako widok, a nie filtr.
  dividerBefore?: NoInfer<T>;
}

function FilterButtons<T extends string>({ options, filter, onChange, labelledBy, dividerBefore }: FilterButtonsProps<T>) {
  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className="sc-seg w-fit flex-wrap max-sm:w-full max-sm:flex-nowrap max-sm:overflow-x-auto"
    >
      {options.map((option) => (
        <Fragment key={option.value}>
          {option.value === dividerBefore && (
            <span aria-hidden="true" className="mx-1 my-2 w-px shrink-0 self-stretch bg-(--color-border)" />
          )}
          <button
            type="button"
            aria-pressed={filter === option.value}
            onClick={() => onChange(option.value)}
            className={segmentStyle(filter === option.value)}
          >
            {option.label}
          </button>
        </Fragment>
      ))}
    </div>
  );
}

type RankingData = { view: 'overall'; overall: StatsOverall } | { view: 'ranking'; rankings: StatsRankings };

function loadView(view: RankingView, period: StatsPeriod): Promise<RankingData> {
  if (view === 'overall') {
    return getOverall(period).then((overall) => ({ view: 'overall', overall }));
  }
  return getRankings(view, period).then((rankings) => ({ view: 'ranking', rankings }));
}

// Okres z odpowiedzi, a nie z przycisku, więc tekst zawsze pasuje do liczb na ekranie.
function rankingSubtitle(data: RankingData): string {
  return data.view === 'overall'
    ? pl.overallSubtitle(data.overall.period)
    : pl.rankingSubtitle(data.rankings.games, data.rankings.legs, data.rankings.period);
}

function Ranking({ period, onPeriodChange }: PeriodProps) {
  const [view, setView] = useState<RankingView>('all');
  const data = useLoaded<RankingData>(requestKey(view, period), () => loadView(view, period), pl.statsFailed);

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-(--space-6) overflow-auto px-4 pt-4 pb-6 sm:px-8 lg:px-(--space-page) lg:pt-6 xl:overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-4 sm:gap-8">
        <div className="flex flex-col gap-2">
          <h1 className={title}>{pl.stats}</h1>
          {data.status === 'ready' && <p className="text-[17px] text-(--color-text-sub)">{rankingSubtitle(data.value)}</p>}
        </div>
        <div className={`${filterRow} max-sm:w-full`}>
          <section aria-labelledby="ranking-filter" className="flex flex-col gap-2 max-sm:w-full sm:items-end">
            <h2 id="ranking-filter" className={`${label} sm:mr-1.5`}>
              {pl.gameType}
            </h2>
            <FilterButtons options={RANKING_VIEWS} filter={view} onChange={setView} labelledBy="ranking-filter" dividerBefore="overall" />
          </section>
          <section aria-labelledby="ranking-period" className="flex flex-col gap-2 max-sm:w-full sm:items-end">
            <h2 id="ranking-period" className={`${label} sm:mr-1.5`}>
              {pl.statsPeriod}
            </h2>
            <FilterButtons options={PERIODS} filter={period} onChange={onPeriodChange} labelledBy="ranking-period" />
          </section>
        </div>
      </div>
      {data.status === 'loading' && <p className="text-(--color-text-muted)">{pl.loading}</p>}
      {data.status === 'error' && <ErrorText text={data.message} />}
      {data.status === 'ready' && <RankingContent data={data.value} />}
    </main>
  );
}

function RankingContent({ data }: { data: RankingData }) {
  const empty = data.view === 'overall' ? data.overall.darts === 0 : data.rankings.games === 0;
  if (empty) {
    return <p className="font-display text-2xl text-(--color-text-muted)">{pl.noGamesInFilter}</p>;
  }
  return data.view === 'overall' ? <OverallBoard overall={data.overall} /> : <RankingBoard rankings={data.rankings} />;
}

// Okres zawęża kartę statystyk, zamknięcia na double i bilans 1v1. Cztery wykresy mają własne okno 7 dni, a historia gier zostaje pełna.
function PlayerCard({ playerId, period, onPeriodChange }: { playerId: string } & PeriodProps) {
  // Zmiana profilu zwiększa version, co odświeża chipy graczy, profil i historię z nowym imieniem.
  // Lista graczy zostaje na ekranie w trakcie odświeżania, więc profil i wybrany rywal nie znikają.
  const [version, setVersion] = useState(0);
  const players = useLoaded<Player[]>(requestKey(version), () => listPlayers({ archived: 'include' }), pl.loadPlayersFailed, true);
  const [filter, setFilter] = useState<StatsFilter>('all');
  const statsKey = requestKey(playerId, filter, period);
  const [settledStats, setSettledStats] = useState<{ key: string; result: Settled<PlayerStats> } | null>(null);
  const stats: Loaded<PlayerStats> = settledStats?.key === statsKey ? settledStats.result : { status: 'loading' };
  const form = useLoaded<PlayerForm>(requestKey(playerId, filter), () => getPlayerForm(playerId, filter), pl.formFailed);
  const daily = useLoaded<PlayerDailyStats>(requestKey(playerId, filter), () => getPlayerDaily(playerId, filter), pl.dailyFailed);
  const history = useLoaded<MatchListItem[]>(requestKey(playerId, version), () => listMatches({ playerId }), pl.loadMatchesFailed);
  const known = players.status === 'ready' ? players.value : [];
  const current = known.find((player) => player.id === playerId);

  useEffect(() => {
    let cancelled = false;
    const key = requestKey(playerId, filter, period);
    getPlayerStats(playerId, filter, period).then(
      (value) => {
        if (!cancelled) {
          setSettledStats({ key, result: { status: 'ready', value } });
        }
      },
      (caught: unknown) => {
        if (!cancelled) {
          const missing = caught instanceof ApiRequestError && caught.status === 404;
          setSettledStats({ key, result: { status: 'error', message: missing ? pl.playerNotFound : pl.statsFailed } });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [playerId, filter, period]);

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-4 sm:gap-6 sm:p-6 xl:max-w-none xl:px-(--space-page)">
        <div className="flex flex-wrap items-baseline justify-between gap-4 max-sm:flex-col max-sm:items-start max-sm:gap-2">
          <a
            href={RANKING_HREF}
            className="inline-flex min-h-11 items-center gap-1 font-display text-xl font-bold text-(--color-text-sub) underline underline-offset-4 sm:order-last"
          >
            <span aria-hidden="true" className="sm:hidden">
              ←
            </span>
            {pl.ranking}
          </a>
          <h1 className={title}>{pl.stats}</h1>
        </div>

        {current && <PlayerProfile player={current} onChanged={() => setVersion((value) => value + 1)} />}

        <section className="flex flex-col gap-2">
          <h2 className={label}>{pl.players}</h2>
          {players.status === 'loading' && <p className="text-(--color-text-muted)">{pl.loading}</p>}
          {players.status === 'error' && <ErrorText text={players.message} />}
          {players.status === 'ready' && players.value.length === 0 && <p className="text-(--color-text-muted)">{pl.noPlayers}</p>}
          {players.status === 'ready' && (
            <div className="flex flex-wrap gap-2 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:p-1">
              {players.value.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  aria-pressed={player.id === playerId}
                  onClick={() => {
                    window.location.hash = statsHref(player.id);
                  }}
                  className={`${chipStyle(player.id === playerId)} max-sm:shrink-0`}
                >
                  <Avatar name={player.name} avatar={player.avatar} color={player.color} />
                  <span className="min-w-0 truncate">{player.name}</span>
                  {player.archivedAt !== null && <span className="text-base font-semibold opacity-75">{pl.archived}</span>}
                </button>
              ))}
            </div>
          )}
        </section>

        <div className={filterRow}>
          <section aria-labelledby="stats-filter" className="flex flex-col gap-2 max-sm:w-full">
            <h2 id="stats-filter" className={label}>
              {pl.statsFilter}
            </h2>
            <FilterButtons options={FILTERS} filter={filter} onChange={setFilter} labelledBy="stats-filter" />
          </section>
          <section aria-labelledby="stats-period" className="flex flex-col gap-2 max-sm:w-full">
            <h2 id="stats-period" className={label}>
              {pl.statsPeriod}
            </h2>
            <FilterButtons options={PERIODS} filter={period} onChange={onPeriodChange} labelledBy="stats-period" />
          </section>
        </div>

        {/* Na monitorze dwie kolumny jak w makiecie, niżej jedna w tej samej kolejności. */}
        <div className="flex flex-col gap-5 sm:gap-6 xl:grid xl:grid-cols-[minmax(0,9fr)_minmax(0,7fr)] xl:items-start">
          <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
            <StatsCard stats={stats} />

            {/* 704 px to dwa panele po 340 px i odstęp 24 px. */}
            <div className="@container">
              <div className="grid grid-cols-1 gap-5 sm:gap-6 @min-[704px]:grid-cols-2">
                <TrendPanel id="player-form" title={pl.form} subtitle={pl.formSubtitle} data={form}>
                  {(value) => <FormChart points={value.points} />}
                </TrendPanel>
                <TrendPanel id="player-daily-average" title={pl.dailyAverage} subtitle={pl.dailyAverageSubtitle} data={daily}>
                  {(value) => <DailyAverageChart days={value.days} />}
                </TrendPanel>
                <TrendPanel id="player-daily-triples" title={pl.dailyTriples} subtitle={pl.dailyTriplesSubtitle} data={daily}>
                  {(value) => <DailyTriplesChart days={value.days} />}
                </TrendPanel>
                <TrendPanel id="player-daily-doubles" title={pl.statDoubles} subtitle={pl.dailyDoublesSubtitle} data={daily}>
                  {(value) => <DailyDoublesChart days={value.days} />}
                </TrendPanel>
              </div>
            </div>

            <FinishingDoublesPanel
              filter={filter}
              period={period}
              playerId={playerId}
              headingId="player-finishing-doubles"
              className="sc-panel sc-panel--flat"
            />
          </div>

          <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
            {current && (
              <HeadToHeadPanel
                key={playerId}
                player={current}
                period={period}
                opponents={known.filter((player) => player.id !== playerId)}
              />
            )}

            <section aria-labelledby="player-history" className="sc-panel sc-panel--flat gap-2.5">
              <h2 id="player-history" className={panelHeading}>
                {pl.playerHistory}
              </h2>
              {history.status === 'loading' && <p className="text-(--color-text-muted)">{pl.loading}</p>}
              {history.status === 'error' && <ErrorText text={history.message} />}
              {history.status === 'ready' && <MatchHistoryList games={history.value} now={new Date()} />}
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}

interface TrendPanelProps<T> {
  id: string;
  title: string;
  subtitle: string;
  data: Loaded<T>;
  children(value: T): ReactNode;
}

function TrendPanel<T>({ id, title: heading, subtitle, data, children }: TrendPanelProps<T>) {
  return (
    <section aria-labelledby={id} className="sc-panel min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className={panelHeading}>
          {heading}
        </h2>
        <span className="text-sm text-(--color-text-muted)">{subtitle}</span>
      </div>
      {data.status === 'loading' && <p className="text-(--color-text-muted)">{pl.loading}</p>}
      {data.status === 'error' && <ErrorText text={data.message} />}
      {data.status === 'ready' && children(data.value)}
    </section>
  );
}

function StatsCard({ stats }: { stats: Loaded<PlayerStats> }) {
  if (stats.status === 'loading') {
    return <p className="text-(--color-text-muted)">{pl.loading}</p>;
  }
  if (stats.status === 'error') {
    return <ErrorText text={stats.message} />;
  }
  if (stats.value.dartsThrown === 0) {
    return <p className="font-display text-2xl text-(--color-text-muted)">{pl.noThrows}</p>;
  }
  // Na telefonie jedna lista w płaskim panelu, od sm osobne kafelki.
  return (
    <dl className="grid grid-cols-1 max-sm:rounded-(--radius-card) max-sm:bg-(--color-surface-softer) max-sm:px-5 max-sm:py-1 max-sm:shadow-(--shadow-inset-line) sm:grid-cols-3 sm:gap-2.5 xl:grid-cols-4">
      {statItems(stats.value).map(({ term, value, detail }) => (
        <div
          key={term}
          className="flex flex-col gap-1 max-sm:flex-row max-sm:items-baseline max-sm:justify-between max-sm:gap-4 max-sm:border-b max-sm:border-(--color-border) max-sm:py-2.5 max-sm:last:border-b-0 sm:min-h-20 sm:justify-between sm:rounded-(--radius-card) sm:bg-(--color-surface-softer) sm:px-4.5 sm:py-3 sm:shadow-(--shadow-inset-line)"
        >
          <dt className="min-w-0 font-display text-sm font-bold tracking-(--tracking-label) text-(--color-text-muted) uppercase">{term}</dt>
          <dd className="font-display text-[32px] leading-none font-extrabold whitespace-nowrap tabular-nums max-sm:shrink-0 max-sm:text-right max-sm:text-2xl">
            {value}
            {detail && (
              <span className="text-lg font-semibold text-(--color-text-muted) max-sm:block max-sm:text-base max-sm:font-normal">
                {' '}
                {detail}
              </span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ErrorText({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 font-display text-xl text-(--color-text)">
      <WarningIcon className="text-(--color-accent)" />
      {text}
    </p>
  );
}
