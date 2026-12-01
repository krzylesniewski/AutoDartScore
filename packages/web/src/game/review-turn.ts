import { hitPoints, isBust } from '@autoscore/engine';
import { DARTS_PER_TURN, type MatchSnapshot, type ReviewedThrow } from '@autoscore/schema';

export interface ReviewTurn {
  readonly pending: readonly ReviewedThrow[];
  readonly flaggable: readonly ReviewedThrow[];
  // Tura z odczytu jest już skończona: ma 3 rzutki albo czekające rzutki dają zamknięcie lub bust.
  // Kolejna rzutka i tak by przepadła po weryfikacji, więc klawiatura czeka na rozstrzygnięcie.
  readonly closed: boolean;
}

// Pozostały wynik w snapshocie obejmuje tylko policzone rzutki, więc czekające doliczamy po kolei.
function endsAsRead(state: MatchSnapshot): boolean {
  const start = state.players.find((player) => player.id === state.currentPlayerId)?.remaining ?? null;
  if (start === null) {
    return false;
  }
  let remaining = start;
  for (const entry of state.lastTurnThrows) {
    if (entry.scoring !== 'waiting') {
      continue;
    }
    const after = remaining - hitPoints(entry.value);
    if (after === 0 || isBust(after, entry.value)) {
      return true;
    }
    remaining = after;
  }
  return false;
}

export function reviewTurn(state: MatchSnapshot): ReviewTurn {
  const pending = state.lastTurnThrows.filter((entry) => entry.status === 'pending');
  const editable = !state.finished && state.status === 'in_progress' && state.practiceMode !== 'checkouts';
  const flaggable = editable ? state.lastTurnThrows.filter((entry) => entry.status === 'confirmed' && entry.scoring !== 'void') : [];
  const closed = state.awaitingReview && (state.lastTurnThrows.length === DARTS_PER_TURN || endsAsRead(state));
  return { pending, flaggable, closed };
}
