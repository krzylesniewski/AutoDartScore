import { sniperTargetLabel, type MatchSnapshot } from '@autoscore/schema';
import { useState } from 'react';
import type { Connection } from '../api/use-match';
import { sniperControls } from '../game/sniper-view';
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
  onDart(hit: boolean): void;
  onSkip(): void;
  onUndo(): void;
}

interface SkipTarget {
  readonly playerId: string;
  readonly targetIndex: number;
}

// Widok trwającej gry. Stan liczy serwer, a ekran tylko go pokazuje i wysyła rzutki, pominięcia i Cofnij.
export function SniperGameView({ state, busy, connection, error, undoLocked, onDart, onSkip, onUndo }: SniperGameViewProps) {
  const [skipping, setSkipping] = useState<SkipTarget | null>(null);
  const session = state.sniper;
  const controls = sniperControls(state, connection === 'open');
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

  function recordDart(hit: boolean): void {
    if (busy || !controls.results) {
      return;
    }
    onDart(hit);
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
          <SniperFieldBar session={session} />
          <SniperQueue state={state} session={session} />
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
            resultsDisabled={!controls.results}
            skipDisabled={!controls.skip}
            undoDisabled={!controls.undo || undoLocked}
            busy={busy}
            onResult={recordDart}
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
