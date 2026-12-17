import type { MatchSnapshot } from '@autoscore/schema';
import type { Connection, SniperOrder } from '../api/use-match';
import { sniperTargetGame } from '../game/target-game';
import type { TargetGameTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { WarningIcon } from './icons';
import { Notice } from './Notice';
import { TargetGameView } from './TargetGameView';

const TEXTS: TargetGameTexts = {
  title: pl.sniper,
  reorderUnavailable: pl.sniperReorderUnavailable,
  reorderHint: pl.sniperReorderHint,
  targets: pl.sniperFields,
  queueTitle: pl.sniperQueueTitle,
  queueClosed: pl.sniperQueueHit,
  queueThrowing: pl.sniperQueueThrowingMisses,
  totalsTitle: pl.sniperTotalsTitle,
  totalLabel: (label) => label,
  targetNumber: pl.sniperFieldNumber,
  untilClosed: pl.sniperUntilHit,
  nextTarget: pl.sniperNextField,
  counter: pl.sniperFieldDarts,
  rowTitle: pl.sniperDartRowTitle,
  hiddenTries: pl.sniperHiddenMisses,
  failedTry: pl.sniperMissedDart,
  nextTry: pl.sniperNextDart,
  failure: pl.sniperMiss,
  success: pl.sniperHit,
  skip: pl.sniperSkip,
  skipTitle: pl.sniperSkipTitle,
  skipText: pl.sniperSkipText,
  skipConfirm: pl.sniperSkipConfirm,
};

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

export function SniperGameView({ state, onDart, onReorder, ...shared }: SniperGameViewProps) {
  const session = state.sniper;
  if (!session) {
    return null;
  }
  return (
    <TargetGameView
      {...shared}
      state={state}
      session={sniperTargetGame(session)}
      texts={TEXTS}
      groupSize={3}
      notice={
        state.awaitingReview && (
          <Notice
            text={pl.sniperCameraPending}
            tone="status"
            appearance="raised"
            icon={<WarningIcon className="text-(--color-accent)" />}
          />
        )
      }
      onResult={(hit) => onDart(hit, false)}
      onTripleMiss={() => onDart(false, true)}
      onReorderPlayers={(playerIds) => onReorder({ playerIds })}
      onReorderTargets={(indexes) => onReorder({ targets: indexes.flatMap((index) => session.targets[index] ?? []) })}
    />
  );
}
