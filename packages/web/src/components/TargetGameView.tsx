import type { Hit, MatchSnapshot } from '@autoscore/schema';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Connection } from '../api/use-match';
import { moveItem } from '../game/move-item';
import { canMoveItem, currentTarget, reorderAvailable, targetGameControls, type TargetGameSession } from '../game/target-game';
import type { TryGroupSize } from '../game/target-game-row';
import type { TargetGameTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { LockIcon } from './icons';
import { Notice } from './Notice';
import { TargetGameActions } from './TargetGameActions';
import { TargetGameBar } from './TargetGameBar';
import { TargetGameCard } from './TargetGameCard';
import { TargetGameQueue, TargetGameTotals } from './TargetGameQueue';
import { TargetGameSkipDialog } from './TargetGameSkipDialog';
import { TargetGameTryRow } from './TargetGameTryRow';

const HOME_HREF = '#/';
const noticeLink = 'ml-auto inline-flex min-h-11 items-center underline text-(--color-text)';

export interface TargetGameViewProps {
  state: MatchSnapshot;
  session: TargetGameSession;
  texts: TargetGameTexts;
  groupSize: TryGroupSize;
  route?: readonly Hit[] | null;
  notice?: ReactNode; // komunikat tylko jednej z gier, między błędem a blokadą
  busy: boolean;
  connection: Connection;
  error: string | null;
  undoLocked: boolean;
  onResult(success: boolean): void;
  onTripleMiss?: () => void; // bez tego propsa nie ma przycisku ani skrótu T
  onSkip(): void;
  onUndo(): void;
  onReorderPlayers(playerIds: readonly string[]): void;
  onReorderTargets(indexes: readonly number[]): void; // dotychczasowe indeksy celów w nowej kolejności
}

interface SkipTarget {
  readonly playerId: string;
  readonly targetIndex: number;
}

type MoveKind = 'player' | 'target';

interface PendingFocus {
  readonly arrow: string; // rodzaj i klucz elementu, bez kierunku
  readonly offset: -1 | 1;
  readonly order: string;
}

// Widok trwającej gry Snajper albo Finisher. Stan liczy serwer, a ekran tylko go pokazuje i wysyła próby, pominięcia, Cofnij i zmiany kolejności.
export function TargetGameView({
  state,
  session,
  texts,
  groupSize,
  route,
  notice,
  busy,
  connection,
  error,
  undoLocked,
  onResult,
  onTripleMiss,
  onSkip,
  onUndo,
  onReorderPlayers,
  onReorderTargets,
}: TargetGameViewProps) {
  const [skipping, setSkipping] = useState<SkipTarget | null>(null);
  const [editing, setEditing] = useState(false);
  const reorderHintId = useId();
  const arrows = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef<PendingFocus | null>(null);
  const order = [...session.players.map((progress) => progress.playerId), ...session.targets].join('|');
  const controls = targetGameControls(state, session, connection === 'open');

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

  // Inne urządzenie mogło zmienić rzucającego albo cel, więc okno pytałoby o coś, czego już nie ma.
  if (
    skipping !== null &&
    (!controls.skip || skipping.playerId !== state.currentPlayerId || skipping.targetIndex !== session.targetIndex)
  ) {
    setSkipping(null);
  }
  const target = currentTarget(session);
  const thrower = state.players.find((player) => player.id === state.currentPlayerId);
  const reorderable = reorderAvailable(session);
  const nothingToMove = !editing && controls.results && !reorderable;

  function registerArrow(kind: MoveKind, key: string, offset: -1 | 1, node: HTMLButtonElement | null): void {
    const id = `${kind}:${key}:${offset}`;
    if (node) {
      arrows.current.set(id, node);
    } else {
      arrows.current.delete(id);
    }
  }

  function recordResult(send: () => void): void {
    if (busy || !controls.results || editing) {
      return;
    }
    send();
  }

  // Strzałki nie dostają disabled na czas komendy, bo zgubiłyby fokus, więc kliknięcia w tym czasie przepadają tutaj.
  function movePlayer(index: number, offset: -1 | 1): void {
    const playerIds = session.players.map((progress) => progress.playerId);
    const playerId = playerIds[index];
    if (busy || !controls.results || playerId === undefined || !canMoveItem(session.movablePlayers, index, offset)) {
      return;
    }
    pendingFocus.current = { arrow: `player:${playerId}`, offset, order };
    onReorderPlayers(moveItem(playerIds, index, offset));
  }

  function moveTarget(index: number, offset: -1 | 1): void {
    const moved = session.targets[index];
    if (busy || !controls.results || moved === undefined || !canMoveItem(session.movableTargets, index, offset)) {
      return;
    }
    pendingFocus.current = { arrow: `target:${moved}`, offset, order };
    onReorderTargets(
      moveItem(
        session.targets.map((_, position) => position),
        index,
        offset,
      ),
    );
  }

  function askSkip(): void {
    if (busy || !controls.skip || state.currentPlayerId === null) {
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
  // Poniżej lg jedna kolumna: najpierw karta celu, próby i przyciski, potem kolejka i suma prób.
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-3 py-3 sm:gap-(--space-page) sm:p-(--space-page) lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-(--space-page) xl:grid-cols-[var(--scoreboard-width)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4 max-lg:order-2 lg:-mx-(--space-page) lg:-mt-1 lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:px-(--space-page) lg:pt-1 lg:pb-1">
          <h1 className="font-display text-[26px] leading-tight font-extrabold lg:text-[32px]">{texts.title}</h1>
          {/* Podpis zmienia się na „Gotowe” zamiast aria-pressed, bo przycisk kończy tryb, a nie przełącza stan. */}
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              disabled={!editing && (!controls.results || !reorderable)}
              aria-describedby={editing || nothingToMove ? reorderHintId : undefined}
              onClick={() => setEditing(!editing)}
              className="sc-btn sc-btn--outline min-h-11"
            >
              {editing ? pl.sniperReorderDone : pl.sniperReorder}
            </button>
            {(editing || nothingToMove) && (
              <p id={reorderHintId} className="text-sm leading-snug text-(--color-text-muted)">
                {editing ? texts.reorderHint : texts.reorderUnavailable}
              </p>
            )}
          </div>
          <TargetGameBar
            session={session}
            label={texts.targets}
            editing={editing}
            onMove={moveTarget}
            onArrowRef={(key, offset, node) => registerArrow('target', key, offset, node)}
          />
          <TargetGameQueue
            state={state}
            session={session}
            texts={texts}
            editing={editing}
            onMove={movePlayer}
            onArrowRef={(key, offset, node) => registerArrow('player', key, offset, node)}
          />
          <TargetGameTotals state={state} session={session} texts={texts} />
        </div>
        <div className="flex flex-col gap-3 max-lg:order-1 sm:gap-(--space-6) lg:min-h-0">
          <TargetGameCard state={state} session={session} texts={texts} route={route} />
          <TargetGameTryRow label={target} failed={session.currentTries} groupSize={groupSize} texts={texts} />
          <div className="flex flex-col gap-3 empty:hidden">
            {connection === 'closed' && <Notice text={pl.connectionLost} appearance="raised" />}
            {error && <Notice text={error} appearance="raised" />}
            {notice}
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
          <TargetGameActions
            failureLabel={texts.failure}
            successLabel={texts.success(target)}
            skipLabel={texts.skip}
            resultsDisabled={!controls.results || editing}
            skipDisabled={!controls.skip}
            undoDisabled={!controls.undo || undoLocked}
            busy={busy}
            onResult={(success) => recordResult(() => onResult(success))}
            onTripleMiss={onTripleMiss && (() => recordResult(onTripleMiss))}
            onSkip={askSkip}
            onUndo={undoStep}
          />
        </div>
      </main>
      {skipping !== null && thrower && (
        <TargetGameSkipDialog
          title={texts.skipTitle(target)}
          text={texts.skipText(thrower.name, session.currentTries)}
          confirmLabel={texts.skipConfirm}
          onConfirm={confirmSkip}
          onCancel={() => setSkipping(null)}
        />
      )}
    </div>
  );
}
