import { sniperTargetLabel, type MatchSnapshot, type SniperSession } from '@autoscore/schema';
import { useId } from 'react';
import { sniperCanMove, sniperQueue, sniperTotals, type SniperQueueRow, type SniperTotalPart } from '../game/sniper-view';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';
import { BustIcon, CheckIcon, ThrowingIcon } from './icons';
import { SniperMoveArrow } from './SniperMoveArrow';

const title = 'font-display text-[21px] leading-[1.1] font-extrabold';
const row = 'flex min-h-12 items-center gap-3 rounded-(--radius-card) border-(length:--border-width) px-3 py-1.5';

export interface SniperPanelProps {
  state: MatchSnapshot;
  session: SniperSession;
  editing?: boolean;
  onMove?(index: number, offset: -1 | 1): void;
  onArrowRef?(playerId: string, offset: -1 | 1, node: HTMLButtonElement | null): void;
}

// Kolejka bieżącego pola: kto już trafił albo pominął, kto rzuca i kto czeka.
// Wiersze idą w kolejności sesji, więc indeks wiersza to indeks flagi movablePlayers.
export function SniperQueue({ state, session, editing = false, onMove, onArrowRef }: SniperPanelProps) {
  const id = useId();
  const target = session.targets[session.targetIndex];
  const label = target ? sniperTargetLabel(target) : '';
  const rows = sniperQueue(state);
  return (
    <section aria-labelledby={id} className="sc-panel sc-panel--flat shrink-0 gap-2.5">
      <h2 id={id} className={title}>
        {pl.sniperQueueTitle(label)}
      </h2>
      <ol className="flex flex-col gap-1.5">
        {rows.map((entry, index) => {
          const player = state.players.find((candidate) => candidate.id === entry.playerId);
          const throwing = entry.status === 'throwing';
          const name = player?.name ?? '';
          const arrows = editing && onMove !== undefined && session.movablePlayers[index] === true;
          return (
            <li
              key={entry.playerId}
              aria-current={throwing ? 'true' : undefined}
              className={`${row} ${throwing ? 'border-(--color-accent) bg-(--color-surface-raised)' : 'border-transparent'}`}
            >
              {player && <Avatar name={player.name} avatar={player.avatar} color={player.color} size="small" />}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-display text-lg leading-tight font-bold">{player?.name}</span>
                <QueueStatus entry={entry} label={label} />
              </span>
              {entry.darts !== null && (
                <span className="font-display text-2xl leading-none font-extrabold tabular-nums">{entry.darts}</span>
              )}
              {arrows && (
                <span className="flex shrink-0 gap-1">
                  <SniperMoveArrow
                    direction="up"
                    label={pl.sniperSetupMovePlayerUp(name)}
                    disabled={!sniperCanMove(session.movablePlayers, index, -1)}
                    buttonRef={(node) => onArrowRef?.(entry.playerId, -1, node)}
                    onClick={() => onMove?.(index, -1)}
                  />
                  <SniperMoveArrow
                    direction="down"
                    label={pl.sniperSetupMovePlayerDown(name)}
                    disabled={!sniperCanMove(session.movablePlayers, index, 1)}
                    buttonRef={(node) => onArrowRef?.(entry.playerId, 1, node)}
                    onClick={() => onMove?.(index, 1)}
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

function QueueStatus({ entry, label }: { entry: SniperQueueRow; label: string }) {
  const status = 'flex items-center gap-1.5 text-sm leading-tight';
  switch (entry.status) {
    case 'hit':
      return (
        <span className={`${status} text-(--color-text)`}>
          <CheckIcon className="text-(--color-status-ok)" />
          {pl.sniperQueueHit(label)}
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
          {entry.darts ? pl.sniperQueueThrowingMisses(entry.darts) : pl.sniperQueueThrowing}
        </span>
      );
    case 'waiting':
      return <span className={`${status} text-(--color-text-muted)`}>{pl.sniperQueueWaiting}</span>;
  }
}

// Rozbicie rzutek na pola i suma. W trakcie gry bez miejsc, bo ranking liczy serwer dopiero na końcu.
export function SniperTotals({ state }: { state: MatchSnapshot }) {
  const id = useId();
  const rows = sniperTotals(state);
  return (
    <section aria-labelledby={id} className="sc-panel sc-panel--flat shrink-0 gap-2.5">
      <h2 id={id} className={title}>
        {pl.sniperTotalsTitle}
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
                    {entry.parts.map(totalPart).join(' · ')}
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

function totalPart(part: SniperTotalPart): string {
  if (part.inProgress) {
    return `${part.label} ${part.darts}…`;
  }
  return part.hit ? `${part.label} ${part.darts}` : `${part.label} ✗ ${part.darts}`;
}
