import type { CreateMatchRequest, MatchSnapshot } from '@autoscore/schema';
import { useRef, useState } from 'react';
import { createMatch } from '../api/client';
import { formatDecimal, NO_VALUE } from '../game/format-stat';
import { durationSeconds, formatDuration, gameElapsedMs } from '../game/leg-clock';
import { HOME_HREF } from '../game/match-return';
import { targetFastest, targetHardest, targetTotalTries, type TargetGameSession } from '../game/target-game';
import type { TargetGameEndTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { LockIcon, TrophyIcon, UndoIcon, WarningIcon } from './icons';
import { Notice } from './Notice';
import { TargetGameResultsTable } from './TargetGameResultsTable';

const label = 'font-display text-(length:--text-label) font-semibold uppercase tracking-(--tracking-label) text-(--color-text-muted)';

export interface TargetGameEndViewProps {
  state: MatchSnapshot;
  session: TargetGameSession;
  texts: TargetGameEndTexts;
  rematchRequest: CreateMatchRequest | null;
  busy: boolean;
  connectionLost: boolean;
  error: string | null;
  undoLocked: boolean;
  undoCountdown: string | null;
  onUndo(): void;
  returnHref: string;
}

// Koniec gry Snajper albo Finisher i strona gry z historii. Cofnij otwiera grę z powrotem, a ekran gry wraca sam ze stanem.
export function TargetGameEndView({
  state,
  session,
  texts,
  rematchRequest,
  busy,
  connectionLost,
  error,
  undoLocked,
  undoCountdown,
  onUndo,
  returnHref,
}: TargetGameEndViewProps) {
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
          <ResultHeading state={state} session={session} texts={texts} />
          <TargetGameResultsTable state={state} session={session} texts={texts} />
        </section>
        <ResultTiles state={state} session={session} texts={texts} />
      </main>
      <ActionBar
        rematchRequest={rematchRequest}
        rematchLabel={texts.rematch}
        busy={busy}
        undoLocked={undoLocked}
        undoCountdown={undoCountdown}
        onUndo={onUndo}
        returnHref={returnHref}
      />
    </div>
  );
}

interface ResultProps {
  state: MatchSnapshot;
  session: TargetGameSession;
  texts: TargetGameEndTexts;
}

function ResultHeading({ state, session, texts }: ResultProps) {
  const first = session.ranking.filter((standing) => standing.place === 1);
  const names = first.map((standing) => state.players.find((player) => player.id === standing.playerId)?.name ?? '');
  const leader = first[0];
  const targets = session.targets.length;
  let title: string;
  if (state.players.length === 1) {
    title = texts.soloTitle(names[0] ?? '', leader?.tries ?? 0);
  } else if (first.length === 1) {
    title = pl.playerWins(names[0] ?? '');
  } else {
    title = pl.sniperTieTitle(names);
  }
  // Remisujący mają tyle samo zamkniętych celów i prób, więc wystarcza pierwszy z nich.
  let sentence: string;
  if (!leader || leader.closed < targets) {
    sentence = texts.partlyClosed(leader?.closed ?? 0, targets, leader?.tries ?? 0);
  } else if (first.length > 1) {
    sentence = texts.tie(leader.tries, targets);
  } else {
    sentence = texts.allClosed(leader.tries, targets);
  }
  return (
    <div className="flex flex-col gap-2">
      <p className={`${label} flex items-center gap-2`}>
        <TrophyIcon className="text-base text-(--color-gold)" />
        {texts.label}
      </p>
      <h1 className="font-display text-[length:clamp(2rem,5vw,3.25rem)] leading-tight font-black break-words">{title}</h1>
      <p className="font-display text-xl text-(--color-text-sub) lg:text-2xl">{sentence}</p>
    </div>
  );
}

// Własne kafelki zamiast StatTile, bo imię i cel muszą być widoczne przy każdej szerokości.
function ResultTiles({ state, session, texts }: ResultProps) {
  const fastest = targetFastest(session);
  const hardest = targetHardest(session);
  const elapsed = gameElapsedMs(state);
  const fastestName = state.players.find((player) => player.id === fastest?.playerId)?.name ?? '';
  return (
    <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-3">
      <Tile
        label={texts.fastest}
        value={fastest ? texts.fastestValue(fastestName, session.targets[fastest.targetIndex] ?? '', fastest.tries) : NO_VALUE}
      />
      <Tile
        label={texts.hardest}
        value={hardest ? texts.hardestValue(session.targets[hardest.targetIndex] ?? '', formatDecimal(hardest.average, 1)) : NO_VALUE}
      />
      <Tile
        label={texts.totalTries}
        value={String(targetTotalTries(session))}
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
  rematchRequest: CreateMatchRequest | null;
  rematchLabel: string;
  busy: boolean;
  undoLocked: boolean;
  undoCountdown: string | null;
  onUndo(): void;
  returnHref: string;
}

function ActionBar({ rematchRequest, rematchLabel, busy, undoLocked, undoCountdown, onUndo, returnHref }: ActionBarProps) {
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
          {rematchRequest && (
            <button
              type="button"
              disabled={status === 'pending'}
              onClick={() => void rematch(rematchRequest)}
              className="sc-btn sc-btn--primary h-auto min-h-[60px] w-full px-5 sm:w-auto sm:flex-1 sm:px-8 sm:whitespace-nowrap lg:flex-none"
            >
              {rematchLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
