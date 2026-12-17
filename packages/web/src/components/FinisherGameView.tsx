import type { MatchSnapshot } from '@autoscore/schema';
import type { Connection, FinisherOrder } from '../api/use-match';
import { suggestCheckout } from '../game/checkout';
import { finisherTargetGame } from '../game/target-game';
import type { TargetGameTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { TargetGameView } from './TargetGameView';

const TEXTS: TargetGameTexts = {
  title: pl.finisher,
  reorderUnavailable: pl.finisherReorderUnavailable,
  reorderHint: pl.finisherReorderHint,
  targets: pl.finisherTargets,
  queueTitle: pl.finisherQueueTitle,
  queueClosed: pl.finisherQueueClosed,
  queueThrowing: pl.finisherQueueThrowing,
  totalsTitle: pl.finisherTotalsTitle,
  totalLabel: pl.finisherTotalLabel,
  targetNumber: pl.finisherTargetNumber,
  untilClosed: pl.finisherUntilClosed,
  nextTarget: pl.finisherNextTarget,
  counter: pl.finisherTargetAttempts,
  rowTitle: pl.finisherAttemptRowTitle,
  hiddenTries: pl.finisherHiddenAttempts,
  failedTry: pl.finisherFailedAttempt,
  nextTry: pl.finisherNextAttempt,
  failure: pl.checkoutFailure,
  success: pl.finisherSuccess,
  skip: pl.finisherSkip,
  skipTitle: pl.finisherSkipTitle,
  skipText: pl.finisherSkipText,
  skipConfirm: pl.finisherSkipConfirm,
};

export interface FinisherGameViewProps {
  state: MatchSnapshot;
  busy: boolean;
  connection: Connection;
  error: string | null;
  undoLocked: boolean;
  onAttempt(success: boolean): void;
  onSkip(): void;
  onUndo(): void;
  onReorder(order: FinisherOrder): void;
}

// Trasa nie zależy od ustawienia podpowiedzi zamknięć, tak samo jak w „Końcówkach”.
export function FinisherGameView({ state, onAttempt, onReorder, ...shared }: FinisherGameViewProps) {
  const session = state.finisher;
  if (!session) {
    return null;
  }
  const target = session.targets[session.targetIndex];
  return (
    <TargetGameView
      {...shared}
      state={state}
      session={finisherTargetGame(session)}
      texts={TEXTS}
      groupSize={1}
      route={target === undefined ? null : suggestCheckout(target, 3)}
      onResult={onAttempt}
      onReorderPlayers={(playerIds) => onReorder({ playerIds })}
      onReorderTargets={(indexes) => onReorder({ targets: indexes.flatMap((index) => session.targets[index] ?? []) })}
    />
  );
}
