import { sniperTargetLabel, type MatchSnapshot, type SniperSession } from '@autoscore/schema';
import { useEffect, useId, useRef, useState } from 'react';
import type { Connection, SniperOrder } from '../api/use-match';
import { moveItem } from '../game/move-item';
import { sniperCanMove, sniperControls, sniperReorderAvailable } from '../game/sniper-view';
import { pl } from '../i18n/pl';
import { LockIcon, WarningIcon } from './icons';
import { Notice } from './Notice';
import { SniperActions } from './SniperActions';
import { SniperDartRow } from './SniperDartRow';
import { SniperFieldBar } from './SniperFieldBar';
import { SniperFieldCard } from './SniperFieldCard';
import { SniperQueue, SniperTotals } from './SniperQueue';
import { SniperSkipDialog } from './SniperSkipDialog';

const HOME_HREF = '#/';
const noticeLink = 'ml-auto inline-flex min-h-11 items-center underline text-(--color-text)';

export interface SniperGameViewProps {
  state: MatchSnapshot;
  busy: boolean;
  connection: Connection;
  error: string | null;
  undoLocked: boolean;
  onDart(hit: boolean, tripleMiss?: boolean): void;
  onSkip(): void;
  onUndo(): void;
  onReorder(order: SniperOrder): void;
}

interface SkipTarget {
  readonly playerId: string;
  readonly targetIndex: number;
}

type MoveKind = 'player' | 'field';

interface PendingFocus {
  readonly arrow: string; // rodzaj i klucz elementu, bez kierunku
  readonly offset: -1 | 1;
  readonly order: string;
}

function orderKey(session: SniperSession | null): string {
  if (!session) {
    return '';
  }
  return [...session.players.map((progress) => progress.playerId), ...session.targets.map(sniperTargetLabel)].join('|');
}

// Widok trwającej gry. Stan liczy serwer, a ekran tylko go pokazuje i wysyła rzutki, pominięcia, Cofnij i zmiany kolejności.
export function SniperGameView({ state, busy, connection, error, undoLocked, onDart, onSkip, onUndo, onReorder }: SniperGameViewProps) {
  const [skipping, setSkipping] = useState<SkipTarget | null>(null);
  const [editing, setEditing] = useState(false);
  const reorderHintId = useId();
  const arrows = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<PendingFocus | null>(null);
  const session = state.sniper;
  const order = orderKey(session);
  const controls = sniperControls(state, connection === 'open');

  // Po zmianie kolejności React przenosi element w DOM i fokus by się zgubił, więc wraca jawnie na strzałkę przesuniętego elementu.
  // Oczekiwanie kończy pierwszy nowy stan, żeby późniejsza zmiana z innego urządzenia nie zabrała fokusu.
  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) {
      return;
    }
    pendingFocus.current = null;
    if (pending.order === order) {
      return;
    }
    const same = arrows.current.get(`${pending.arrow}:${pending.offset}`);
    const other = arrows.current.get(`${pending.arrow}:${-pending.offset}`);
    (same && !same.disabled ? same : other)?.focus();
  }, [state, order]);

  useEffect(() => {
    if (error !== null) {
      pendingFocus.current = null;
    }
  }, [error]);

  // Koniec komendy kończy oczekiwanie także wtedy, gdy błąd ma ten sam tekst co poprzedni albo serwer odpowiedział stale_state.
  useEffect(() => {
    if (!busy) {
      pendingFocus.current = null;
    }
  }, [busy]);

  // Inne urządzenie mogło zmienić rzucającego albo pole, więc okno pytałoby o coś, czego już nie ma.
  if (
    skipping !== null &&
    (!controls.skip || skipping.playerId !== state.currentPlayerId || skipping.targetIndex !== session?.targetIndex)
  ) {
    setSkipping(null);
  }
  if (!session) {
    return null;
  }
  const target = session.targets[session.targetIndex];
  const targetLabel = target ? sniperTargetLabel(target) : '';
  const thrower = state.players.find((player) => player.id === state.currentPlayerId);
  const reorderAvailable = sniperReorderAvailable(session);
  const nothingToMove = !editing && controls.results && !reorderAvailable;

  function registerArrow(kind: MoveKind, key: string, offset: -1 | 1, node: HTMLButtonElement | null): void {
    const id = `${kind}:${key}:${offset}`;
    if (node) {
      arrows.current.set(id, node);
    } else {
      arrows.current.delete(id);
    }
  }

  function recordDart(hit: boolean, tripleMiss = false): void {
    if (busy || !controls.results || editing) {
      return;
    }
    onDart(hit, tripleMiss);
  }

  // Strzałki nie dostają disabled na czas komendy, bo zgubiłyby fokus, więc kliknięcia w tym czasie przepadają tutaj.
  function movePlayer(index: number, offset: -1 | 1): void {
    if (busy || !controls.results || !session || !sniperCanMove(session.movablePlayers, index, offset)) {
      return;
    }
    const playerIds = session.players.map((progress) => progress.playerId);
    const playerId = playerIds[index];
    if (playerId === undefined) {
      return;
    }
    pendingFocus.current = { arrow: `player:${playerId}`, offset, order };
    onReorder({ playerIds: moveItem(playerIds, index, offset) });
  }

  function moveField(index: number, offset: -1 | 1): void {
    if (busy || !controls.results || !session || !sniperCanMove(session.movableTargets, index, offset)) {
      return;
    }
    const targets = session.targets.map(({ segment, multiplier }) => ({ segment, multiplier }));
    const moved = targets[index];
    if (moved === undefined) {
      return;
    }
    pendingFocus.current = { arrow: `field:${sniperTargetLabel(moved)}`, offset, order };
    onReorder({ targets: moveItem(targets, index, offset) });
  }

  function askSkip(): void {
    if (busy || !controls.skip || state.currentPlayerId === null || !session) {
      return;
    }
    setSkipping({ playerId: state.currentPlayerId, targetIndex: session.targetIndex });
  }

  function confirmSkip(): void {
    if (busy) {
      return;
    }
    setSkipping(null);
    if (controls.skip) {
      onSkip();
    }
  }

  function undoStep(): void {
    if (busy || !controls.undo) {
      return;
    }
    onUndo();
  }

  const abandoned = state.status === 'abandoned';
  // Od lg lewa kolumna przewija się sama, a prawa dzieli wysokość okna, więc ani dokument, ani main się nie przewijają.
  // Poniżej lg jedna kolumna: najpierw karta pola, rzutki i przyciski, potem kolejka i suma rzutek.
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 py-3 sm:gap-(--space-page) sm:p-(--space-page) lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-(--space-page) xl:grid-cols-[var(--scoreboard-width)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4 max-lg:order-2 lg:-mx-(--space-page) lg:-mt-1 lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:px-(--space-page) lg:pt-1 lg:pb-1">
          <h1 className="font-display text-[26px] leading-tight font-extrabold lg:text-[32px]">{pl.sniper}</h1>
          {/* Podpis zmienia się na „Gotowe” zamiast aria-pressed, bo przycisk kończy tryb, a nie przełącza stan. */}
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              disabled={!editing && (!controls.results || !reorderAvailable)}
              aria-describedby={editing || nothingToMove ? reorderHintId : undefined}
              onClick={() => setEditing(!editing)}
              className="sc-btn sc-btn--outline min-h-11"
            >
              {editing ? pl.sniperReorderDone : pl.sniperReorder}
            </button>
            {(editing || nothingToMove) && (
              <p id={reorderHintId} className="text-sm leading-snug text-(--color-text-muted)">
                {editing ? pl.sniperReorderHint : pl.sniperReorderUnavailable}
              </p>
            )}
          </div>
          <SniperFieldBar
            session={session}
            editing={editing}
            onMove={moveField}
            onArrowRef={(key, offset, node) => registerArrow('field', key, offset, node)}
          />
          <SniperQueue
            state={state}
            session={session}
            editing={editing}
            onMove={movePlayer}
            onArrowRef={(key, offset, node) => registerArrow('player', key, offset, node)}
          />
          <SniperTotals state={state} />
        </div>
        <div className="flex flex-col gap-3 max-lg:order-1 sm:gap-(--space-6) lg:min-h-0">
          <SniperFieldCard state={state} session={session} />
          <SniperDartRow label={targetLabel} misses={session.currentDarts} />
          <div className="flex flex-col gap-3 empty:hidden">
            {connection === 'closed' && <Notice text={pl.connectionLost} appearance="raised" />}
            {error && <Notice text={error} appearance="raised" />}
            {state.awaitingReview && (
              <Notice
                text={pl.sniperCameraPending}
                tone="status"
                appearance="raised"
                icon={<WarningIcon className="text-(--color-accent)" />}
              />
            )}
            {undoLocked && (
              <Notice text={pl.matchLocked} tone="status" appearance="raised" icon={<LockIcon className="text-(--color-accent)" />} />
            )}
            {abandoned && (
              <Notice text={pl.abandonedReadOnly} tone="status" appearance="raised">
                <a href={HOME_HREF} className={noticeLink}>
                  {pl.home}
                </a>
              </Notice>
            )}
          </div>
          <SniperActions
            targetLabel={targetLabel}
            resultsDisabled={!controls.results || editing}
            skipDisabled={!controls.skip}
            undoDisabled={!controls.undo || undoLocked}
            busy={busy}
            onResult={recordDart}
            onTripleMiss={() => recordDart(false, true)}
            onSkip={askSkip}
            onUndo={undoStep}
          />
        </div>
      </main>
      {skipping !== null && thrower && (
        <SniperSkipDialog
          targetLabel={targetLabel}
          playerName={thrower.name}
          misses={session.currentDarts}
          onConfirm={confirmSkip}
          onCancel={() => setSkipping(null)}
        />
      )}
    </div>
  );
}
