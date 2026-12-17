import type { MatchSnapshot } from '@autoscore/schema';
import { useId } from 'react';
import {
  canMoveItem,
  currentTarget,
  targetQueue,
  targetTotals,
  type TargetGameSession,
  type TargetQueueRow,
  type TargetTotalPart,
} from '../game/target-game';
import type { TargetGameTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';
import { BustIcon, CheckIcon, ThrowingIcon } from './icons';
import { TargetGameMoveArrow } from './TargetGameMoveArrow';

const title = 'font-display text-[21px] leading-[1.1] font-extrabold';
const row = 'flex min-h-12 items-center gap-3 rounded-(--radius-card) border-(length:--border-width) px-3 py-1.5';

export interface TargetGameQueueProps {
  state: MatchSnapshot;
  session: TargetGameSession;
  texts: TargetGameTexts;
  editing: boolean;
  onMove(index: number, offset: -1 | 1): void;
  onArrowRef(playerId: string, offset: -1 | 1, node: HTMLButtonElement | null): void;
}

// Kolejka bieżącego celu: kto już zamknął albo pominął, kto rzuca i kto czeka.
// Wiersze idą w kolejności sesji, więc indeks wiersza to indeks flagi movablePlayers.
export function TargetGameQueue({ state, session, texts, editing, onMove, onArrowRef }: TargetGameQueueProps) {
  const id = useId();
  const label = currentTarget(session);
  const rows = targetQueue(state, session);
  return (
    <section aria-labelledby={id} className="sc-panel sc-panel--flat shrink-0 gap-2.5">
      <h2 id={id} className={title}>
        {texts.queueTitle(label)}
      </h2>
      <ol className="flex flex-col gap-1.5">
        {rows.map((entry, index) => {
          const player = state.players.find((candidate) => candidate.id === entry.playerId);
          const throwing = entry.status === 'throwing';
          const name = player?.name ?? '';
          const arrows = editing && session.movablePlayers[index] === true;
          return (
            <li
              key={entry.playerId}
              aria-current={throwing ? 'true' : undefined}
              className={`${row} ${throwing ? 'border-(--color-accent) bg-(--color-surface-raised)' : 'border-transparent'}`}
            >
              {player && <Avatar name={player.name} avatar={player.avatar} color={player.color} size="small" />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-display text-lg leading-tight font-bold">{player?.name}</span>
                <QueueStatus entry={entry} label={label} texts={texts} />
              </span>
              {entry.tries !== null && (
                <span className="font-display text-2xl leading-none font-extrabold tabular-nums">{entry.tries}</span>
              )}
              {arrows && (
                <span className="flex shrink-0 gap-1">
                  <TargetGameMoveArrow
                    direction="up"
                    label={pl.sniperSetupMovePlayerUp(name)}
                    disabled={!canMoveItem(session.movablePlayers, index, -1)}
                    buttonRef={(node) => onArrowRef(entry.playerId, -1, node)}
                    onClick={() => onMove(index, -1)}
                  />
                  <TargetGameMoveArrow
                    direction="down"
                    label={pl.sniperSetupMovePlayerDown(name)}
                    disabled={!canMoveItem(session.movablePlayers, index, 1)}
                    buttonRef={(node) => onArrowRef(entry.playerId, 1, node)}
                    onClick={() => onMove(index, 1)}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function QueueStatus({ entry, label, texts }: { entry: TargetQueueRow; label: string; texts: TargetGameTexts }) {
  const status = 'flex items-center gap-1.5 text-sm leading-tight';
  switch (entry.status) {
    case 'closed':
      return (
        <span className={`${status} text-(--color-text)`}>
          <CheckIcon className="text-(--color-status-ok)" />
          {texts.queueClosed(label)}
        </span>
      );
    case 'skipped':
      return (
        <span className={`${status} text-(--color-text-sub)`}>
          <BustIcon className="text-(--color-accent)" />
          {pl.sniperQueueSkipped}
        </span>
      );
    case 'throwing':
      return (
        <span className={`${status} text-(--color-text)`}>
          <ThrowingIcon className="text-(--color-accent)" />
          {entry.tries ? texts.queueThrowing(entry.tries) : pl.sniperQueueThrowing}
        </span>
      );
    case 'waiting':
      return <span className={`${status} text-(--color-text-muted)`}>{pl.sniperQueueWaiting}</span>;
  }
}

export interface TargetGameTotalsProps {
  state: MatchSnapshot;
  session: TargetGameSession;
  texts: TargetGameTexts;
}

// Rozbicie prób na cele i suma. W trakcie gry bez miejsc, bo ranking liczy serwer dopiero na końcu.
export function TargetGameTotals({ state, session, texts }: TargetGameTotalsProps) {
  const id = useId();
  const rows = targetTotals(state, session);
  return (
    <section aria-labelledby={id} className="sc-panel sc-panel--flat shrink-0 gap-2.5">
      <h2 id={id} className={title}>
        {texts.totalsTitle}
      </h2>
      <ul className="flex flex-col">
        {rows.map((entry) => {
          const player = state.players.find((candidate) => candidate.id === entry.playerId);
          return (
            <li key={entry.playerId} className="flex items-center gap-3 border-t border-(--color-border) py-2 first:border-t-0">
              {player && <Avatar name={player.name} avatar={player.avatar} color={player.color} size="small" />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-display text-lg leading-tight font-bold">{player?.name}</span>
                {entry.parts.length > 0 && (
                  <span className="text-sm leading-snug break-words text-(--color-text-sub) tabular-nums">
                    {entry.parts.map((part) => totalPart(part, texts)).join(' · ')}
                  </span>
                )}
              </span>
              <span className="font-display text-2xl leading-none font-extrabold tabular-nums">{entry.sum}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function totalPart(part: TargetTotalPart, texts: TargetGameTexts): string {
  const label = texts.totalLabel(part.label);
  if (part.inProgress) {
    return `${label} ${part.tries}…`;
  }
  return part.closed ? `${label} ${part.tries}` : `${label} ✗ ${part.tries}`;
}
