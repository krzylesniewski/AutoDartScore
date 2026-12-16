import { sniperTargetLabel, type CreateMatchRequest, type MatchSnapshot, type SniperSession } from '@autoscore/schema';
import { useRef, useState } from 'react';
import { createMatch } from '../api/client';
import { formatDecimal, NO_VALUE } from '../game/format-stat';
import { durationSeconds, formatDuration, gameElapsedMs } from '../game/leg-clock';
import { HOME_HREF } from '../game/match-return';
import { sniperRematchRequest } from '../game/sniper-rematch';
import { sniperFastest, sniperHardest, sniperTotalDarts } from '../game/sniper-view';
import { pl } from '../i18n/pl';
import { LockIcon, TrophyIcon, UndoIcon, WarningIcon } from './icons';
import { Notice } from './Notice';
import { SniperResultsTable } from './SniperResultsTable';

const label = 'font-display text-(length:--text-label) font-semibold uppercase tracking-(--tracking-label) text-(--color-text-muted)';

export interface SniperEndViewProps {
  state: MatchSnapshot;
  busy: boolean;
  connectionLost: boolean;
  error: string | null;
  undoLocked: boolean;
  undoCountdown: string | null; // pozostały czas na cofnięcie, np. 4:12
  onUndo(): void;
  returnHref: string; // ekran, z którego otwarto grę
}

// Koniec gry Snajper i strona gry z historii. Cofnij otwiera grę z powrotem, a ekran gry wraca sam ze stanem.
export function SniperEndView({ state, busy, connectionLost, error, undoLocked, undoCountdown, onUndo, returnHref }: SniperEndViewProps) {
  const session = state.sniper;
  if (!session) {
    return null;
  }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <main className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4 sm:gap-(--space-page) sm:p-(--space-page) lg:gap-6">
        {(connectionLost || error || undoLocked) && (
          <div className="flex shrink-0 flex-col gap-3">
            {connectionLost && <Notice text={pl.connectionLost} appearance="soft" />}
            {error && <Notice text={error} appearance="soft" />}
            {undoLocked && (
              <Notice text={pl.matchLocked} tone="status" appearance="soft" icon={<LockIcon className="text-(--color-accent)" />} />
            )}
          </div>
        )}
        <section className="sc-panel shrink-0 gap-4 px-4 py-5 lg:px-8 lg:py-7">
          <ResultHeading state={state} session={session} />
          <SniperResultsTable state={state} session={session} />
        </section>
        <SniperTiles state={state} session={session} />
      </main>
      <ActionBar state={state} busy={busy} undoLocked={undoLocked} undoCountdown={undoCountdown} onUndo={onUndo} returnHref={returnHref} />
    </div>
  );
}

function ResultHeading({ state, session }: { state: MatchSnapshot; session: SniperSession }) {
  const first = session.ranking.filter((standing) => standing.place === 1);
  const names = first.map((standing) => state.players.find((player) => player.id === standing.playerId)?.name ?? '');
  const leader = first[0];
  const fields = session.targets.length;
  let title: string;
  if (state.players.length === 1) {
    title = pl.sniperSoloTitle(names[0] ?? '', leader?.darts ?? 0);
  } else if (first.length === 1) {
    title = pl.playerWins(names[0] ?? '');
  } else {
    title = pl.sniperTieTitle(names);
  }
  // Remisujący mają tyle samo trafionych pól i rzutek, więc wystarcza pierwszy z nich.
  let sentence: string;
  if (!leader || leader.targetsHit < fields) {
    sentence = pl.sniperPartlyHitSentence(leader?.targetsHit ?? 0, fields, leader?.darts ?? 0);
  } else if (first.length > 1) {
    sentence = pl.sniperTieSentence(leader.darts, fields);
  } else {
    sentence = pl.sniperAllHitSentence(leader.darts, fields);
  }
  return (
    <div className="flex flex-col gap-2">
      <p className={`${label} flex items-center gap-2`}>
        <TrophyIcon className="text-base text-(--color-gold)" />
        {pl.sniperEndLabel}
      </p>
      <h1 className="font-display text-[length:clamp(2rem,5vw,3.25rem)] leading-tight font-black break-words">{title}</h1>
      <p className="font-display text-xl text-(--color-text-sub) lg:text-2xl">{sentence}</p>
    </div>
  );
}

// Własne kafelki zamiast StatTile, bo imię i pole muszą być widoczne przy każdej szerokości.
function SniperTiles({ state, session }: { state: MatchSnapshot; session: SniperSession }) {
  const fastest = sniperFastest(session);
  const hardest = sniperHardest(session);
  const elapsed = gameElapsedMs(state);
  const fastestTarget = fastest ? session.targets[fastest.targetIndex] : undefined;
  const hardestTarget = hardest ? session.targets[hardest.targetIndex] : undefined;
  const fastestName = state.players.find((player) => player.id === fastest?.playerId)?.name ?? '';
  return (
    <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-3">
      <Tile
        label={pl.sniperFastest}
        value={fastest && fastestTarget ? pl.sniperFastestValue(fastestName, sniperTargetLabel(fastestTarget), fastest.darts) : NO_VALUE}
      />
      <Tile
        label={pl.sniperHardest}
        value={
          hardest && hardestTarget ? pl.sniperHardestValue(sniperTargetLabel(hardestTarget), formatDecimal(hardest.average, 1)) : NO_VALUE
        }
      />
      <Tile
        label={pl.sniperTotalDarts}
        value={String(sniperTotalDarts(session))}
        detail={elapsed === null ? null : pl.sniperGameTime(formatDuration(durationSeconds(elapsed)))}
      />
    </div>
  );
}

function Tile({ label: term, value, detail = null }: { label: string; value: string; detail?: string | null }) {
  return (
    <dl className="sc-tile gap-1.5 px-4 py-3">
      <dt className="text-sm leading-tight font-medium text-(--color-text-muted)">{term}</dt>
      <dd className="font-display text-[22px] leading-tight font-extrabold break-words text-(--color-text) tabular-nums">{value}</dd>
      {detail && <dd className="text-sm leading-tight text-(--color-text-sub) tabular-nums">{detail}</dd>}
    </dl>
  );
}

interface ActionBarProps {
  state: MatchSnapshot;
  busy: boolean;
  undoLocked: boolean;
  undoCountdown: string | null;
  onUndo(): void;
  returnHref: string;
}

function ActionBar({ state, busy, undoLocked, undoCountdown, onUndo, returnHref }: ActionBarProps) {
  const request = sniperRematchRequest(state);
  // Ref blokuje drugie kliknięcie w tym samym takcie, zanim stan zdąży wyłączyć przycisk.
  const pending = useRef(false);
  const [status, setStatus] = useState<'idle' | 'pending' | 'failed'>('idle');

  async function rematch(body: CreateMatchRequest): Promise<void> {
    if (pending.current) {
      return;
    }
    pending.current = true;
    setStatus('pending');
    try {
      const match = await createMatch(body);
      // Przycisk zostaje wyłączony, bo zmiana adresu odmontowuje ten widok.
      window.location.hash = `#/matches/${encodeURIComponent(match.id)}`;
    } catch {
      pending.current = false;
      setStatus('failed');
    }
  }

  return (
    <div className="flex flex-col gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-(--space-page) lg:min-h-23 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap gap-3">
        {!undoLocked && (
          <button type="button" onClick={onUndo} disabled={busy} className="sc-btn sc-btn--outline flex-1 tabular-nums lg:flex-none">
            <UndoIcon />
            {undoCountdown === null ? pl.undo : pl.undoWithTime(undoCountdown)}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-2 lg:items-end">
        {status === 'failed' && (
          <p role="alert" className="flex items-center gap-2 font-display text-xl text-(--color-text)">
            <WarningIcon className="text-(--color-accent)" />
            {pl.sniperRematchFailed}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <a href={returnHref} className="sc-btn h-[60px] flex-1 text-[22px] font-bold shadow-(--shadow-key) lg:flex-none">
            {returnHref === HOME_HREF ? pl.sniperHome : pl.close}
          </a>
          {request && (
            <button
              type="button"
              disabled={status === 'pending'}
              onClick={() => void rematch(request)}
              className="sc-btn sc-btn--primary h-[60px] w-full px-5 sm:w-auto sm:flex-1 sm:px-8 lg:flex-none"
            >
              {pl.sniperRematch}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
