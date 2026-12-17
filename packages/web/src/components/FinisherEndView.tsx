import type { MatchSnapshot } from '@autoscore/schema';
import { finisherRematchRequest } from '../game/finisher-rematch';
import { finisherTargetGame } from '../game/target-game';
import type { TargetGameEndTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { TargetGameEndView } from './TargetGameEndView';

const TEXTS: TargetGameEndTexts = {
  label: pl.finisherEndLabel,
  soloTitle: pl.finisherSoloTitle,
  allClosed: pl.finisherAllClosedSentence,
  tie: pl.finisherTieSentence,
  partlyClosed: pl.finisherPartlyClosedSentence,
  best: pl.finisherBestInTarget,
  legend: pl.finisherLegend,
  fastest: pl.finisherFastest,
  fastestValue: pl.finisherFastestValue,
  hardest: pl.finisherHardest,
  hardestValue: pl.finisherHardestValue,
  totalTries: pl.finisherTotalAttempts,
  rematch: pl.finisherRematch,
};

export interface FinisherEndViewProps {
  state: MatchSnapshot;
  busy: boolean;
  connectionLost: boolean;
  error: string | null;
  undoLocked: boolean;
  undoCountdown: string | null; // pozostały czas na cofnięcie, np. 4:12
  onUndo(): void;
  returnHref: string; // ekran, z którego otwarto grę
}

export function FinisherEndView({ state, ...shared }: FinisherEndViewProps) {
  if (!state.finisher) {
    return null;
  }
  return (
    <TargetGameEndView
      {...shared}
      state={state}
      session={finisherTargetGame(state.finisher)}
      texts={TEXTS}
      rematchRequest={finisherRematchRequest(state)}
    />
  );
}
