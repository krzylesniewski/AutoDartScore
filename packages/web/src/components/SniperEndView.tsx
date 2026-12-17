import type { MatchSnapshot } from '@autoscore/schema';
import { sniperRematchRequest } from '../game/sniper-rematch';
import { sniperTargetGame } from '../game/target-game';
import type { TargetGameEndTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { TargetGameEndView } from './TargetGameEndView';

const TEXTS: TargetGameEndTexts = {
  label: pl.sniperEndLabel,
  soloTitle: pl.sniperSoloTitle,
  allClosed: pl.sniperAllHitSentence,
  tie: pl.sniperTieSentence,
  partlyClosed: pl.sniperPartlyHitSentence,
  best: pl.sniperBestInField,
  legend: pl.sniperLegend,
  fastest: pl.sniperFastest,
  fastestValue: pl.sniperFastestValue,
  hardest: pl.sniperHardest,
  hardestValue: pl.sniperHardestValue,
  totalTries: pl.sniperTotalDarts,
  rematch: pl.sniperRematch,
};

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

export function SniperEndView({ state, ...shared }: SniperEndViewProps) {
  if (!state.sniper) {
    return null;
  }
  return (
    <TargetGameEndView
      {...shared}
      state={state}
      session={sniperTargetGame(state.sniper)}
      texts={TEXTS}
      rematchRequest={sniperRematchRequest(state)}
    />
  );
}
