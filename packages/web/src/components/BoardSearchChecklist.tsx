import type { LightingAssessment } from '@autoscore/vision';
import type { BoardMissReason } from '../camera/use-auto-calibration';
import { pl } from '../i18n/pl';
import { CalibrationChecklistItem } from './CalibrationChecklistItem';

// Powód ostatniej nieudanej próbki automatu albo twenty_guess: tarcza znaleziona, ale położenie 20 jest zgadnięte.
export type BoardSearchState = BoardMissReason | 'twenty_guess';

export interface BoardSearchChecklistProps {
  miss: BoardSearchState;
  lighting: LightingAssessment | null;
}

type Check = 'ok' | 'nok' | 'unknown' | 'guess';

const LIGHT_PROBLEM: Readonly<Record<LightingAssessment['status'], string | null>> = {
  ok: null,
  dark: pl.boardSearchTooDark,
  overexposed: pl.boardSearchOverexposed,
};

// Automat sprawdza warunki po kolei: bez widocznej tarczy nie wie, czy jest cała w kadrze ani gdzie jest 20.
function checks(miss: BoardSearchState): { visible: Check; whole: Check; twenty: Check } {
  if (miss === 'no_board') {
    return { visible: 'nok', whole: 'unknown', twenty: 'unknown' };
  }
  if (miss === 'partial') {
    return { visible: 'ok', whole: 'nok', twenty: 'unknown' };
  }
  return { visible: 'ok', whole: 'ok', twenty: 'guess' };
}

const VALUE: Readonly<Record<Check, string>> = {
  ok: pl.boardSearchOk,
  nok: pl.boardSearchNok,
  unknown: pl.boardSearchUnknown,
  guess: pl.boardSearchGuess,
};

function Row({ label, check, problem }: { label: string; check: Check; problem: string }) {
  return (
    <CalibrationChecklistItem
      label={label}
      value={VALUE[check]}
      problem={check === 'nok' || check === 'guess' ? problem : null}
      pending={check === 'unknown' ? pl.boardSearchPending : null}
    />
  );
}

// Lista warunków, które automat sprawdza, z OK lub NOK przy każdym i podpowiedzią, co poprawić.
export function BoardSearchChecklist({ miss, lighting }: BoardSearchChecklistProps) {
  const { visible, whole, twenty } = checks(miss);
  const lightProblem = lighting ? LIGHT_PROBLEM[lighting.status] : null;
  return (
    <ul aria-label={pl.boardSearchChecklist} className="flex flex-col gap-2.5">
      <Row label={pl.boardSearchVisible} check={visible} problem={pl.boardSearchVisibleProblem} />
      <Row label={pl.boardSearchWhole} check={whole} problem={pl.boardSearchWholeProblem} />
      <Row label={pl.boardSearchTwenty} check={twenty} problem={pl.boardSearchTwentyGuess} />
      {lighting && (
        <CalibrationChecklistItem
          label={pl.calibrationLight}
          value={lightProblem === null ? pl.boardSearchOk : pl.boardSearchNok}
          problem={lightProblem}
        />
      )}
    </ul>
  );
}
